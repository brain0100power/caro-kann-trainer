import { useState } from 'react';
import type { Source } from '../../opponent/statistics';
import { formatLine } from '../../chess/position';
import { formatDay, percent, plural, ratio } from '../../components/format';
import { MASTERED_STABILITY, RESOLVED_AFTER } from '../../learning/memory';
import type { SessionRequest } from '../../learning/plan';
import { computeStatistics, weakestVariation, type DayResult, type StatisticsInput } from '../../learning/stats';

interface Props {
  input: Omit<StatisticsInput, 'period'>;
  /** Games behind the chances of meeting a position. Null: author's estimates. */
  source: Source | null;
  onTrain: (request: SessionRequest) => void;
  onStudy: (positionId: string) => void;
}

const PERIOD = 30;

export function ProgressView({ input, source, onTrain, onStudy }: Props) {
  const { graph, selected } = input;
  const s = computeStatistics({ ...input, period: PERIOD });
  const all = s.overall;
  const weakest = weakestVariation(s);

  if (all.introduced === 0) {
    return (
      <main className="page wide">
        <h2>Progress</h2>
        <p data-testid="empty">Nothing to show yet. Results appear here after your first exercises.</p>
        <a href="#train">Go to training</a>
      </main>
    );
  }

  return (
    <main className="page wide">
      <h2>Progress</h2>

      <section aria-labelledby="measured">
        <h3 id="measured">Measured, last {PERIOD} days</h3>
        <dl className="tiles">
          <Tile label="Recalled unaided" value={ratio(all.recall)} note="Positions practised on an earlier day, answered at once and without help." />
          <Tile label="First move correct" value={ratio(all.firstMove)} note="Including new positions and answers after a hint. Only the first look of a day counts." />
        </dl>
      </section>

      <section aria-labelledby="repertoire">
        <h3 id="repertoire">Repertoire</h3>
        <dl className="tiles">
          <Tile label="Practised" value={`${all.introduced} of ${all.positions}`} note="Positions you have answered at least once." />
          <Tile label="Due" value={String(all.due)} note="Positions to review today, in the variations selected in the settings." />
          <Tile label="Mastered" value={String(all.mastered)} note={`Recalled unaided on the last ${RESOLVED_AFTER} separate days, estimated to stay above 90% for at least ${MASTERED_STABILITY} days after a review, and not due.`} />
        </dl>
      </section>

      <section aria-labelledby="estimated">
        <h3 id="estimated">Estimated</h3>
        <dl className="tiles">
          <Tile label="Recall tomorrow" value={percent(all.retention!)} note="Average chance of recalling a practised position tomorrow, calculated by the FSRS memory model." />
          <Tile label="Decisions covered per game" value={percent(s.weightedCoverage)} note={source ? `Weighted by how often White plays the moves in ${source.games}. ${source.used < source.total ? `${source.total - source.used} of ${source.total} positions have too few games and use the app's estimates.` : ''}` : "Weighted by the app's estimates of how common moves are, not by game statistics."} />
        </dl>
      </section>

      <History days={s.days} />

      <section aria-labelledby="variations">
        <h3 id="variations">Variations</h3>
        <div className="scroll" tabIndex={0} role="region" aria-labelledby="variations">
          <table>
            <thead>
              <tr><th scope="col">Variation</th><th scope="col">Practised</th><th scope="col">Due</th><th scope="col">Recalled unaided</th><th scope="col"><span className="visually-hidden">Action</span></th></tr>
            </thead>
            <tbody>
              {graph.variations.map((v) => {
                const p = s.byVariation.get(v.id)!;
                return (
                  <tr key={v.id}>
                    <th scope="row">{v.name}{!selected.includes(v.id) && <> <span className="tag">Not selected</span></>}{weakest === v.id && <> <span className="tag">Weakest</span></>}</th>
                    <td>
                      {p.introduced} of {p.positions}
                      <span className="meter" aria-hidden="true"><span style={{ width: percent(p.introduced / p.positions) }} /></span>
                    </td>
                    <td>{p.due}</td>
                    <td>{ratio(p.recall)}</td>
                    <td><button aria-label={`Train ${v.name}`} onClick={() => onTrain({ mode: 'drill', variation: v.id })}>Train</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="recurring">
        <h3 id="recurring">Recurring mistakes</h3>
        {s.recurring.length === 0 ? (
          <p>None in the selected variations. Positions with problems on at least two days appear here until you recall them reliably.</p>
        ) : (
          <>
            <ul className="study">
              {s.recurring.slice(0, 10).map((r) => (
                <li key={r.positionId}>
                  <button onClick={() => onStudy(r.positionId)}>{formatLine(graph.decisionsById.get(r.positionId)!.line)}</button>
                  <span className="hint">Problems on {plural(r.problems, 'day')}{r.wrongMove && `, most often ${r.wrongMove.san} (${r.wrongMove.count})`}</span>
                </li>
              ))}
            </ul>
            {s.recurring.length > 10 && <p className="hint">{s.recurring.length - 10} more are not listed.</p>}
          </>
        )}
      </section>
    </main>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="value">{value}</dd>
      <dd className="hint">{note}</dd>
    </div>
  );
}

const describe = (d: DayResult) => (d.looks === 0 ? 'no training' : `${plural(d.looks, 'position')}, ${d.unaided} answered unaided`);

function History({ days }: { days: DayResult[] }) {
  const [hovered, setHovered] = useState<DayResult | null>(null);
  const most = Math.max(...days.map((d) => d.looks));
  const trained = days.filter((d) => d.looks > 0);
  return (
    <section aria-labelledby="history">
      <h3 id="history">Positions per day</h3>
      {most === 0 ? (
        <p>No training in the last {days.length} days.</p>
      ) : (
        <>
          <p className="hint" aria-hidden="true">{hovered ? `${formatDay(hovered.day)}: ${describe(hovered)}` : `Busiest day: ${plural(most, 'position')}. Each position counts once a day.`}</p>
          <div className="columns" aria-hidden="true" onPointerLeave={() => setHovered(null)}>
            {days.map((d) => (
              <span key={d.day} onPointerEnter={() => setHovered(d)}>
                <i style={{ height: `${(d.looks / most) * 100}%` }} />
              </span>
            ))}
          </div>
          <p className="axis hint" aria-hidden="true"><span>{formatDay(days[0]!.day)}</span><span>{formatDay(days.at(-1)!.day)}</span></p>
          <details>
            <summary>Show as a table</summary>
            <table>
              <thead><tr><th scope="col">Day</th><th scope="col">Positions</th><th scope="col">Unaided</th></tr></thead>
              <tbody>
                {[...trained].reverse().map((d) => <tr key={d.day}><th scope="row">{formatDay(d.day)}</th><td>{d.looks}</td><td>{d.unaided}</td></tr>)}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
