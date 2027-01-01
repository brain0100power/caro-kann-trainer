# Learning logic

How the trainer schedules, chooses and measures. Code: `src/learning/`. Everything here is derived from the stored attempts; no scheduling state is saved.

## Terms

- **First look:** the first time a position appears in a session. Only first looks are rated. Repeats at the end of a session are practice.
- **Training day:** local calendar day starting at 4:00. All intervals are whole training days.
- **Problem:** a first look that was not unaided (wrong move, hint, shown answer, or Learn mode opened during the exercise). Skips are neutral.
- **Seen:** shown in any way, including skips and repeats.

A miss counts from the moment it happens: ending the session or closing the page before the retry records it as failed.

## Scheduling

FSRS-6 from `ts-fsrs`, default weights, no short-term steps. The default weights come from other learners' flashcards, not from chess or from this user.

| Outcome | FSRS rating |
|---|---|
| Unaided | Good |
| Correct after the themes hint only | Hard |
| Correct after a hint naming the piece or square, or after opening Learn mode | Again |
| Correct after a wrong move | Again |
| Not solved, or answer shown | Again |
| Skipped | not rated |

"Easy" is not used: nothing the app measures separates easy from good.

Per position and training day:
- a correct answer is rated only if the position was not seen earlier that day (repeats and skips count as seen);
- a failure is always rated, but at most once.

A position is due when estimated recall falls to the target (setting, default 90%), at the earliest on the next day. A due position that was skipped comes back on the next day.

Attempts dated in the future (wrong device clock) are ignored until that date and reported in a banner.

## Choosing positions

Order of due reviews:

    priority = sqrt(chance of meeting the position) × (1 − estimated recall) × severity

- **Chance of meeting:** see "Move frequencies" below.
- **Severity:** 1.5 if the last problem of an open mistake included a move the engine check rates as clearly worse, otherwise 1. The number of failures is not used, because it already lowers estimated recall.
- **No starvation:** the 3rd, 8th, 13th ... review goes to the position overdue for longest.

The score only ranks positions. The factors 1.5 and the square root are starting points, not measured values, so the app never shows the score.

New positions come in order of their chance of being met, which introduces lines from the start. Every fourth slot goes to the variation with the smallest practised share.

## Move frequencies

Two different numbers are used:
- **Conditional share:** how often White plays a move once a position is on the board. Learn mode shows it, and the simulated opponent draws from it.
- **Chance of meeting a position:** the product of the conditional shares along the line, added up over all move orders. It assumes 1.e4 c6 and that Black follows the repertoire.

The shares come from the Lichess Opening Explorer: games of Lichess players by rating and speed, or master games. The total includes White moves outside the repertoire, so covered moves can add up to less than 100%.

**Fallback:** without data, or below 100 games in a position, four coarse levels in `src/repertoire/frequency.ts` are used. They are a curated estimate, not statistics, and the app says so. They assume that White stays inside the repertoire.

## Simulated games

White draws each move from the conditional shares of the covered moves. The setting "White plays" changes the weights: share² (mostly common moves), share (as in the games), √share (more rare moves), or equal weights. A move without any games is never played, except with equal weights.

- Only games that end in a selected (or the chosen) variation are played. The draw is conditioned on that, which equals drawing freely and discarding the rest. If the games never lead there, the app says so.
- After a correct move the game goes on by itself (can be switched off). After a wrong one, the answer is shown and the game goes on with the repertoire move.
- A game ends where the repertoire line ends.
- At the start of a game, moves already shown in the session and moves of variations that are not selected are played automatically.
- Positions in games are normal exercises: first looks are rated, further looks in the same session are repeats.

## Daily training

1. Slots = session length ÷ (median time per exercise × (1 + share of missed first looks)). Before there are 10 data points: 30 seconds and 30%.
2. Slots are split by weight: 40 reviews, 25 new, 25 simulated games, 10 earlier mistakes. Games are drawn first and start late enough to fit their share; if the share is below two positions, a game is played only on some days. A due position that comes up in one is not asked again. They use only practised positions, and need at least two that were not seen that day. Positions already played in games that day count against their share. Unused slots go to reviews, then new, then mistakes. Weight 0 switches a part off.
3. If more is due than fits, the weights of new positions and games are halved, not removed.
4. New positions are limited per day (default 12).
5. If fewer exercises than the daily minimum are planned (default 15, setting "Exercises, at least"), the training is filled up: first with practised positions that are not due, most urgent first, then with new positions beyond the daily limit. Never with positions seen that day, never beyond the session length, and not from parts with weight 0. The app calls them "extra exercises".
6. When the time is up, remaining planned positions are dropped and stay due. Repeats of missed positions are still shown.

"Earlier mistakes" are open mistakes that are not due and were not seen that day, including solved ones that still need confirmation. If the weight of reviews is 0, due mistakes are included.

## Mistakes

The list on the Train page shows positions **to solve**: missed and not answered unaided since. One unaided first look in a new session removes a position, also on the same day. The repeat at the end of the same session does not.

Behind that, a position with a problem stays **open** until it is recalled unaided on two separate training days. Until then it comes back in the daily training, because a correct answer minutes after the solution says little about long-term memory. **Recurring** means open with problems on at least two days since it was last resolved; **recent** means the last problem was within 7 days.

## Own games

