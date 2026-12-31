import { computed, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { matchScore, rankMetadata } from './bookMatch'
import { sizeWithThicknessFromPages } from './bookSize'
import { downloadCover } from './cover'
import { harmonizeSides } from './harmonize'
import { lookupByISBN, searchBooks, toISBN13, type Metadata } from './metadata'
import { findISBN13 } from './isbnText'
import { recognizeCover, recognizeSpine } from './ocr'
import { searchQueries } from './ocrText'
import { addBook, store } from './store'
import type { BookSize, BookStatus } from './types'

/** Minimum title match score to autofill fields from an online result. */
const AUTO_MATCH_CONFIDENCE = 0.6

/**
 * Confirm-screen state for a scanned book: OCR title recognition, online
 * cover lookup with the scanned photo as the fallback, manual search, cover
 * photos and saving. Keeps ScanView focused on camera/crop mechanics.
 */
export function useScanLookup() {
  const { t } = useI18n()

  const form = reactive({
    title: '',
    author: '',
    isbn: '',
    pages: undefined as number | undefined,
  })
  const status = ref<BookStatus>('want')
  const results = ref<Metadata[]>([])
  const searching = ref(false)
  const lookupMessage = ref('')
  const formError = ref(false)
  /** Physical size inferred from the spine photo aspect, so textures never stretch. */
  const spineSize = ref<BookSize | undefined>(undefined)
  const coverUrl = ref('')
  const coverBack = ref('')

  const canSave = computed(() => form.title.trim().length > 0)
  /** Physical size for preview/save: page count wins over the spine photo aspect. */
  const bookSize = computed<BookSize | undefined>(() => {
    if (!spineSize.value && !form.pages) return undefined
    return sizeWithThicknessFromPages(spineSize.value, form.pages)
  })

  // The picked metadata supplies a remote cover URL immediately so the 3D book
  // updates right away; the bytes are downloaded in the background into a data
  // URL and stored in the book row so the cover also works offline.
  let coverLoadToken = 0
  let pendingCoverLoad: Promise<void> = Promise.resolve()
  // Cancels a late OCR / auto-lookup when the user retakes, resets or searches
  // manually.
  let autoToken = 0

  function setCover(url?: string): void {
    const token = ++coverLoadToken
    coverUrl.value = url ?? ''
    pendingCoverLoad = (async () => {
      if (!url) return
      const data = await downloadCover(url)
      if (token === coverLoadToken && data) coverUrl.value = data
    })()
  }

  function setCoverPhoto(side: 'front' | 'back', src: string): void {
    if (side === 'front') {
      coverLoadToken++
      pendingCoverLoad = Promise.resolve()
      coverUrl.value = src
    } else {
      coverBack.value = src
    }
  }

  function fill(meta: Metadata, keepCover = false) {
    if (meta.title) form.title = meta.title
    if (meta.author) form.author = meta.author
    if (meta.pages) form.pages = meta.pages
    // A scanned front cover is the user's own photo and must survive the
    // automatic metadata lookup; manual search picks still replace it.
    if (!keepCover) setCover(meta.cover)
  }

  /**
   * OCR the straightened spine, fill the title/author and immediately look the
   * book up online. A found cover wins; otherwise the normalized photo stays.
   */
  async function autoLookup(
    source: CanvasImageSource,
    width: number,
    height: number,
    options?: { side?: 'spine' | 'cover' },
  ) {
    const token = ++autoToken
    lookupMessage.value = t('scan.recognizing')
    let read = null
    try {
      read =
        options?.side === 'cover'
          ? await recognizeCover(source, width, height)
          : await recognizeSpine(source, width, height)
    } catch {
      read = null
    }
    if (token !== autoToken) return
    if (!read) {
      lookupMessage.value = t('scan.recognizeFailed')
      return
    }
    if (!form.title.trim()) form.title = read.title
    if (!form.author.trim() && read.author) form.author = read.author
    const recognizedTitle = read.title
    const reference = [read.title, read.author].filter(Boolean).join(' ')
    lookupMessage.value = ''
    searching.value = true
    // An ISBN printed in the text is an exact identifier: try it before any
    // free-text search and fill metadata straight from the ISBN lookup.
    const detectedISBN = findISBN13(read.text)
    if (detectedISBN) {
      if (!form.isbn.trim()) form.isbn = detectedISBN
      try {
        const byISBN = await lookupByISBN(detectedISBN)
        if (token !== autoToken) return
        if (byISBN?.title) {
          if (form.title === recognizedTitle) fill(byISBN, !!coverUrl.value)
          results.value = []
          lookupMessage.value = ''
          searching.value = false
          return
        }
      } catch {
        // Fall through to the text search below.
      }
      if (token !== autoToken) return
    }
    let found: Metadata[] = []
    let topScore = -1
    try {
      for (const query of searchQueries(read)) {
        const got = await searchBooks(query)
        if (token !== autoToken) return
        if (!got.length) continue
        const ranked = rankMetadata(got, reference)
        const score = matchScore(ranked[0], read.title)
        if (score > topScore) {
          topScore = score
          found = ranked
        }
        if (score >= AUTO_MATCH_CONFIDENCE) break
      }
    } catch {
      if (token === autoToken) {
        searching.value = false
        lookupMessage.value = t('scan.offline')
      }
      return
    }
    if (token !== autoToken) return
    searching.value = false
    const untouched = form.title === recognizedTitle
    const keepCover = !!coverUrl.value
    if (found.length) {
      const confident = topScore >= AUTO_MATCH_CONFIDENCE
      const withCover = found.find(
        (meta) => !!meta.cover && matchScore(meta, read.title) >= AUTO_MATCH_CONFIDENCE,
      )
      if (confident) {
        if (untouched) fill(withCover ?? found[0], keepCover)
        if (withCover && untouched) {
          results.value = []
          lookupMessage.value = ''
          return
        }
        results.value = found
        if (withCover) {
          lookupMessage.value = ''
          return
        }
      } else {
        // Low-confidence guess: keep the OCR fields untouched and let the user
        // pick from the candidates instead of silently showing a wrong cover.
        results.value = found
        lookupMessage.value = t('scan.chooseMatch')
        return
      }
    }
    lookupMessage.value = t('scan.notFoundPhoto')
  }

  function pick(meta: Metadata) {
    fill(meta)
    results.value = []
    lookupMessage.value = ''
  }

  async function saveBook(spine?: string) {
    if (!canSave.value) {
      formError.value = true
      return
    }
    await pendingCoverLoad
    const sides = await harmonizeSides({
      cover: coverUrl.value || undefined,
      coverBack: coverBack.value || undefined,
      spine: spine || undefined,
    })
    const saved = await addBook({
      title: form.title,
      author: form.author || undefined,
      isbn13: form.isbn ? (toISBN13(form.isbn) ?? undefined) : undefined,
      pages: form.pages,
      size: bookSize.value,
      spine: sides.spine || undefined,
      cover: sides.cover || undefined,
      coverBack: sides.coverBack || undefined,
      status: status.value,
    })
    if (saved === null) return
    store.view = 'library'
    reset()
  }

  function reset() {
    autoToken++
    searching.value = false
    form.title = ''
    form.author = ''
    form.isbn = ''
    form.pages = undefined
    spineSize.value = undefined
    coverLoadToken++
    pendingCoverLoad = Promise.resolve()
    coverUrl.value = ''
    coverBack.value = ''
    status.value = 'want'
    results.value = []
    lookupMessage.value = ''
    formError.value = false
  }

  function cancelAuto() {
    autoToken++
    searching.value = false
  }

  return {
    form,
    status,
    results,
    searching,
    lookupMessage,
    formError,
    spineSize,
    bookSize,
    coverUrl,
    coverBack,
    canSave,
    setCoverPhoto,
    autoLookup,
    pick,
    saveBook,
    reset,
    cancelAuto,
  }
}
