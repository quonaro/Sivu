# 0034. Remove pull-to-refresh

## Context

The local library is the single source of truth on the device, so pulling the
page down to re-read rows from storage has no practical value: every change is
already written to the store and reflected reactively. In practice the gesture
did more harm than good:

- It intercepted touches at the top of the library, competing with the
  immediate sideways book grab (ADR 0033) and breaking drag-to-move on shelves.
- The spring animation translated and scaled the whole page while pulling,
  forcing the browser to recomposite the full shelf on every frame and making
  the gesture visibly laggy on phones.
- The non-passive `touchmove` guard added during a top-of-page touch kept
  scrolling on the main thread.

## Options considered

1. **Keep pull-to-refresh but narrow its gesture area or raise the threshold.**
   Still adds a gesture that fights with book grabbing and still scales the
   page while pulling.
2. **Keep it as a hidden/developer-only action.** The refresh action has no
   user-facing purpose, so maintaining the gesture and spring code is dead
   weight.
3. **Remove pull-to-refresh completely.** Chosen: delete the wrapper component,
   its styles, i18n strings, refresh icon, tests and the now-unused
   `reloadStore()` store action.

## Decision

Option 3.

- Delete `src/components/RefreshView.vue` and its test.
- Library, Stats and Profile render the plain `.view` scroll container again;
  `.library` itself is the flex column that stretches wide cabinets.
- Remove `refresh.*` i18n strings (ru and en), the `refresh` icon, and the
  pull-to-refresh styles from `src/style.css`.
- Remove `reloadStore()` from `src/store.ts`, along with its tests.
- Supersedes the pull-to-refresh parts of ADR 0007 and ADR 0014.

## Consequences

- Touches at the top of a page go straight to native scrolling or book
  grabbing; there is no `touchmove` listener or page transform for refresh.
- The library loses the "pull down to reload" affordance; data refreshes
  through normal store actions (add/import/reset) on every screen.
- Tests in `LibraryView.test.ts` and `store.test.ts` no longer cover refresh
  gestures; `LibraryView.test.ts` keeps checking the `.library` flex column
  used by wide cabinets.