Imported games are compared with the repertoire position by position, so move orders and opening names do not matter. Only games with the user as Black in a Caro-Kann are kept.

- A repertoire position answered with a move that is neither preferred nor accepted is a **miss in a game**. It stays open until it is answered unaided in training after the game.
- Open misses come first in the daily training: positions never practised before among the new ones, the others among the earlier mistakes. Limits and weights apply as usual. "Practise these positions" on the Games page shows only them.
- The Games page shows the repertoire move only on request. During an open exercise that counts as help, like Learn mode.
- Games are not attempts. They change neither intervals nor recall figures.

"Find my mistakes" lets the engine look at the user's moves after the repertoire, up to move 30. Moves that lose at least 1.2 pawns are listed (at most five), unless the position was already lost (worse than -3) or is still won (better than +5). Those with at most two good answers become exercises.

## Punish

White leaves the repertoire with a mistake and Black has to find the way to profit. The exercises are generated: Stockfish rates all white moves in repertoire positions and in positions one move outside, and keeps mistakes that a person could make. A solution must give Black at least one pawn of advantage, or 1.5 without winning material, and start with at most two good moves. A second, deeper search has to confirm it.

- **The goal is played out:** an exercise goes on until checkmate, or until the material is off the board and White cannot win it back. If White can reasonably take back, the line shows that too. Exercises in which nothing is won within six moves, or in which several moves ask for nothing in particular, are left out. An exercise ends with the move that wins something.
- **Claims match the board:** hint and solution name only what is taken from the position before the mistake on, as anyone can count. Every exercise is tested for this.
- A later move may have several good answers. If the user chooses another one than the main line, it counts as right and the line goes on with the main move. Exercises from own games still ask for a single move.
- **Level:** exercises are drawn around the typical rating of the opponents chosen in the settings. The estimated rating depends on the kind of move, the length of the line and how long the engine needs to settle on it. It is a rule of thumb, not a measurement.
- **Real mistakes first:** where at least 100 downloaded games reached the position, mistakes that players really make are preferred.
- Up to a third of a session repeats exercises that were missed. Solved ones rest for 45 days.
- A wrong move or a hint is recorded at once. A correct answer on a day on which help or the solution was seen does not count as solved.
- Results are stored separately and never count for the repertoire. Days with Punish do count as training days.

## Middlegame

A game against the engine from the end of a main line, chosen by the user or at random from the selected variations (never the same one twice in a row). After a move that loses at least 1.2 pawns the trainer stops and offers to take it back, unless the game was already lost or stays won. Nothing is recorded.

## Moves that are not the repertoire move

Any other move counts as a miss, also a good one: the exercise is to recall the repertoire. The feedback says how good the move is:

- with the author's note, if there is one;
- otherwise from `src/repertoire/engine-moves.json`, where Stockfish rated every legal move in advance: loss up to 0.3 pawns "a good move too", below 1 pawn "a little worse", from 1 pawn "a mistake" (this also counts as an engine-rated mistake for severity).

White's best reply is shown from a loss of 0.6 pawns, unless the line would give the answer away.

## Rewards

Designed by the reward-expert agent. Picture and sound follow what an answer proves about the memory (`src/training/rewards.ts`). Grades are replayed from the stored results and never stored themselves. They never influence scheduling.

| Grade | Rule (first match) | On the board |
|---|---|---|
| helped | with a hint or after a wrong move | grey mark, soft tone |
| echo | unaided, but seen earlier today | short flash, quiet note |
| mastered | recall on two days and stability of 21 days just reached | gold, chord, "Mastered" |
| fixed | first unaided answer after a mistake | gold, chord, "Fixed" |
| hard | trouble before, 14 days or more since the last look, or estimated recall below 85% | violet double wave, two notes, and the reason as text |
| clean | any other unaided answer | green wave, one note |

- **Impact:** the piece lands 90 ms after the move. Sound and picture start then, together.
- **Run:** each correct move in a row is the next of five notes and fills one of five segments above the board. The fifth completes the phrase with a chord. Later rounds sound higher and fuller, not louder. Any miss or hint ends a run; skips and repeats do not count.
- **Punish:** correct moves build up to a final blow. It always wins over other effects.
- **Session:** the strip shows one segment per exercise by grade, and plays back as a melody at the end.
- **Repertoire map:** one tile per position: not seen, seen, holding (recalled on two days, stability of 7 days), mastered. Tiles never fade for days off; only a new mistake lowers them.
- No points, levels, lucky bonuses or day streaks: they said nothing about the opening.

## Metrics

Measured results use only the first time a position was seen on a day.

| Name in the app | Kind | Definition |
|---|---|---|
| Recalled unaided | measured, 30 days | unaided ÷ all, for positions practised on an earlier day |
| First move correct | measured, 30 days | solved with the first move, hints allowed ÷ all |
| Practised | measured | positions with at least one first look |
| Due | schedule | practised positions due and not seen today; the total covers selected variations only |
| Mastered | mixed | last two looks on separate days unaided, FSRS stability of at least 21 days, and not due |
| Recall tomorrow | estimated | mean FSRS recall of practised positions on the next day |
| Decisions covered per game | estimated | sum of meeting chances of practised positions ÷ sum of all |
| Weakest | measured | lowest recall among variations with at least 5 reviews; not shown if fewer than two qualify or the lowest value is shared |
