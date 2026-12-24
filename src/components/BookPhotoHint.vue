<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
</script>

<template>
  <p class="book-photo-hint">{{ t('scan.photoHint') }}</p>
</template>
