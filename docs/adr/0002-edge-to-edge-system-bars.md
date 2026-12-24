# 0002. Edge-to-edge system bars handled in MainActivity

## Context

On Android the status bar and the bottom navigation bar area showed the flat
native `app_background` colour (`#F5EFE4`) as bands above the gradient header
and below the translucent bottom tab bar. Capacitor 8's default
`SystemBars.insetsHandling = "css"` pads the WebView by the system bar insets
on WebView < 140 (the installed emulator has 133), so the WebView never paints
under the bars and the theme's `windowBackground` shows through.

## Options considered

1. **Match the native window colour to the UI.** A single colour cannot match
   both the top header gradient (`paper-soft`) and the translucent tab bar, and
   the seam stays visible.
2. **Require WebView >= 140.** Not controllable by the app; older devices would
   still get bands.
3. **Own the insets natively.** Disable Capacitor's inset handling, enable
   `EdgeToEdge` in `MainActivity`, consume the system-bar insets and inject them
   as `--safe-area-inset-*` CSS variables. The WebView paints full screen; CSS
   uses `var(--safe-area-inset-*, env(...))`.

## Decision

Option 3. `capacitor.config.ts` sets `SystemBars.insetsHandling: 'disable'`
(style stays `LIGHT`), `MainActivity` enables edge-to-edge after
`super.onCreate()` (which switches to `AppTheme.NoActionBar`, so the launch
theme's action bar is never created), pads the decor only for the keyboard, and
injects the real insets on every insets change and page commit.

## Consequences

- System bars show the real app background: the header gradient runs to the top
  edge and the tab bar's tint continues behind the gesture bar.
- Safe-area handling is independent of WebView version and works on iOS through
  the `env()` fallback.
- `MainActivity` owns inset handling instead of Capacitor; keep the injected
  variable names in sync with `src/style.css`.
