# 0002. Universal Modal with a mobile bottom sheet

## Context

Dialogs were built ad hoc: `PromptDialog`, `ShelfPicker` and `BookSheet` each
owned their backdrop, panel, transition and Escape handling. The shelf picker
and prompts were centred cards on every screen, while `BookSheet` was a bottom
sheet on every screen. None of them locked scroll, restored focus or shared a
stack, so overlapping dialogs (opening the prompt from the shelf picker) could
both react to Escape.

The mobile-first product needs one dialog behaviour: a bottom sheet on phones,
a compact centred card on wider screens (the pattern used by YourTaskNext's
`Modal.vue`, switching at 768px).

## Options considered

1. **Keep per-dialog markup and share only CSS classes.** Smallest diff, but
   scroll lock, Escape, focus and stacking would still be reimplemented or
   missing in every dialog.
2. **Adopt a headless dialog library (Headless UI / Reka UI).** Robust focus
   trapping, but adds a runtime dependency to a tiny offline app that already
   has a hand-written design system.
3. **One local `Modal.vue` plus a small `modalStack.ts`.** Reuses the existing
   design tokens and Vue transitions, keeps the bundle dependency-free and
   centralises the overlay behaviour.

## Decision

Use `src/components/Modal.vue` as the single dialog primitive:

- Props `open`, optional `title` / `label`, `tag` (e.g. `form`) and `closable`;
  slots `default`, `header`, `footer`.
- Teleports to `body`, emits `close`, `update:open` and `submit` (with
  `preventDefault`), closes on backdrop click and Escape when `closable`, and
  falls through attrs/classes to the panel.
- Locks page scroll while open (`document.documentElement` and `body`), moves
  focus to `[autofocus]` or the panel, and restores the trigger on close.
- `modalStack.ts` tracks open dialogs so only the topmost answers Escape and
  scroll stays locked until the last one closes.
- CSS is mobile-first: below 768px the panel is a bottom sheet (`translateY`
  slide-in, top grabber, 24px top corners, safe-area bottom padding); from
  768px it is a 420px centred card with a scale/fade transition.

`PromptDialog`, `ShelfPicker` and `BookSheet` now render through `Modal`; no
dialog-specific backdrop or panel CSS remains.

## Consequences

- Mobile dialogs consistently slide up from the bottom; desktop dialogs are
  centred cards, matching the existing prompt design.
- New dialogs get escape/backdrop dismissal, scroll lock, focus restore and
  stacking for free by using `Modal`.
- Dialog content owns only its inner layout; no sheet can accidentally bypass
  the responsive chrome.
- Bottom sheets intentionally do not implement drag-to-dismiss; the reference
  `YourTaskNext` modal is tap/Escape dismissal only.
- `Modal.vue`, `PromptDialog.vue` and `modalStack.ts` are covered by Vitest;
  visual checks were done over CDP at 393×852 and desktop widths.
