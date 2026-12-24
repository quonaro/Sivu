# 0025. Unified physical book proportions across UV, 3D, shelf and thumbnails

## Context

The same book face was rendered differently in each view. The UV unwrap and
the WebGL 3D preview used the physical `width : height : thickness` proportions
from `resolveBookSize`, while the shelf independently clamped dimensions:
height from physical height, spine width from `thickness * 0.7` with a 16–48 px
floor/cap, and cover depth with its own 60–160 px clamp. `thumbnailBookBox` had
similar independent thickness clamps.

On the shelf this made a face box a different aspect ratio than the UV cell
for the same book. `.book__spine-img` uses `object-fit: cover`, so the shelf
showed a different center crop than the UV unwrap and 3D preview — for a thin
book the 16 px spine floor zoomed the spine photo and cut off its top/bottom
(e.g. the author line), while the UV view showed the full photo. Books without
a stored size also varied by page count on the shelf but used the default
132×200×36 mm book in UV/3D.

## Options considered

1. **Change the UV unwrap to match the shelf clamps.** Cheap, but UV is the
   source of truth for the face photos and would stop matching the 3D preview
   and physical size edits.
2. **Keep the clamps and switch shelf photos to `object-fit: fill`.** Removes
   the crop, but visibly stretches every spine/cover versus both the UV and 3D
   views.
3. **Use one physical ratio source and one uniform scale per book everywhere.
   Chosen.** All renderers derive face aspect ratios from `resolveBookSize`;
   the shelf only chooses an overall display height and scales every dimension
   by that single factor.

## Decision

- `bookFaceRatios(size)` in `src/bookSize.ts` returns the physical cover ratio
  (`width / height`) and spine ratio (`thickness / height`) from
  `resolveBookSize`, falling back to the default trade paperback. `faceAspect`
  in `src/three/bookTexture.ts` delegates to it.
- `shelfBookBox` / `shelfSpineBox` in `src/shelf.ts` pick one uniform display
  height (`clamp(height * 0.65, 100, 168)` px, multiplied by the viewport scale
  tier) and derive spine width and cover depth from `bookFaceRatios`. The
  independent `MIN_SPINE_W`/`MAX_SPINE_W`, cover-depth and thickness clamps are
  removed; `pages` stays in the signatures for callers but geometry follows the
  physical size (or the default book) like UV/3D.
- `thumbnailBookBox` fits the same ratio pair into the 62×84 px thumbnail box
  without a separate thickness clamp.
- `bookFaceRatios` now drives UV cells, `BookSpine` faces, `BookFace`
  thumbnails and the 3D face canvases, so the centered `object-fit: cover` crop
  is identical in every view. Only overall scale and camera projection differ:
  the shelf still turns the cover edge-on and prefilter it into a strip
  (ADR 0010).
- `faceSize` canvas width floor lowered from 16 px to 1 px so very thin 3D
  spine textures keep their exact aspect instead of being cropped differently.

## Consequences

- A spine or cover photo maps to the same part of the source image in UV,
  3D, shelf, drag ghost and search thumbnails; size edits update all of them
  identically.
- Thin books now render with genuinely thin spines on the shelf instead of a
  16 px minimum. Shelf capacity and reflow follow the proportional widths;
  very thin books have a narrower touch target, which is the cost of matching
  reality.
- Books without a stored physical size render as the default 132×200×36 mm
  trade paperback everywhere instead of using page-count-derived shelf sizes.
- Supersedes the per-dimension clamp portions of ADR 0005 and ADR 0019; the
  shelf camera angles, projection and prefiltered cover strip remain unchanged.
- Tests pin `bookFaceRatios`, aspect preservation for shelf/thumbnail boxes
  (including thin and extreme formats), default-size fallback, and the updated
  shelf capacity numbers.
