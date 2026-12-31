# Roadmap

A milestone is complete when type checking, linting, unit tests, end-to-end tests and the build pass and its specialist review (if any) is resolved.

1. **Foundation**: board, repertoire graph, verification, Learn mode. Chess-expert review.
2. **Functional training**: Drill mode, hints, answer classification, sessions, IndexedDB history, first settings including theme.
   - Accept when a session can be completed, survives a reload, and hints or retries never count as unaided recall.
3. **Adaptive learning**: FSRS (`ts-fsrs`), prioritization, Mistake mode, daily training, dashboard. Training-QA review.
   - Accept when scheduling and prioritization are tested with a fixed clock and seeded randomness.
4. **Opponent simulation**: Lichess statistics, cache, weighted moves, filters, offline fallback, Simulation mode.
   - Accept when training works without network access and curated weights are never shown as empirical data.
5. **Games and middlegames**: PGN import, chess.com import by username, Lichess import by username, deviations, exercises, Stockfish in a worker, Middlegame mode. Training-QA review of the import.
   - Accept when chess.com games can be imported by username or, if that is unavailable, from an exported PGN file; importing twice creates no duplicates; each exercise links to its original game; variants and games without the user as Black are skipped.
6. **Release**: coverage, final reviews, accessibility, performance, backup and restore, GitHub Pages deployment.
   - Accept when a backup restores the learning state in an empty browser, damaged files change nothing, every page passes the automated accessibility check in both themes, and the build is published after all checks pass.

## Known dependencies

- **Lichess Opening Explorer requires authentication.** Checked on 2026-12-31: `explorer.lichess.org` and `explorer.lichess.ovh` answer 401 without a token. Milestone 4 needs a design for this (see DECISIONS).
- **chess.com Published Data API** (public games, no login): `/pub/player/{username}/games/archives` lists months, `/games/{YYYY}/{MM}` returns games with PGN, URL, time class and rules. Send requests one after another, expect 429, and reuse finished months from the cache. On 2026-12-31 a command-line request and an automated browser both got a Cloudflare challenge (403) without CORS headers. The app tries the request and explains the PGN file as the way out. Do not work around the challenge. The owner confirmed on the same day that the import works in their browser.
- **Stockfish is GPL-3.0.** The owner uses the app personally and does not want to choose a project license. The settings page links to the license, which is part of the build, and to the source code.
- **Lichess game export** answered 404 without a token for existing players (2026-12-31), so the import needs the Lichess sign-in.
- **GitHub Pages** has to be enabled by the owner: Settings > Pages > Source: GitHub Actions.
