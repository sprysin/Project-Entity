# Project Entity development guidance

Keep game rules consistent across human and AI play. Make the card catalog easy
to expand through shared mechanics, and keep the interface consistent by reusing
established components and styles.

## UI and creative direction

- Before changing the UI, consult **Settings → Debug → Open style guide**. The examples in
  [`src/components/settings/StyleGuide.tsx`](src/components/settings/StyleGuide.tsx)
  show the existing components in use. Check [`src/styles/global.css`](src/styles/global.css)
  and [`src/styles/DuelBoard.css`](src/styles/DuelBoard.css) for shared styles, plus the relevant
  component stylesheet for local patterns.
- The main color palette is the `--ui-*` variables in `global.css`. Use them for general UI.
  Card accent, attribute, and rarity colors are only for the things they name.
- Save chipped (clipped) corners for main action buttons, pop-up panels, and key spots.
  Use plain square corners for ordinary tiles and small badges.
- Start with the closest existing screen or flow. Reuse its components, styles,
  and visual states when the interaction serves the same purpose. Share behavior
  through narrow APIs, and keep unrelated UI separate.
- The creator prefers to write player-facing text, especially printed card effects
  and descriptions. Preserve existing wording and use copy the creator supplies.
  If new wording is needed, ask the creator for the exact text and continue work
  that can proceed without it. Keep placeholder copy out of the game. Draft new
  copy only when the creator explicitly asks you to.
- Settings → Debug is for development. Keep new Debug copy brief and direct,
  and preserve existing wording unless the creator requests a change.
- Use icons only when absolutely needed. Always ask the creator and wait for explicit approval before
  adding an icon anywhere in the game, including on an existing control. This
  applies to library icons,and symbols used as icons. Reuse components
  with their established icons intact. If you use a new library icon you must make sure to state that its new

## Validation strategy

Use the fastest validation path that covers the changed behavior.

- Ask the creator and wait for explicit permission before using computer control,
  including browser or desktop automation to inspect or interact with their UI.
- For most visual checks, ask the creator to run them and give them concrete
  steps and expected results.

For React, CSS, game rules, and TypeScript-only changes:

- Prefer targeted Vitest tests while iterating.
- Before finishing, run `npm test`, `npm run typecheck`, and `npm run build` when proportional to the change.
- Do not launch the desktop app or compile Rust solely to validate frontend-only work.
- Use `npm run dev:frontend` when interactive browser validation is useful.

### Native validation

Run Tauri or native validation when the change involves `src-tauri`, Tauri APIs,
plugins, capabilities or permissions, native dialogs, filesystem integration,
window behavior, application lifecycle, packaging, or behavior that cannot be
verified accurately in the browser. Explain briefly when native verification is
necessary for a change that otherwise appears frontend-only.

Do not run `npm run desktop:build` as a routine check. Release builds enable LTO
and are reserved for packaging, release validation, or changes whose correctness
depends on the packaged application.

## Test maintenance budget

- Default to no new test files and no net growth in test cases or test code lines.
  A completed card or feature does not automatically need its own permanent test.
- Keep `tests/` within approximately 30 executable cases, 1,500 lines, and 100 KiB,
  including fixtures. Ask for explicit approval before exceeding these budgets.
  Case count alone is insufficient: do not bury growth in giant cases or loops,
  compress formatting, or move test code elsewhere to evade the budget.
- Before adding coverage, identify the concrete regression or shared invariant it
  protects and search for an existing test of that behavior. Prefer one representative
  card per reusable mechanic; do not duplicate coverage for every card using it.
- Keep permanent coverage for core game flows, meaningful regressions, hidden
  information, and save/import integrity. Routine UI copy, styling, static card
  definitions, simple wiring, and already-covered effects usually need no new test.
- A production bug warrants the smallest regression check in the relevant existing
  test. Remove lower-value overlap to offset it; preserve distinct critical coverage.
- Whenever tests are touched, delete obsolete scenarios, redundant permutations,
  implementation-detail assertions, and unused fixtures/imports. Each case should
  cover one coherent behavior, not accumulate unrelated feature checks.
- When changing tests, report before/after suite counts and test lines, with a brief
  reason for any growth. Do not add test infrastructure or dependencies just to
  enforce these guidelines unless requested.

## Card architecture for a large catalog

- Give every distinct playable card its own module/file, even when multiple cards
  have identical effects. Only generated tokens or Bombs may share their source
  card's module.
- Look for an existing mechanic first. Cards with the same behavior should share
  its implementation while keeping their own card modules.
- Do not add card-specific activation or selection UI text. Card modules must not
  supply custom prompt titles, instructions, labels, or text overrides to effect or
  cost helpers. Shared UI and mechanic libraries own generic activation text,
  derived from reusable selection data. Printed card effect text remains metadata.
- Contract is a subtype of both Actions and Conditions. Use `actionSubtype` for
  Action Contracts and `conditionSubtype` for Condition Contracts. Shared Contract
  mechanics must support both without changing their normal activation timing.
- Keep individual card rules in their card modules. Do not add card IDs, names, or
  one-card branches to shared combat, AI, UI, or game-flow files.
- When a card needs behavior the engine cannot express, add one reusable mechanic
  with a narrow contract. Make combat, AI, and display consume that contract, then
  implement the card through it. Avoid a second path for the same mechanic.
- Before finishing a new card, verify that another card with the same kind of effect
  could be added by editing only its card module, with focused tests only when the
  test maintenance policy warrants them.

## Expedition

- Keep run coordination, transitions, and focus restoration in
  `src/components/campaign/expedition/Expedition.tsx`. Keep screen-specific
  rendering and styles with the relevant component. Preserve stylesheet order
  through `Expedition.css`.
- Keep Expedition rules and event definitions in `src/game/expedition/`.
  Use its existing public entry point for callers outside the feature.
  Preserve saved runs when changing the run model.

## Working style

- Keep searches and commands scoped; do not inspect generated dependency or build
  directories unless the task requires it.
- Search for an existing implementation before adding a component, hook, helper,
  style, or mechanic. Extend it when it serves the same purpose.
- Keep implementations focused and avoid parallel abstractions that solve the same
  problem. Remove obsolete code made unnecessary by the change when it is safe and
  within scope.
- Reuse an already-running development server or desktop process when practical.
- User instructions for a specific task override these defaults.
