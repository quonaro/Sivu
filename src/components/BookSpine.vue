<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { resolveCoverTexture } from '../material'
import { pageCssVars } from '../pageColor'
import { shelfSpineBox } from '../shelf'
import { useBookPalette } from '../useBookPalette'
import { shelfProjection } from '../shelfProject'
import { loadCoverStrip, peekCoverStrip, SHELF_TURN_DEG } from '../shelfCover'
import type { Book } from '../types'

const props = withDefaults(defineProps<{ book: Book; floating?: boolean; scale?: number }>(), {
  scale: 1,
})

const palette = useBookPalette(() => props.book)
const material = computed(() => resolveCoverTexture(props.book.coverTexture))
const box = computed(() => shelfSpineBox(props.book.pages, props.book.size, props.scale))
const projection = computed(() => shelfProjection(box.value))

// The near-edge-on cover is anisotropically prefiltered to its projected
// width so its texture does not alias/shimmer while the shelf moves. The
// shelf copy and drag ghost share one cached strip: the ghost picks the
// resolved strip synchronously, so grabbing never swaps the cover artwork.
const coverSrc = ref(props.book.cover)
const coverIsStrip = ref(false)
let stripJob = 0
watch(
  () => [props.book.cover, box.value.depth, box.value.height] as const,
  async ([src, depth, height]) => {
    const job = ++stripJob
    if (!src) {
      coverSrc.value = undefined
      coverIsStrip.value = false
      return
    }
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    const coverBox = { width: depth, height }
    const cached = peekCoverStrip(src, coverBox, SHELF_TURN_DEG, dpr)
    coverSrc.value = cached ?? src
    coverIsStrip.value = !!cached
    if (cached) return
    const strip = await loadCoverStrip(src, coverBox, SHELF_TURN_DEG, dpr)
    if (job === stripJob && strip) {
      coverSrc.value = strip
      coverIsStrip.value = true
    }
  },
  { immediate: true },
)

const cssMatrix = (matrix: number[]): string => matrix.map((v) => v.toFixed(5)).join(', ')

const style = computed(() => ({
  width: `${box.value.width}px`,
  height: `${box.value.height}px`,
  '--book-scale': `${props.scale}`,
  '--book-thickness': `${box.value.width}px`,
  '--book-height': `${box.value.height}px`,
  '--book-cover-w': `${box.value.depth}px`,
  '--book-spine-m': cssMatrix(projection.value.spine.matrix),
  '--book-cover-m': cssMatrix(projection.value.cover.matrix),
  '--book-pages-m': cssMatrix(projection.value.pages.matrix),
  // Exact perspective maps for every face: the floating drop ghost renders
  // with live CSS 3D at the same camera, so spine, cover and pages must land
  // on the exact same quad when the ghost hands over to the shelf copy.
  '--book-spine-m3d': cssMatrix(projection.value.spine.matrix3d),
  '--book-cover-m3d': cssMatrix(projection.value.cover.matrix3d),
  '--book-pages-m3d': cssMatrix(projection.value.pages.matrix3d),
  '--book-shift-x': `${(-projection.value.left).toFixed(2)}px`,
  '--book-shadow-left': `${projection.value.left.toFixed(2)}px`,
  '--book-shadow-right': `${(projection.value.width - projection.value.right).toFixed(2)}px`,
  '--book-from': palette.value.from,
  '--book-to': palette.value.to,
  '--book-ink': palette.value.ink,
  '--book-accent': palette.value.accent,
  ...pageCssVars(props.book.pageColor),
}))
</script>

<template>
  <button
    type="button"
    class="book"
    :class="{ 'book--floating': floating }"
    :style="style"
    :data-spine="book.id"
    :title="book.title"
    :aria-label="book.author ? `${book.title} — ${book.author}` : book.title"
    @contextmenu.prevent
  >
    <span class="book__body">
      <!-- Spine faces the viewer: the scanned photo or the generated title spine. -->
      <span class="book__spine" :class="`material-${material}`">
        <img v-if="book.spine" class="book__spine-img" :src="book.spine" alt="" draggable="false" />
        <template v-else>
          <span class="book__spine-band book__spine-band--top" />
          <span class="book__spine-title">{{ book.title }}</span>
          <span v-if="book.author" class="book__spine-author">{{ book.author }}</span>
          <span class="book__spine-band book__spine-band--bottom" />
        </template>
      </span>
      <!-- Front cover on the right side of the standing box. -->
      <span
        class="book__cover"
        :class="[book.cover ? 'book__cover--photo' : '', `material-${material}`]"
      >
        <img
          v-if="book.cover"
          class="book__cover-img"
          :class="{ 'book__cover-img--strip': coverIsStrip }"
          :src="coverSrc"
          alt=""
          draggable="false"
        />
        <template v-else>
          <span class="book__cover-ornament" />
          <span class="book__cover-title">{{ book.title }}</span>
          <span v-if="book.author" class="book__cover-author">{{ book.author }}</span>
        </template>
      </span>
      <span class="book__pages" aria-hidden="true" />
    </span>
  </button>
</template>
