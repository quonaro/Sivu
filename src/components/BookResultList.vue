<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Metadata } from '../metadata'
import AppIcon from './AppIcon.vue'

defineProps<{ results: Metadata[] }>()

const emit = defineEmits<{
  pick: [meta: Metadata]
}>()

const { t } = useI18n()
const brokenCovers = ref(new Set<string>())

function coverUrl(meta: Metadata): string | undefined {
  if (!meta.cover) return undefined
  // Open Library serves a medium thumbnail on the same id; use it in lists.
  return meta.cover.replace(/^(https?:\/\/covers\.openlibrary\.org\/b\/id\/\d+)-L\.jpg/, '$1-M.jpg')
}

function markBroken(meta: Metadata): void {
  const url = coverUrl(meta)
  if (url) brokenCovers.value.add(url)
}
</script>

<template>
  <ul v-if="results.length" class="scan__results">
    <li v-for="(meta, index) in results" :key="index">
      <button type="button" class="scan__result" @click="emit('pick', meta)">
        <span class="scan__result-cover">
          <img
            v-if="coverUrl(meta) && !brokenCovers.has(coverUrl(meta) ?? '')"
            :src="coverUrl(meta)"
            alt=""
            loading="lazy"
            decoding="async"
            @error="markBroken(meta)"
          />
          <AppIcon v-else name="book" />
        </span>
        <span class="scan__result-body">
          <span class="scan__result-title">{{ meta.title }}</span>
          <span class="scan__result-meta">
            <span v-if="meta.author" class="scan__result-author">{{ meta.author }}</span>
            <span v-if="meta.pages" class="scan__result-pages">
              {{ meta.pages }} {{ t('scan.pagesShort') }}
            </span>
            <span v-if="meta.source" class="scan__result-source">
              {{ t(`scan.sources.${meta.source}`) }}
            </span>
          </span>
        </span>
      </button>
    </li>
  </ul>
</template>
