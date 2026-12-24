import type { IconName } from './icons'

export interface SegmentedOption<T extends string | number = string> {
  value: T
  label: string
  icon?: IconName
  /** Accessible name for a button when its visible label is not enough. */
  ariaLabel?: string
}
