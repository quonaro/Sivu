import { computed, type ComputedRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { IconName } from './icons'
import type { SegmentedOption } from './segmented'
import type { BookStatus } from './types'

export const BOOK_STATUSES = [
  'want',
  'reading',
  'finished',
] as const satisfies readonly BookStatus[]

export const STATUS_ICONS = {
  want: 'bookmark',
  reading: 'book-open',
  finished: 'check-circle',
} as const satisfies Record<BookStatus, IconName>

/** Localized status choices with their icons, shared by every status switcher. */
export function useStatusOptions(): ComputedRef<SegmentedOption<BookStatus>[]> {
  const { t } = useI18n()
  return computed(() =>
    BOOK_STATUSES.map((value) => ({
      value,
      label: t(`status.${value}`),
      icon: STATUS_ICONS[value],
    })),
  )
}
