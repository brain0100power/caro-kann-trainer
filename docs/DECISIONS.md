# Decisions

1. **Repertoire as SAN lines, compiled into a graph.** Authors write move orders; the graph builder replays them, merges equal positions and rejects illegal, contradictory, unanswered or duplicate entries. It runs at startup, in tests and in `verify:repertoire`. This replaces a separate schema library: TypeScript checks the shape, the builder checks the chess.
2. **Position identity from chess.js.** chess.js emits an en passant square only when the capture is legal, which is exactly the identity needed for transpositions.
3. **Four move categories** (`play`, `also`, `outside`, `mistakes`). Needed to tell the user that a move is sound but not in the repertoire.
4. **Engine check stored in the repository.** `docs/engine-evaluations.json` records Stockfish results at a fixed node count. A unit test fails if it no longer matches the repertoire or if a label contradicts the evaluation. Thresholds (loss up to 0.50 for preferred, 0.65 for accepted, at least 0.60 for mistakes) are pragmatic limits, not theory.
5. **TypeScript 6.0.** typescript-eslint 8 supports TypeScript below 6.1.
6. **Black at the bottom, theme follows the system.** Both become stored settings in Milestone 2.

7. **Append-only attempts.** Every finished exercise is stored as one record. Statistics and, later, scheduling are derived from these records, so the scheduler can be changed without losing history.
8. **Outcome order.** Wrong move (`retried` or `failed`) outweighs hint (`hinted`), which outweighs `unaided`. Showing the answer is `failed`. A skip is neutral. A sound move outside the repertoire is a recall miss, but is stored as `outside`, not `mistake`.
9. **Repeats at the end of a session** help short-term learning only. They are flagged and excluded from results.
10. **FSRS-6 instead of FSRS-7.** Both are in `ts-fsrs` 6. FSRS-7 schedules within the day and its intervals react strongly to the target (a first correct answer: 5 days at 90%, 38 days at 80%). FSRS-6 works in whole days, which fits one training session a day.
11. **Memory is replayed, not stored.** All attempts are replayed at startup and after each answer. Rules can change without a migration.
12. **Editorial move frequencies.** Without game data, four coarse levels estimate how often White plays a move. They are labelled as estimates in the app.
13. **Learning rules** (ratings, priority, daily composition, metrics) are documented in `LEARNING.md`.
14. **Lichess sign-in in the app** (the owner's choice over a bundled snapshot). OAuth with PKCE, no permissions requested, token stored only in this browser's IndexedDB and never exported. Master games need no sign-in (checked on 2026-12-31).
15. **Statistics are downloaded in advance,** one request at a time for all positions in which White moves, and stored per filter selection. Training never waits for the network.
16. **Simulated games are planned before the session.** Black's part of the line is fixed, so a game is a list of positions, and drills, repeats, time limit and statistics work unchanged.
17. **Every legal move is rated in advance** instead of running Stockfish in the browser during training. Feedback is instant and works offline; the price is a longer script run after changing the repertoire.
18. **Sounds are synthesized** with the Web Audio API, so there are no audio files, licenses or downloads. Correct answers in a row climb in pitch.
19. **The daily training is filled up to a minimum** (the owner found short days unsatisfying). Early reviews cost little: FSRS lengthens the interval less when recall was still high.
20. **Punish exercises are generated in advance** with the full Stockfish (`npm run generate:punish`), not while playing. They are stronger and checked twice, start at once and work offline. The difficulty is an estimate by rules (kind of move, length, how long the engine needs), not measured with players, and the app says "estimated".
21. **Two engines.** Scripts use the full Stockfish. The app loads the small single-threaded one (1.8 MB) in a worker when it is first needed, because GitHub Pages cannot send the headers that the threaded build requires. Balances of repertoire positions are stored in advance, so the small engine only evaluates what is new.
22. **Scores of different depths are never compared.** With several best moves requested, only the last depth at which all of them were scored counts. A mix once made refuted moves look best.
23. **Results of Punish and of exercises from own games are stored apart** from the repertoire attempts, so they never change scheduling or recall figures.
24. **Own games influence training only through repertoire positions.** A position answered differently in a game is treated like an earlier mistake until it is answered unaided after that game. The game itself is not an attempt: it was played under other conditions.
25. **Imports ask the sites directly** from the browser and fall back to a PGN file. chess.com answered automated requests with a Cloudflare challenge on 2026-12-31, which the app does not try to get around. Lichess hid the games of existing players from requests without a sign-in, so the app uses the sign-in token.
26. **Weak opponents below 1320** (the lowest rating Stockfish offers) draw from the ten best moves, with worse ones more likely the lower the rating. The ratings of both kinds are approximate.
27. **A backup is one JSON file** with a format number. It holds what the user did, not what can be downloaded again, and never the Lichess sign-in. Every entry is checked when reading, because the file may be damaged or come from someone else: links only to the two game sites, moves only if they can be played.
28. **Restoring merges** instead of replacing, so two devices can be combined and nothing is lost by opening an old backup. Everything is written in one transaction, then the app starts again from the store.
29. **Known moves are computed at build time.** Replaying the repertoire took about half of the start-up time. The build passes the results on, and a move that is missing there is simply calculated. Start-up on a processor slowed down four times fell from about 1.4-1.7 s to about 0.9 s.
30. **The board is hidden from screen readers** and replaced by a description in words. The board library offers 32 unnamed buttons, each a stop for the Tab key. Moves can be typed in every mode.
31. **Content security policy** in the built page: only own scripts, connections only to Lichess and chess.com. It protects the stored Lichess sign-in.
32. **The deployment job runs only when GitHub Pages is enabled,** so the checks stay green until the owner decides.
33. **Points and levels were built and removed again.** The owner did not like them. They were the same for every answer and said nothing about the opening.
34. **Rewards follow the strength of the recall.** A reward-expert agent designed the system: common answers get a short, physical hit, and rare events (a fixed mistake, a mastered position, the end of a combination) get more. Its sources support surprise over repetition, medium over extreme effects, and information over points; that this holds for this app is its judgment. All timings, colors and notes are design choices.
35. **The wave of light is one 8 × 8 pixel canvas,** scaled up. With 64 separately animated squares a slowed-down phone profile stood still for over a second.
