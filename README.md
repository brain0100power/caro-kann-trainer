# Caro-Kann Trainer

A web app for learning the Caro-Kann Defense as Black. It runs entirely in the browser.

Current state: daily training with spaced repetition, simulated opening games based on Lichess statistics, Punish (take advantage of White's mistakes), middlegames against Stockfish, import of your own games from chess.com, Lichess or PGN files, mistake sessions, drills, Learn mode (explore the repertoire) and a progress page. How it decides what to train: `docs/LEARNING.md`. What follows: `docs/ROADMAP.md`.

```
npm install
npm run dev
```

The app contains [Stockfish](https://stockfishchess.org) 19 as built by [stockfish.js](https://github.com/nmrugg/stockfish.js), licensed under GPL-3.0.

Requires Node.js 24 or later. Other commands are listed in `CLAUDE.md`.
