<script setup lang="ts">
import type { IconName } from '../icons'

defineProps<{ name: IconName }>()
</script>

<template>
  <svg
    class="icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="name === 'library'">
      <rect x="4" y="4" width="5" height="16" rx="1" />
      <rect x="11" y="6" width="5" height="14" rx="1" />
      <rect x="18" y="3" width="3" height="17" rx="1" />
    </template>
    <template v-else-if="name === 'stats'">
      <path d="M5 20V11" />
      <path d="M12 20V4" />
      <path d="M19 20v-6" />
    </template>
    <template v-else-if="name === 'user'">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </template>
    <template v-else-if="name === 'scan'">
      <path d="M4 8V5a1 1 0 0 1 1-1h3" />
      <path d="M16 4h3a1 1 0 0 1 1 1v3" />
      <path d="M20 16v3a1 1 0 0 1-1 1h-3" />
      <path d="M8 20H5a1 1 0 0 1-1-1v-3" />
      <path d="M4 12h16" />
    </template>
    <template v-else-if="name === 'search'">
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.5-4.5" />
    </template>
    <template v-else-if="name === 'plus'">
      <path d="M12 5v14M5 12h14" />
    </template>
    <template v-else-if="name === 'close'">
      <path d="m6 6 12 12M18 6 6 18" />
    </template>
    <template v-else-if="name === 'chevron-down'">
      <path d="m6 9 6 6 6-6" />
    </template>
    <template v-else-if="name === 'trash'">
      <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" />
    </template>
    <template v-else-if="name === 'quote'">
      <path d="M7 7h4v4H7c0 3 1 4 4 6" />
      <path d="M15 7h4v4h-4c0 3 1 4 4 6" />
    </template>
    <template v-else-if="name === 'check'">
      <path d="m5 13 4 4L19 7" />
    </template>
    <template v-else-if="name === 'image'">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m5 18 5-5 4 4 3-3 2 2" />
    </template>
    <template v-else-if="name === 'back'">
      <path d="m15 18-6-6 6-6" />
    </template>
    <template v-else-if="name === 'edit'">
      <path d="M4 20h4l11-11-4-4L4 16v4Z" />
      <path d="m13 7 4 4" />
    </template>
    <template v-else-if="name === 'camera'">
      <path d="M3 9a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <circle cx="12" cy="13" r="3.5" />
    </template>
    <template v-else-if="name === 'moon'">
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
    </template>
    <template v-else-if="name === 'sun'">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </template>
    <template v-else-if="name === 'monitor'">
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </template>
    <template v-else-if="name === 'book'">
      <path d="M6 5a2 2 0 0 1 2-2h11v16H8a2 2 0 0 1-2-2Z" />
      <path d="M6 17a2 2 0 0 1 2-2h11" />
    </template>
    <template v-else-if="name === 'book-spine'">
      <rect x="8" y="3" width="8" height="18" rx="1.5" />
      <path d="M8 7.5h8M8 16.5h8" />
    </template>
    <template v-else-if="name === 'book-front'">
      <rect x="5.5" y="3" width="13" height="18" rx="2" />
      <rect x="8.5" y="6.5" width="7" height="5" rx="1" />
      <path d="M9 15h6" />
    </template>
    <template v-else-if="name === 'book-back'">
      <rect x="5.5" y="3" width="13" height="18" rx="2" />
      <path d="M9 7h6M9 10.5h6M9 14h4M9 17h5" />
    </template>
    <template v-else-if="name === 'shelf'">
      <path d="M3 19h18" />
      <rect x="5" y="10" width="4.5" height="9" rx="1" />
      <rect x="11.5" y="6" width="4.5" height="13" rx="1" />
    </template>
    <template v-else-if="name === 'cabinet'">
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M12 3v18M9 11v2M15 11v2" />
    </template>
    <template v-else-if="name === 'material'">
      <path d="M4 7.5h16M4 12h16M4 16.5h16" />
      <circle cx="8" cy="7.5" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="10" cy="16.5" r="1.5" />
    </template>
    <template v-else-if="name === 'bookmark'">
      <path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z" />
    </template>
    <template v-else-if="name === 'book-open'">
      <path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2Z" />
      <path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7Z" />
    </template>
    <template v-else-if="name === 'check-circle'">
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 2.7 2.7L16 9" />
    </template>
    <template v-else>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
    </template>
  </svg>
</template>
