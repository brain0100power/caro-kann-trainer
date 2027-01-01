# Caro-Kann Trainer

Adaptive web trainer for the Caro-Kann as Black. Goal: practical learning per minute, not the number of memorized lines.
Start with `docs/STATUS.md`; milestones are in `docs/ROADMAP.md`, reasons in `docs/DECISIONS.md`.

## Architecture

Static client-side app: React, strict TypeScript, Vite. No backend, accounts, tracking or runtime LLM. Published by CI on GitHub Pages under `/caro-kann-trainer/`.

- `src/chess/`: position identity and move helpers around chess.js
- `src/repertoire/`: authored data (`data/*.ts`), graph builder with validation, move judgment
- `src/opponent/`: Lichess client, move statistics, weighted opponent
- `src/learning/`: scheduling (FSRS), planning, statistics; rules in `docs/LEARNING.md`, keep it in step with the code
- `src/engine/`: UCI client for the Stockfish worker, balances (always seen from Black)
- `src/punish/`: exercises in which White errs: generation rules, estimates, sessions
- `src/games/`: PGN, import from chess.com and Lichess, comparison with the repertoire
- `src/middlegame/`: starting positions, computer opponent
- `src/training/`: exercise rules, attempts, session flow, rewards (pure functions)
- `src/settings/`, `src/storage/`: validated settings; IndexedDB store with an in-memory fallback; backup files
- `src/components/`, `src/features/<mode>/`: UI only
- `scripts/`: repertoire verification, Stockfish evaluation, exercise generation

Domain logic does not import React. Pass clocks, randomness and network access in as arguments.

## Commands

- `npm run dev`
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e` (builds first): independent, run them in parallel
- `npm run verify:repertoire`: fast structural check
- `npm run evaluate:repertoire`: Stockfish check of new or changed positions; required after changing accepted moves or mistakes
- `npm run evaluate:moves`: Stockfish rating of all other legal moves; required after adding positions or changing listed moves (a full run takes about 10 minutes, unchanged positions are reused)
- `npm run generate:punish`: creates the Punish exercises; run it after adding positions (a full run takes about an hour, results are cached)

TypeScript stays on 6.0.x until typescript-eslint supports 7.

## Invariants

- Position ids are permanent: learning data will refer to them. Never rename or reuse one.
- Never type FENs by hand in repertoire data. Author SAN lines; the graph derives positions.
- Position identity is the first four FEN fields, with en passant only when capture is legal.
- One preferred move per Black position. `also` counts as correct; `outside` is sound but not in the repertoire; `mistakes` must be clearly worse according to the engine.
- Never call a move bad merely because it is outside the repertoire.
- Never invent statistics, evaluations or sources.
- Notes in `outside` and `mistakes` appear before a retry, so they must not name an accepted move.
- Sounds and rewards never influence scheduling or statistics. Grades of answers are derived from results and never stored. Rules in `docs/LEARNING.md`.
- A Punish exercise ends with the move that wins something, and claims only what is taken on the board.
- Results of Punish and of own-game exercises are stored apart and never influence scheduling or repertoire statistics.
- Attempts are append-only. Repeats and skips never count in statistics.
- Database changes get a new version block in `src/storage/store.ts`; never edit a released one.
- Data in a backup file is untrusted: check every entry in `src/storage/backup.ts`. New kinds of user data belong in the backup; raise its format when older versions would misread it.
- The content security policy in `vite.config.ts` lists every site the app may contact.
- Scheduling state is derived from attempts and never stored. Same-day looks never lengthen an interval.
- Move frequencies in `frequency.ts` are editorial estimates; label them as such, and never mix them with game statistics without saying so.
- The Lichess token is a secret: never log, export or display it. Tests never contact Lichess or chess.com.
- A failed first attempt, a hint or a revealed answer never counts as unaided recall.

## Working rules

- The user is fine with the main session running on Opus. Subagents stay on Sonnet or Haiku. No paid extra usage unless the user agrees.
- At most two subagents at once, normally one specialist review per milestone, with a narrow scope.
- `chess-expert` for chess content, `training-qa` for learning logic and persistence, `reward-expert` for rewards, sounds and motion, `utility-worker` for mechanical work only. They report; the main session makes the changes.
- Do not commit or push unless the user asks. Never force-push.
- Never disable a failing test. Update `docs/STATUS.md` after meaningful changes.
