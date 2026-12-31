# Status

Updated: 2026-12-31

- **Milestone:** 3 (Adaptive learning) complete. Milestone 4 not started.
- **Works:** daily training with FSRS scheduling and prioritization, mistake sessions, drills by variation, progress page, Learn mode, settings; history and settings in IndexedDB (database version 2). Rules: `LEARNING.md`.
- **Checks:** type checking, linting, 131 unit tests, 39 end-to-end tests (desktop and mobile Chromium) and production build pass locally on Windows with Node 26.15.1. The GitHub Actions workflow has never run.
- **Review:** training-qa reviewed Milestone 3. No critical, 3 high, 7 medium and 4 low findings; all corrected, with tests for the logic. The corrections themselves were not reviewed again.
- **Limits:** a running session is not resumed after a reload, but finished exercises and misses are saved. Chances of meeting a position are editorial estimates. FSRS uses its default weights.
- **Defects:** none known.
- **Blocking:** Milestone 4 needs the Lichess access decision (see DECISIONS).

## Next task

Milestone 4: Simulation mode against a weighted opponent. Start with the editorial weights in `src/repertoire/frequency.ts` as the offline fallback, then add game statistics behind the same `WhiteWeight` interface (`src/learning/encounter.ts`), and add simulation as the fourth part of the daily training (suggested weight 25).
