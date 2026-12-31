# Status

Updated: 2026-12-31

- **Milestone:** 2 (Functional training) complete. Milestone 3 not started.
- **Works:** Train mode with drills, progressive hints, retries, skips, feedback, session summary and repeats; Learn mode; settings; history and settings in IndexedDB.
- **Checks:** type checking, linting, 66 unit tests, end-to-end tests (desktop and mobile Chromium) and production build pass locally on Windows with Node 26.15.1.
- **Review:** chess-expert reviewed the repertoire in Milestone 1 (one suggestion rejected: Two Knights 6.Bc4 loses a piece to 6...dxc4). Training logic has not had an independent review; it is planned for Milestone 3.
- **Limits:** a running session is not resumed after a reload, but every finished exercise is saved. Session planning is a simple interim rule.
- **Defects:** none known.
- **Blocking:** nothing for Milestone 3. Milestone 4 needs the Lichess access decision (see DECISIONS).

## Next task

Milestone 3: add `ts-fsrs`, derive card state from first-look attempts in `src/learning/` with a documented outcome-to-rating mapping, then prioritization, Mistake mode, daily training and the dashboard. Ask `training-qa` for a review.
