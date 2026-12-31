# Status

Updated: 2026-12-31

- **Milestone:** 1 (Foundation) complete. Milestone 2 not started.
- **Works:** Learn mode with board (click and drag), variation selection, history, move explanations, alternatives, themes and plans; repertoire graph, verification and Stockfish evaluation.
- **Checks:** type checking, linting, unit tests, end-to-end tests (desktop and mobile Chromium), production build pass locally on Windows with Node 26.15.1. The CI workflow has not run yet.
- **Review:** chess-expert findings of 2026-12-31 are resolved. One suggestion (Two Knights 6.Bc4 Nf6) was rejected: 6.Bc4 loses a piece to 6...dxc4.
- **Defects:** none known.
- **Blocking:** nothing for Milestone 2. Milestone 4 needs the Lichess access decision (see DECISIONS).
- **Setup:** Node.js 22.12 or later is required; installed on the owner's PC.

## Next task

Milestone 2: add `src/storage/` (IndexedDB via `idb`, versioned schema), a pure drill state machine in `src/training/` that classifies each exercise as unaided, hinted, retried, failed or skipped, and the Drill view on top of it.
