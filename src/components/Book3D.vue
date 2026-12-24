<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { resolveBookSize } from '../bookSize'
import { resolveCoverTexture } from '../material'
import { resolvePageColor } from '../pageColor'
import type { Quality } from '../quality'
import type { BookArt, CoverSide } from '../three/bookTexture'
import type { BookSize, CoverTexture, PageColor } from '../types'
import { useBookPalette } from '../useBookPalette'

const props = withDefaults(
  defineProps<{
    spine?: string
    cover?: string
    coverBack?: string
    title?: string
    author?: string
    size?: BookSize
    coverTexture?: CoverTexture
    pageColor?: PageColor
    renderQuality: Quality
    coverQuality: Quality
  }>(),
  { coverTexture: 'paper', pageColor: 'cream' },
)

const emit = defineEmits<{ pickCover: [side: CoverSide]; pickSpine: [] }>()
const { t } = useI18n()
const host = ref<HTMLElement | null>(null)
const fallback = ref(false)
type BookView = '3d' | 'uv'
const view = ref<BookView>('uv')
const palette = useBookPalette(() => ({
  title: props.title,
  author: props.author,
  cover: props.cover,
  spine: props.spine,
}))
const material = computed(() => resolveCoverTexture(props.coverTexture))
const pages = computed(() => resolvePageColor(props.pageColor))

type SceneInstance = {
  setBook: (art: BookArt) => Promise<void>
  start: () => void
  dispose: () => void
}

let scene: SceneInstance | null = null
let request = 0

function art(): BookArt {
  return {
    spine: props.spine,
    cover: props.cover,
    coverBack: props.coverBack,
    title: props.title,
    author: props.author,
    size: props.size,
    coverTexture: material.value,
    pageColor: pages.value,
  }
}

function stopScene(): void {
  request++
  scene?.dispose()
  scene = null
  host.value?.replaceChildren()
}

async function startScene(): Promise<void> {
  const token = ++request
  const mount = host.value
  if (!mount) return
  fallback.value = false
  const canvas = document.createElement('canvas')
  canvas.className = 'book3d__gl'
  try {
    // three.js stays out of the main bundle — it loads with the first 3D preview.
    const mod = await import('../three/bookScene')
    if (token !== request || !host.value) return
    host.value.replaceChildren(canvas)
    const s = new mod.BookScene(
      canvas,
      { onPickCover: (side) => emit('pickCover', side), onPickSpine: () => emit('pickSpine') },
      { render: props.renderQuality, cover: props.coverQuality },
    )
    scene = s
    s.start()
    void s.setBook(art()).catch(() => undefined)
  } catch {
    if (token !== request) return
    fallback.value = true
    host.value?.replaceChildren()
  }
}

const uv = computed(() => {
  const { width, height, thickness } = resolveBookSize(props.size)
  const total = width * 2 + thickness
  return {
    style: {
      '--uv-aspect': String(total / height),
      '--uv-cols': `${width}fr ${thickness}fr ${width}fr`,
      '--uv-from': palette.value.from,
      '--uv-to': palette.value.to,
      '--uv-ink': palette.value.ink,
    },
  }
})

function setView(next: BookView): void {
  if (view.value === next) return
  view.value = next
  if (next === 'uv') {
    stopScene()
    return
  }
  void startScene()
}

onMounted(() => {
  if (view.value === '3d') void startScene()
})

onBeforeUnmount(stopScene)

watch([() => props.renderQuality, () => props.coverQuality], () => {
  if (view.value !== '3d') return
  stopScene()
  void startScene()
})

watch(
  [
    () => props.spine,
    () => props.cover,
    () => props.coverBack,
    () => props.title,
    () => props.author,
    () => props.size,
    () => props.coverTexture,
    () => props.pageColor,
  ],
  () => {
    if (scene) void scene.setBook(art()).catch(() => undefined)
  },
)
</script>

<template>
  <div class="book3d" :data-view="view">
    <div v-show="view === '3d'" ref="host" class="book3d__host" />

    <div v-if="view === '3d' && fallback" class="book3d__fallback" aria-hidden="true">
      <div class="book3d__fallback-book">
        <span v-if="spine" class="book3d__fallback-spine-wrap" :class="`material-${material}`">
          <img class="book3d__fallback-spine-img" :src="spine" alt="" />
        </span>
        <span
          v-else
          class="book3d__fallback-spine book3d__fallback-spine--generated"
          :class="`material-${material}`"
          :style="{ background: `linear-gradient(180deg, ${palette.from}, ${palette.to})` }"
        />
        <div
          class="book3d__fallback-cover"
          :class="`material-${material}`"
          :style="{ background: `linear-gradient(145deg, ${palette.from}, ${palette.to})`, color: palette.ink }"
        >
          <img v-if="cover" :src="cover" alt="" />
          <template v-else>
            <span class="book3d__fallback-title">{{ title || '?' }}</span>
            <span v-if="author" class="book3d__fallback-author">{{ author }}</span>
          </template>
        </div>
      </div>
    </div>

    <div v-if="view === 'uv'" class="book3d__uv">
      <div class="book3d__uv-sheet" :style="uv.style">
        <button
          type="button"
          class="book3d__uv-face book3d__uv-face--front"
          :class="`material-${material}`"
          data-face="front"
          :aria-label="cover ? t('scan.replaceFront') : t('scan.photoFront')"
          @click="emit('pickCover', 'front')"
        >
          <img v-if="cover" :src="cover" alt="" />
          <template v-else>
            <span class="book3d__uv-ornament" />
            <span class="book3d__uv-title">{{ title || '?' }}</span>
            <span v-if="author" class="book3d__uv-author">{{ author }}</span>
          </template>
        </button>

        <button
          type="button"
          class="book3d__uv-spine"
          :class="`material-${material}`"
          data-face="spine"
          :aria-label="spine ? t('scan.changeSpine') : t('scan.photoSpine')"
          @click="emit('pickSpine')"
        >
          <img v-if="spine" :src="spine" alt="" />
          <template v-else>
            <span class="book3d__uv-spine-title">{{ title || '?' }}</span>
            <span v-if="author" class="book3d__uv-spine-author">{{ author }}</span>
          </template>
        </button>

        <button
          type="button"
          class="book3d__uv-face book3d__uv-face--back"
          :class="`material-${material}`"
          data-face="back"
          :aria-label="coverBack ? t('scan.replaceBack') : t('scan.photoBack')"
          @click="emit('pickCover', 'back')"
        >
          <img v-if="coverBack" :src="coverBack" alt="" />
          <template v-else>
            <span class="book3d__uv-ornament" />
            <span v-if="author" class="book3d__uv-author">{{ author }}</span>
          </template>
        </button>
      </div>
    </div>

    <div class="book3d__tabs" role="tablist">
      <button
        type="button"
        role="tab"
        class="book3d__tab"
        :class="{ 'book3d__tab--active': view === '3d' }"
        :aria-selected="view === '3d'"
        :aria-label="t('scan.view3d')"
        @click="setView('3d')"
      >
        3D
      </button>
      <button
        type="button"
        role="tab"
        class="book3d__tab"
        :class="{ 'book3d__tab--active': view === 'uv' }"
        :aria-selected="view === 'uv'"
        :aria-label="t('scan.viewUv')"
        @click="setView('uv')"
      >
        UV
      </button>
    </div>
  </div>
</template>
