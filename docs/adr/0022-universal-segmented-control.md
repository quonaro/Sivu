# 0022 — Universal segmented control

## Context

The same pill-style segmented switcher was copy-pasted across the book sheet,
context menu, scan confirm panel, profile settings, theme settings and library
tabs. Each copy repeated active classes and accessibility state, while only the
theme-mode copy supported icons. Status controls had no icons at all.

## Decision

- Add `src/components/SegmentedControl.vue` with a generic `v-model` value and
  an `options` list (`value`, `label`, optional `icon` and `ariaLabel`).
- Support the accessibility roles used by the app (`group`, `radiogroup`,
  `tablist`) and emit matching ARIA state (`aria-pressed`, `aria-checked`,
  `aria-selected`).
- Emit `change(value, MouseEvent)` alongside `update:modelValue` so callbacks
  such as the theme wipe still receive the click coordinates.
- Keep option icons optional and render the shared `AppIcon` next to the label.
- Share localized book status options (with `bookmark`, `book-open` and
  `check-circle` icons) through `useStatusOptions()` in `src/status.ts`. The
  library status tabs reuse the same icons and add `library` for «Все».
- Keep the original equal-width buttons for text-only options; when options have
  icons, size buttons from their content (`flex: 1 0 auto`) so icon + long
  label pairs stay readable on narrow screens, and allow horizontal scrolling
  as a last resort.

## Consequences

All segmented controls go through one component and one CSS block. New
switchers get accessible state and optional icons for free. Status switchers
stay consistent across the book sheet, context menu and scan confirm screen.
