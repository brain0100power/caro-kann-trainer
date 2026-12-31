# Status

Updated: 2026-12-31

- **Milestone:** 4 (Opponent simulation) complete, except for one manual check (below). Milestone 5 not started.
- **Works:** daily training with FSRS scheduling, simulated games against a weighted opponent, Lichess sign-in and statistics download, mistake sessions, drills, progress page, Learn mode with move shares, settings; data in IndexedDB (database version 3). Rules: `LEARNING.md`.
- **Checks:** type checking, linting, 194 unit tests, 55 end-to-end tests (desktop and mobile Chromium) and production build pass locally on Windows with Node 26.15.1. The GitHub Actions workflow has never run.
- **Checked against the real Lichess (2026-12-31):** complete download of master games in Chromium (65 of 65 positions, 26 s); the token endpoint answers browser requests.
- **Not checked:** the real sign-in and the statistics of Lichess players, which need the owner's account. Automated tests use a stand-in for Lichess.
- **Review:** training-qa reviewed Milestones 3 and 4. Milestone 4: no critical, 1 high, 8 medium and 7 low findings, all corrected. The corrections themselves were not reviewed again.
- **Limits:** a running session is not resumed after a reload, but finished exercises and misses are saved. FSRS uses its default weights.
- **Defects:** none known.
- **Blocking:** nothing.

## Next task

Milestone 5. First check in a browser whether chess.com's Published Data API allows requests from the app (CORS); the fallback is PGN file import. Then PGN parsing, repertoire deviations, exercises from own games, Stockfish worker and Middlegame mode.
