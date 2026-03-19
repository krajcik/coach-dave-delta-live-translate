# Contributing

## Scope

This project focuses on:

- Safe patching of the installed Electron shell
- Background translation without blocking the UI
- Cache correctness
- Translation quality for sim racing terminology

## Guidelines

- Keep the app responsive. Do not add blocking work to the Electron main process.
- Preserve reversibility. The uninstall script must restore the original app state.
- Avoid product-specific hardcoding when a configurable option is reasonable.
- Keep prompts concise and deterministic.
- Prefer small, reviewable changes.

## Before Opening a PR

1. Run `npm run check`
2. Verify install and uninstall scripts still work
3. Confirm that untranslated text still renders immediately
4. Confirm that translated text is cached and reused

## Translation Changes

If you adjust prompt wording or translation heuristics, explain:

- what problem you observed
- what class of strings improves
- whether it changes cache behavior
