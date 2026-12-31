import { useState, type ReactNode } from 'react';
import type { Source } from '../../opponent/statistics';
import { formatDay, plural } from '../../components/format';
import { LevelBar } from '../../components/Celebration';
import { dayStreak, bestCombo, pointsToday, type Score } from '../../training/rewards';
import { dueOverview, openMistakes, planSession, type MistakeFilter, type PlanInput, type SessionRequest } from '../../learning/plan';
import { seeded } from '../../training/random';
import type { VariationId } from '../../repertoire/types';

const FILTERS: readonly (readonly [MistakeFilter, string])[] = [
  ['recurring', 'Recurring'],
  ['recent', 'Last 7 days'],
  ['all', 'All open'],
];

export function StartScreen({ input, seed, source, onStart, score, puzzleAttempts, children }: { score: Score; children?: ReactNode; puzzleAttempts: readonly { at: number }[]; input: PlanInput; seed: number; source: Source | null; onStart: (request: SessionRequest) => void }) {
  const { graph, memories, settings } = input;
  // The session starts with the same seed, so this is exactly what will be played.
  const plan = (request: SessionRequest) => planSession(input, request, seeded(seed));
  const daily = plan({ mode: 'daily' });
  const { reviews, fresh, mistakes } = daily.parts;
  const contents = ([[daily.games, 'simulated game'], [reviews, 'due review'], [fresh, 'new position'], [mistakes, 'earlier mistake'], [daily.extra, 'extra exercise']] as const)
    .filter(([n]) => n > 0)
    .map(([n, name]) => plural(n, name))
    .join(', ');
  const onlyExtra = daily.extra > 0 && daily.extra === daily.items.length;
  const { due, nextDay } = dueOverview(input);
  const practised = [...memories.keys()].filter((id) => graph.decisionsById.has(id)).length;

  const counts = new Map(FILTERS.map(([id]) => [id, openMistakes(input, id).length]));
  const [chosen, setChosen] = useState<MistakeFilter | null>(null);
  // A chosen list that has become empty gives way to one with positions.
  const filter = chosen && counts.get(chosen)! > 0 ? chosen : counts.get('recurring')! > 0 ? 'recurring' : 'all';
  const confirming = openMistakes(input, 'all', true).length - counts.get('all')!;
  const days = dayStreak([...input.attempts, ...puzzleAttempts], input.now);
  const best = bestCombo(input.attempts);
  const today = pointsToday(score, input.now).points;
  const [variation, setVariation] = useState<VariationId | 'all'>('all');
  const [opening, setOpening] = useState<VariationId | 'all'>('all');
  const drill = plan({ mode: 'drill', variation });
  const playable = plan({ mode: 'simulation', variation: opening }).items.length > 0;

  return (
    <main className="page">
      <h2>Train</h2>
      <p>You get a position from the repertoire and play Black's move from memory.</p>
      {settings.celebrate && days > 0 && (
        <ul className="rewards" data-testid="streaks">
          <li><strong>{days}</strong> {days === 1 ? 'training day' : 'training days in a row'}</li>
          <li><strong>{best}</strong> best run of correct moves</li>
          <li><strong>{today}</strong> {today === 1 ? 'point' : 'points'} today</li>
        </ul>
      )}
      {settings.celebrate && score.total > 0 && <LevelBar total={score.total} />}

      <section className="card" aria-labelledby="daily-title">
        <h3 id="daily-title">Daily training</h3>
        {daily.items.length > 0 ? (
          <>
            {onlyExtra && <p data-testid="all-done"><strong>Everything planned for today is done.</strong> You can still train more.</p>}
            <p data-testid="plan">{contents}. About {plural(Math.max(1, Math.round(daily.estimateMs / 60_000)), 'minute')}.</p>
            <button className="primary" onClick={() => onStart({ mode: 'daily' })}>{onlyExtra ? 'Train more' : 'Start training'}</button>
          </>
        ) : (
          <p data-testid="plan">
            {due > 0
              ? `${plural(due, 'position is', 'positions are')} due, but the weights in the settings leave out reviews.`
              : `Nothing is due today.${nextDay === null ? '' : ` The next review is due on ${formatDay(nextDay)}.`} For more practice, use a drill.`}
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="simulation-title">
        <h3 id="simulation-title">Simulation</h3>
        <p>Play opening games. White varies the moves from game to game.</p>
        <div className="field">
          <label htmlFor="simulation-variation">Opening</label>
          <select id="simulation-variation" value={opening} onChange={(e) => setOpening(e.target.value as VariationId | 'all')}>
            <option value="all">{settings.variations.length === graph.variations.length ? 'Any' : 'Any selected in the settings'}</option>
            {graph.variations.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        {!playable && <p data-testid="no-games">In these games, White never plays the moves that lead there. Choose another opening, or change how White plays.</p>}
        <button disabled={!playable} onClick={() => onStart({ mode: 'simulation', variation: opening })}>Start simulation</button>
        <p className="hint" data-testid="source">
          {settings.style === 'even'
            ? 'White plays all covered moves equally often.'
            : !source
              ? 'White\'s moves follow the app\'s estimates, not real games.'
              : source.used === source.total
                ? `White's moves follow ${source.games}.`
                : `White's moves follow ${source.games} in ${source.used} of ${source.total} positions, and the app's estimates in the others.`}{' '}
          <a href="#settings">Change</a>
        </p>
      </section>

      {children}

      <section className="card" aria-labelledby="mistakes-title">
        <h3 id="mistakes-title">Mistakes</h3>
        {counts.get('all') === 0 ? (
          <p data-testid="mistakes">{confirming > 0 ? 'All mistakes solved!' : 'No open mistakes in the selected variations. Positions appear here after a wrong move, a hint or a shown answer.'}</p>
        ) : (
          <>
            <p data-testid="mistakes">A position leaves this list as soon as you solve it here without help.</p>
            <div className="field">
              <label htmlFor="mistake-filter">Mistakes to practise</label>
              <select id="mistake-filter" value={filter} onChange={(e) => setChosen(e.target.value as MistakeFilter)}>
                {FILTERS.map(([id, label]) => <option key={id} value={id}>{label} ({counts.get(id)})</option>)}
              </select>
            </div>
            <button disabled={counts.get(filter) === 0} onClick={() => onStart({ mode: 'mistakes', filter })}>Practise mistakes</button>
          </>
        )}
        {confirming > 0 && <p className="hint" data-testid="confirming">{plural(confirming, 'solved position')} will come back in the daily training on another day, to make sure {confirming === 1 ? 'it' : 'they'} stuck.</p>}
      </section>

      <section className="card" aria-labelledby="drill-title">
        <h3 id="drill-title">Drill</h3>
        <div className="field">
          <label htmlFor="drill-variation">Variation</label>
          <select id="drill-variation" value={variation} onChange={(e) => setVariation(e.target.value as VariationId | 'all')}>
            <option value="all">{settings.variations.length === graph.variations.length ? 'All' : 'All selected in the settings'}</option>
            {graph.variations.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        {drill.items.length === 0 && <p data-testid="drill-empty">You have not practised this selection yet, and new positions are set to 0 in the settings.</p>}
        <button disabled={drill.items.length === 0} onClick={() => onStart({ mode: 'drill', variation })}>Start drill</button>
      </section>

      <p className="hint" data-testid="practised">{practised === 0 ? 'You have not practised any positions yet.' : `Practised so far: ${practised} of ${graph.decisionsById.size} positions.`}</p>
    </main>
  );
}
