# 0029. Sivu as the default detection model

## Context

The Sivu OBB model (ADR 0027) is our own fine-tuned detector for book covers
and spines and showed much better accuracy than the generic saliency/text
pipelines on our validation split. It shipped as the fourth profile while
`balanced` stayed the default for new installs and legacy settings rows.

## Options considered

1. **Keep `balanced` as the default.** Backwards compatible, but new users get
   the weaker generic pipeline until they open Profile and switch manually.
2. **Make `sivu` the default and keep the other profiles selectable.**
   **Chosen.** Existing explicit choices (`quality`, `balanced`, `speed`) keep
   working; only defaults and invalid/missing values change.

## Decision

- `defaultSettings()` and `parseDetectModel()` in `src/store.ts` use `sivu`
  when no valid model is stored. Legacy settings rows without `detectModel`
  load as `sivu`.
- The Profile segmented control keeps the same four options, with Sivu
  selected by default; the hint mentions it is the default.
- Saved rows that explicitly contain `quality`, `balanced` or `speed` are
  preserved.

## Consequences

- New installs and older settings rows that never stored a model use the Sivu
  detector first and fall back to the balanced pipeline if it fails.
- Tests updated in `src/store.test.ts` and `src/views/ProfileView.test.ts`.
