import { ref, watch, type Ref } from 'vue'
import { coverPalette, peekCoverPalette } from './coverPalette'
import { spinePalette, type SpinePalette } from './shelf'

export interface PaletteSource {
  title?: string
  author?: string
  cover?: string
  spine?: string
}

/**
 * Reactive spine palette: when there is no scanned spine photo but the book
 * has cover art, the generated spine takes its color from that cover; without
 * cover art it keeps the deterministic title palette.
 */
export function useBookPalette(book: () => PaletteSource): Ref<SpinePalette> {
  const seeded = spinePalette(`${book().title || 'Книга'}|${book().author ?? ''}`)
  const palette = ref<SpinePalette>(seeded)
  let job = 0

  watch(
    () => [book().title, book().author, book().cover, book().spine] as const,
    ([title, author, cover, spine]) => {
      const current = ++job
      const fallback = spinePalette(`${title || 'Книга'}|${author ?? ''}`)
      if (spine || !cover) {
        palette.value = fallback
        return
      }
      palette.value = peekCoverPalette(cover) ?? fallback
      if (peekCoverPalette(cover)) return
      void coverPalette(cover).then((derived) => {
        if (current === job && derived) palette.value = derived
      })
    },
    { immediate: true },
  )

  return palette
}
