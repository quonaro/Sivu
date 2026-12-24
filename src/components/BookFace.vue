<script setup lang="ts">
import { computed } from 'vue'
import { resolveCoverTexture } from '../material'
import { pageCssVars } from '../pageColor'
import { thumbnailBookBox } from '../shelf'
import { useBookPalette } from '../useBookPalette'
import type { Book } from '../types'

const props = defineProps<{ book: Book }>()

const palette = useBookPalette(() => props.book)
const material = computed(() => resolveCoverTexture(props.book.coverTexture))
const box = computed(() => thumbnailBookBox(props.book.pages, props.book.size))

const style = computed(() => ({
  width: `${box.value.width}px`,
  height: `${box.value.height}px`,
  '--face-w': `${box.value.width}px`,
  '--face-h': `${box.value.height}px`,
  '--face-d': `${box.value.depth}px`,
  '--face-from': palette.value.from,
  '--face-to': palette.value.to,
  '--face-ink': palette.value.ink,
  '--face-accent': palette.value.accent,
  ...pageCssVars(props.book.pageColor),
}))
</script>

<template>
  <span class="book-face" :style="style" aria-hidden="true">
    <span class="book-face__shadow" />
    <span class="book-face__body">
      <span
        class="book-face__cover"
        :class="[book.cover ? 'book-face__cover--photo' : '', `material-${material}`]"
      >
        <img v-if="book.cover" :src="book.cover" alt="" draggable="false" />
        <template v-else>
          <span class="book-face__ornament" />
          <span class="book-face__cover-title">{{ book.title }}</span>
          <span v-if="book.author" class="book-face__cover-author">{{ book.author }}</span>
        </template>
      </span>
      <span class="book-face__spine" :class="`material-${material}`">
        <img v-if="book.spine" :src="book.spine" alt="" draggable="false" />
        <template v-else>
          <span class="book-face__spine-band" />
          <span class="book-face__spine-band book-face__spine-band--thin" />
        </template>
      </span>
      <span class="book-face__pages book-face__pages--side" />
      <span class="book-face__pages book-face__pages--top" />
      <span class="book-face__back" :class="`material-${material}`" />
    </span>
  </span>
</template>
