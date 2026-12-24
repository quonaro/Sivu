# 0010. Ported theme system, accent palette and circular wipe from SubsTrack

## Context

Sivu shipped a single light paper palette (`--paper`, `--wine`, `--ink`, ...).
SubsTrack already had a multi-preset theme system with accent colors, light /
dark / system modes, a pre-paint theme cache and a circular theme-wipe
animation. The goal was to bring the same system and interaction to Sivu
without changing the paper/wine component markup or losing the existing
library look.

## Options considered

1. **Introduce Tailwind and copy SubsTrack's `@theme` tokens verbatim.** Would
   require rewriting every Sivu component and its custom CSS.
2. **Replace Sivu's CSS variables with `--color-*` names.** Touches every rule
   and gives no product benefit.
3. **Keep Sivu's variable names as aliases over registered `--color-*` tokens,
   port `theme.ts` + `themeWipe.ts` and expose the picker in Profile.**
   Existing CSS keeps working while every surface and accent follows presets,
   theme mode and accent selection.

## Decision

Option 3.

- `src/theme.ts` owns `ACCENTS`, `THEME_PRESETS`, `PRESET_FALLBACK`, parsing
  helpers, `effectiveTheme`, localStorage cache (`bookshelf:theme`) and
  `applyThemeToDom` / `applyCachedTheme`. It also syncs the native system bars
  through `ThemeBarsPlugin` on Android (icons, window background behind the
  edge-to-edge WebView, persisted for the next launch) and Capacitor
  `SystemBars` on other native platforms.
- `src/style.css` registers `--color-app-*`, `--color-accent*` and `--wipe-r`
  as typed custom properties so theme colors interpolate (450 ms on `html`).
  Legacy names (`--paper`, `--white`, `--ink`, `--wine`, ...) are aliases/
  `color-mix()` derivatives of the tokens. Contexts that are always dark
  (camera/crop/3D preview, shelf wood and book props) keep fixed colors.
- `src/themeWipe.ts` is a direct port of SubsTrack: an accent-colored disc
  expands from the tap point, settings are committed and the theme applied
  under full cover, then a transparent hole reveals the new theme.
  `prefers-reduced-motion` and non-animated environments fall back to a plain
  apply. `html.theme-wipe` freezes transitions while the swap happens.
- `src/components/ThemeSettings.vue` lives in Profile: theme mode segmented
  control, preset preview grid (each preset also selects its accent) and
  accent swatches. Pending selection state keeps the picker stable during the
  wipe. Labels are localized in `i18n.ts`.
- `index.html` mirrors `applyCachedTheme` inline so the saved theme paints
  before the first frame; a first launch without cache paints the default
  light warm palette. Both implementations set theme properties one by one and
  never assign `style.cssText`, because Android's `MainActivity` injects
  `--safe-area-inset-*` inline on the same root element (wiping it makes the
  WebView content overlap the status bar). `main.ts` applies the cached theme,
  then the stored settings once the DB is ready, and listens for
  `prefers-color-scheme` changes in `system` mode.
- Settings row gains `themeMode`, `accent`, `preset`. Missing/invalid values
  in older rows fall back to `light`, `orange`, `warm`.

## Consequences

- Sivu defaults to a light warm paper look close to the previous palette but
  now supports dark/system modes, five presets and seven accent colors.
- New UI surfaces should use the `--color-*` / legacy tokens, not hard-coded
  light-theme RGB values, or dark presets will break them.
- On Android `ThemeBarsPlugin` (`android/.../ThemeBarsPlugin.java`) sets the
  native decor background and light/dark appearance of both system bars from
  the applied theme/preset, mirrors them into SharedPreferences and re-applies
  them in `MainActivity.onCreate` (after Capacitor's own initial SystemBars
  post) and on configuration changes. The bars stay transparent so the WebView
  paints the themed background under them; content is kept below the status bar
  by the CSS `--safe-area-inset-*` padding injected by `MainActivity` (theme
  cache code must never overwrite those inline variables). The crop editor
  temporarily overrides the bars with its dark `#14100d` background without
  persisting it.
- Native launch window/splash remains the light paper fallback before the
  WebView boots; runtime system bar icon style and background follow the theme.
- Tests cover theme parsing/presets/cache/DOM application, wipe cleanup and
  reduced motion, store persistence/migration and Profile theme controls.
