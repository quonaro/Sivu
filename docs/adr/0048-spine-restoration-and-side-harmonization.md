# 0048. Spine restoration and cross-side brightness/white-balance alignment

## Context

After ADR 0046 the learned restoration model ran only on front/back covers;
the spine kept the conservative classic `enhanceImage()` pass. Because front,
spine and back are separate photos taken under different light/exposure, the
stored sides could still differ visibly in brightness and colour cast —
especially in the flat UV preview, where they sit side by side. A book scanned
from the spine in brighter light and covers in dimmer light showed a bright
spine between two darker covers, and a remaining specular circle from a lamp
glare. The restoration model is trained at a fixed 2:3 64×96 cover input, so
spines cannot simply be stretched into it (and tiling a narrow spine into
2:3 chunks performed worse in a synthetic check: mean PSNR 19.04 dB degraded
→ 19.55 dB letterboxed, 19.36 dB stretched, 18.77 dB tiled).

## Options considered

1. **Run the cover model on a stretched spine (`64×96`).** Simple, but
   distorts the vertical design and was slightly worse than letterboxing.
2. **Tile the spine into 2:3 pieces and run the model per tile.** Matches the
   training aspect, but multiplies inference time (4–7 runs on CPU WASM) and
   actually degraded PSNR on the synthetic check, with seam risks.
3. **Letterbox the whole spine into `64×96` preserving aspect and apply only
   the centred strip residual.** **Chosen.** One inference per spine, keeps
   geometry, and edge-replication padding gives continuous input.
4. **Cross-side harmonization based on full colour matching.** Would erase
   genuinely different cover/spine designs (e.g. dark cover with bright
   spine). Rejected.
5. **Bounded gain from robust midtone luma and bright-neutral white cast.**
   **Chosen.** Aligns exposure and colour cast while clamping the change.

## Decision

- **Spine model pass (`src/restore.ts`)**: `restoreSpine()` scales the spine
  to the model height, computes a centred strip width from its aspect (clamped
  to 64 px), packs edge-replicated columns into the same 64×96 NCHW tensor,
  runs the same worker request, and samples the residual only inside the
  strip (bilinear, edge-clamped). The spine residual is capped at ±0.35 per
  channel as a safety net for the out-of-distribution aspect. Any failure
  returns null and the classic-normalised photo is kept, like covers.
- **Scan flow**: `scanPhotos.enhancePhoto()` picks `restoreSpine` for spines
  and `restoreCover` for covers. The restoring overlay now says
  «Улучшаем фото…» / “Enhancing the photo…” and also shows for spines.
- **Cross-side alignment (`src/harmonize.ts`)**: each side is analysed at
  ≤160 px: median luma of non-clipped pixels (`16..240`) is the exposure
  reference; bright low-saturation pixels (luma ≥ max(median, 140), chroma
  ≤ 0.22) give a per-channel white-balance cast when present. All present
  usable sides move toward their mean luma and mean cast with bounded gains
  (luma 0.8–1.25, normalized colour 0.9–1.1). Sides whose change is under
  epsilon (2% luma / 1.5% colour) keep their original data URL (no re-encode);
  unchanged/undecodable sides are untouched. `harmonizeSides()` is called when
  a new book is saved (`useScanLookup.saveBook`).
- **Photo replacement**: `scanPhotos.alignReplacement()` calls
  `matchSideTo()` so a replaced side is aligned to the other stored sides
  without re-encoding them.
- **Existing books**: `src/bookPhotos.ts` runs `restoreSpine` on the stored
  spine (when present) and harmonizes all sides; the book sheet exposes a
  subtle «Улучшить фото» / “Enhance photos” action that stores the result.
- **Limits**: the harmonization cannot remove a strong compact glare circle
  (the model only predicts a smooth low-frequency residual; blown-out pixels
  are not recovered). The action re-runs the model on the spine; repeated
  use is safe but re-encodes changed sides.

## Consequences

- Spines get the same smooth glare/cast correction as covers, with one extra
  worker inference (same budget as a cover) and no retraining.
- Front, spine and back now sit at a common brightness and white balance for
  new books; existing books get the same result via the sheet action.
- Pure helpers (`measureSide`, `harmonizationGains`, `applyGain`,
  `packSpineInput`, `applySpineResidual`, `spineStripWidth`) are unit-tested;
  data-URL flows are tested with mocked canvas/worker.
- Spines still need the B pass before the model (same as covers); the model
  itself does not recover overexposed glare pixels.
