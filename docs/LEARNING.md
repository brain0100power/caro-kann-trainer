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

- **Chance of meeting:** product of White's move shares along the line, with transpositions added up. The shares come from four coarse levels in `src/repertoire/frequency.ts`. They are the author's judgment, not statistics. Milestone 4 replaces them with game data where available.
- **Severity:** 1.5 if the last problem of an open mistake included a move the engine check rates as clearly worse, otherwise 1. The number of failures is not used, because it already lowers estimated recall.
- **No starvation:** the 3rd, 8th, 13th ... review goes to the position overdue for longest.

The score only ranks positions. The factors 1.5 and the square root are starting points, not measured values, so the app never shows the score.

New positions come in order of their chance of being met, which introduces lines from the start. Every fourth slot goes to the variation with the smallest practised share.

## Daily training

1. Slots = session length ÷ (median time per exercise × (1 + share of missed first looks)). Before there are 10 data points: 30 seconds and 30%.
2. Slots are split by weight: 40 reviews, 25 new, 10 earlier mistakes. Unused slots go to reviews, then new, then mistakes. Weight 0 switches a part off.
3. If more is due than fits, the weight of new positions is halved, not removed.
4. New positions are limited per day (default 12).
5. When the time is up, remaining planned positions are dropped and stay due. Repeats of missed positions are still shown.

"Earlier mistakes" are open mistakes that are not due and were not seen that day. If the weight of reviews is 0, due mistakes are included. If nothing is available, the app says so instead of filling the time.

The planned 25% for opening simulation will be added with that mode in Milestone 4.

## Mistakes

A position with a problem is **open** until it is recalled unaided on two separate training days. **Recurring** means open with problems on at least two days since it was last resolved; **recent** means the last problem was within 7 days.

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
