# 0041. Search as a modal and scanner system-bar chrome

## Context

Book search from the scanner used to replace the whole view (`step = 'search'`),
with its own dark header and light page body. It also duplicated the scanner's
safe-area spacing and hid the capture/confirm state underneath.

On Android the scanner is dark regardless of the app theme. The status bar must
stay transparent over the scanner's own background (camera stage or dark
editor), while its controls must remain below the system bar, matching the
pre-existing control positions. Search and confirm are light bottom sheets, so
their navigation-bar icon polarity differs from the dark camera/crop edge.

## Decision

- `ScanSearchPanel` is a `Modal` (bottom sheet on phones, centred card on wide
  screens), opened by an `open` flag while `capture`/`confirm` stays mounted.
  Cancelling restores the same state; picking a result returns to confirm.
- The scanner shell drops its top safe-area padding (`.app:has(.scan)`), and
  the camera stage/editor paints edge-to-edge behind the transparent status bar.
  Floating controls offset themselves with `var(--safe-top)` so the system bar
  never covers UI.
- `ThemeBarsPlugin` accepts an optional `navigationDark` separately from the
  status-bar polarity. Scanner steps use light status icons (`syncScanBars`),
  dark navigation icons when a light sheet covers the bottom (search/confirm),
  and light navigation icons for the full-screen camera/crop.

## Consequences

- Search no longer loses or duplicates scanner state and closes back to the
  exact screen it was opened from.
- Scanner chrome stays dark on light themes without covering controls; the
  status bar is genuinely transparent over the camera/editor background.
- Native and web chrome must stay in sync through `syncScanBars`,
  `syncCropBars`, and `restoreThemeBars`.
