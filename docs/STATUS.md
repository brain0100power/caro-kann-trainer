# Status

Updated: 2027-01-01

- **Milestone:** 6 (Release quality) complete. All planned milestones are done.
- **Works:** daily training with FSRS scheduling, simulated games, Punish, middlegames against Stockfish, import of own games (chess.com, Lichess, PGN file) with comparison and mistake search, mistake sessions, drills, Learn mode, progress page, settings, backup and restore; data in IndexedDB (database version 4). Rules: `LEARNING.md`.
- **Repertoire:** version 2.1.0 with 330 positions to answer. Every other legal move in them has a Stockfish rating. 7.4% of master games after 1.e4 c6 leave it at a White move without an answer (before: 14.6%); see `REPERTOIRE.md`.
- **Punish:** 1225 generated exercises from 862 positions, estimated ratings from below 1000 to above 2000. Each is played out until something is won on the board; 302 in which that does not happen were left out.
- **Checks:** type checking, linting, repertoire check, 344 unit tests, 113 end-to-end tests (desktop and mobile Chromium, 1 skipped: dragging on mobile) and production build pass locally on Windows with Node 26.15.1. The browser tests also pass when limited to two processor cores. They include an automated accessibility check (axe) of every tab and an answered exercise in both themes.
- **Rewards:** designed by reward-expert and built on 2027-01-01 (rules in `LEARNING.md`). Checked with pictures at fixed times, loudness measurements and frame times: smooth at normal speed; with the processor slowed down four times the final blow has one pause of about 50-150 ms. Nobody has listened to the sounds yet except the owner, and no real phone was tested. The expert has not reviewed the result.
- **Start-up:** about 0.2 s on the development computer and 0.9 s with a processor slowed down four times (before: 0.3 s and 1.4-1.7 s).
- **Deployment:** published at https://brain0100power.github.io/caro-kann-trainer/ after every push to `main` that passes the checks. The first publication was tried in a browser: the page loads, an exercise can be solved and the result survives a reload.
- **Checked by the owner:** importing from chess.com works in a normal browser.
- **Not checked for real:** the Lichess sign-in, statistics of Lichess players and the Lichess game import need the owner's account. Automated tests use stand-ins.
- **Review:** chess-expert read the 35 new positions (8 texts corrected). training-qa reviewed backup and restore (1 critical, 1 high, 2 medium, 3 low findings, all corrected and mostly covered by new tests). The corrections were not reviewed again.
- **Limits:** difficulty of Punish exercises and strength of the computer are approximate. A running session, Punish series or middlegame is not resumed after a reload; results are saved. No test with a real screen reader. Progress is not synchronized between devices.
- **Defects:** none known in the app. One browser test run on GitHub failed for an unknown reason (commit d3a4783, 2027-01-01); the log needs a sign-in. The next run passed, and so did 272 repeated tests on two processor cores. Failures now appear as public notes on the run, so the next one can be identified.
- **Blocking:** nothing.

## Next task

The owner moves the progress from `localhost` with a backup and tries the Lichess sign-in on the published page. Ideas are in `REPERTOIRE.md` under possible extensions.
