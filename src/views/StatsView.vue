<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { stats } from '../store'

const { t } = useI18n()

function pct(count: number): string {
  return stats.value.total ? `${Math.round((count / stats.value.total) * 100)}%` : '0%'
}
</script>

<template>
  <div class="view stats">
    <h1 class="view__title">{{ t('stats.title') }}</h1>

    <div class="cards">
      <div class="card">
        <b>{{ stats.total }}</b>
        <span>{{ t('stats.books') }}</span>
      </div>
      <div class="card">
        <b>{{ stats.pagesRead }}</b>
        <span>{{ t('stats.pages') }}</span>
      </div>
      <div class="card">
        <b>{{ stats.minutes }}</b>
        <span>{{ t('stats.minutes') }}</span>
      </div>
      <div class="card">
        <b>{{ stats.days }}</b>
        <span>{{ t('stats.days') }}</span>
      </div>
    </div>

    <section class="section">
      <h2>{{ t('stats.byStatus') }}</h2>
      <div v-for="(count, status) in stats.byStatus" :key="status" class="bar">
        <span class="bar__label">{{ t(`status.${status}`) }}</span>
        <span class="bar__track"><span class="bar__fill" :style="{ width: pct(count) }" /></span>
        <span class="bar__value">{{ count }}</span>
      </div>
    </section>

    <section v-if="stats.total === 0" class="empty">
      <p>{{ t('stats.empty') }}</p>
    </section>
  </div>
</template>
