# Status

Updated: 2026-12-31

- **Milestone:** 4 (Opponent simulation) complete, followed by improvements the owner asked for after using the app. Milestone 5 not started.
- **Works:** daily training with FSRS scheduling, simulated games against a weighted opponent, Lichess sign-in and statistics download, mistake sessions, drills, progress page, Learn mode with move shares, settings; data in IndexedDB (database version 3). Rules: `LEARNING.md`.
- **Repertoire:** version 2.0.0 with 295 positions to answer (before: 111). Every other legal move in them has a Stockfish rating.
- **New after Milestone 4:** daily minimum with extra exercises, solved mistakes leave the list, sounds, celebration and runs, no Continue button while a game goes on by itself, corrected explanations with automatic checks.
- **Checks:** type checking, linting, 214 unit tests, 69 end-to-end tests (desktop and mobile Chromium) and production build pass locally on Windows with Node 26.15.1. The GitHub Actions workflow has never run.
- **Checked against the real Lichess (2026-12-31):** complete download of master games in Chromium (65 of 65 positions, 26 s; there are 144 positions now, so it takes about twice as long and has not been repeated); the token endpoint answers browser requests.
- **Not checked:** the real sign-in and the statistics of Lichess players, which need the owner's account. Automated tests use a stand-in for Lichess.
- **Review:** chess-expert read all 295 explanations; 10 corrections applied. The new mistake and daily-minimum rules are covered by tests and a 120-day simulation, not by a specialist review. training-qa reviewed Milestones 3 and 4. Milestone 4: no critical, 1 high, 8 medium and 7 low findings, all corrected. The corrections themselves were not reviewed again.
- **Limits:** a running session is not resumed after a reload, but finished exercises and misses are saved. FSRS uses its default weights.
- **Defects:** none known.
- **Blocking:** nothing.

## Next task

Milestone 5. First check in a browser whether chess.com's Published Data API allows requests from the app (CORS); the fallback is PGN file import. Then PGN parsing, repertoire deviations, exercises from own games, Stockfish worker and Middlegame mode.
