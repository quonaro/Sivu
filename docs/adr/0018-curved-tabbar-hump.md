# 0018. Curved tabbar hump and blooming active badge

## Context

The bottom nav was a tall (~68 px) row of label+icon buttons with a flat
active background. The target design is a shorter icon-only bar whose active
tab sits higher inside an accent circle, with a liquid-looking bump in the bar
top edge that "swims" between tabs. Reference animation frames show the
choreography:

1. The old circle dims and vanishes in place (~0.2 s).
2. The bump slides between tab centres with a slow-start/accelerate/settle
   curve over ~0.8 s, keeping its height while translating rigidly.
3. Concurrently a small dot appears at the new icon centre, blooms into the
   full accent circle while floating up to its raised position (~0.45 s), and
   the icon rises with it and turns to the accent foreground.
4. Rapid re-taps retarget the hump and let the old badge fade while the new
   one blooms.

Redrawing an SVG hump path in requestAnimationFrame would work but adds JS
work per frame and a second animation clock to keep in sync with the circle.

## Options considered

1. **JS rAF path morphing.** Gives arbitrary liquid deformation, but repaints
   a path every frame and duplicates easing/timing state for the badge.
2. **Per-tab curved backgrounds with clip/crossfade.** Avoids motion, but loses
   the swimming bump and needs tricky masks at bar edges.
3. **Rigid hump SVG translated across tab slots + CSS badge transitions.**
   **Chosen.** The hump is a single path inside a wrapper exactly one tab wide;
   changing `--active-index` translates that wrapper by whole slot widths
   (`translateX(calc(var(--active-index) * 100%))`) with a CSS transition.
   The badge and icon use CSS transitions with the same bloom curve/delay.

## Decision

- `BottomNav.vue` drops visible labels (keeping `aria-label` and
  `aria-current="page"`), exposes `--active-index`/`--tabs`, and renders one
  SVG hump shape plus a `.tabbar__badge` span per tab.
- `style.css` shrinks the bar to `--bar-h: 46px` (plus safe-area padding),
  draws an opaque `--bar-bg` surface with the matching-fill hump above it,
  slides the slot with `--swim-dur: 0.82s` and
  `cubic-bezier(0.65, 0, 0.35, 1)`, and blooms the active badge from a dot at
  the icon centre up by `--bubble-rise: 19px` with the existing theme accent.
  The hump uses a raised-cosine-like cubic (`0.37`/`0.63` control splits) so
  its crown is a soft dome around the 48 px circle, not a sharp peak.
- Reduced-motion disables the transitions; the compositor handles the
  transforms, keeping the mobile WebView cost low.
- Covered by `src/components/BottomNav.test.ts`.

## Consequences

- The nav is 12 px shorter, uses no visible text, and the active tab visually
  rises above the bar inside its accent circle.
- The tailwind-free CSS variables make timing/size tuning local to `.tabbar`.
- A future fourth tab only needs the `tabs` array updated; slot width and hump
  travel derive from `--tabs` and `--active-index`.
