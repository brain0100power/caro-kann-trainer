# Caro-Kann Trainer

A web app for learning the Caro-Kann Defense as Black. It runs entirely in the browser.

Current state: daily training with spaced repetition, simulated opening games based on Lichess statistics, Punish (take advantage of White's mistakes), middlegames against Stockfish, import of your own games from chess.com, Lichess or PGN files, mistake sessions, drills, Learn mode (explore the repertoire) and a progress page. How it decides what to train: `docs/LEARNING.md`. What follows: `docs/ROADMAP.md`.

```
npm install
npm run dev
```

Requires Node.js 24 or later. Other commands are listed in `CLAUDE.md`.

The app contains [Stockfish](https://stockfishchess.org) 19 as built by [stockfish.js](https://github.com/nmrugg/stockfish.js), licensed under GPL-3.0.

## Your data

Progress, settings and imported games are stored in the browser, separately for each device, browser and web address. Nothing is synchronized. Settings > Backup saves everything to a file and restores it elsewhere, for example to move from `localhost` to the published page. Restoring adds what is missing and can be repeated.

## Publishing on GitHub Pages

1. On GitHub, open Settings > Pages and choose Source: **GitHub Actions**. This is needed once.
2. Open Actions > CI > Run workflow. Later, every push to `main` that passes all checks is published.

The page appears at `https://<user>.github.io/caro-kann-trainer/`. If the repository is renamed, change `base` in `vite.config.ts` and the address in `playwright.config.ts`.
