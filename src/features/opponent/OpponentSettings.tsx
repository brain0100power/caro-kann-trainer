import { useId } from 'react';
import { formatDay, plural } from '../../components/format';
import { trainingDay } from '../../learning/memory';
import { MIN_GAMES, type Style } from '../../opponent/frequencies';
import { MAX_AGE } from '../../opponent/lichess';
import { RATING_GROUPS, SPEEDS, ratingLimit, whiteNodes, type Filters, type RatingGroup } from '../../opponent/statistics';
import type { RepertoireGraph } from '../../repertoire/types';
import type { Settings } from '../../settings/settings';
import type { Lichess } from './useLichess';

interface Props {
  settings: Settings;
  graph: RepertoireGraph;
  lichess: Lichess;
  now: number;
  onChange: (patch: Partial<Settings>) => void;
}

const STYLES: readonly (readonly [Style, string])[] = [
  ['main', 'Mostly common moves'],
  ['realistic', 'As often as in the games'],
  ['varied', 'More rare moves'],
  ['even', 'All moves equally often'],
];

export function OpponentSettings({ settings, graph, lichess, now, onChange }: Props) {
  const id = useId();
  const f = settings.filters;
  const set = (patch: Partial<Filters>) => onChange({ filters: { ...f, ...patch } });
  const { statistics, progress, signedIn, canDownload } = lichess;

  const nodes = whiteNodes(graph);
  const data = nodes.flatMap((n) => statistics?.positions[n.key] ?? []);
  const few = data.filter((p) => p.total < MIN_GAMES).length;
  const oldest = Math.min(...data.map((p) => p.fetchedAt));
  const complete = data.length === nodes.length && statistics?.refreshBefore === undefined;
  const outdated = oldest < now - MAX_AGE;
  const masters = f.database === 'masters';

  return (
    <fieldset>
      <legend>Opponent</legend>
      <div className="field">
        <label htmlFor={`${id}-style`}>White plays</label>
        <select id={`${id}-style`} value={settings.style} onChange={(e) => onChange({ style: e.target.value as Style })}>
          {STYLES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
      </div>

      <div className="field">
        <label htmlFor={`${id}-database`}>Games to follow</label>
        <select id={`${id}-database`} value={f.database} disabled={!!progress} onChange={(e) => set({ database: e.target.value as Filters['database'] })}>
          <option value="lichess">Lichess players</option>
          <option value="masters">Master games</option>
        </select>
      </div>
      {!masters && (
        <>
          <div className="row">
            <div className="field">
              <label htmlFor={`${id}-from`}>Rating from</label>
              <select
                id={`${id}-from`}
                value={f.ratingFrom}
                disabled={!!progress}
                onChange={(e) => {
                  const ratingFrom = Number(e.target.value) as RatingGroup;
                  set({ ratingFrom, ratingTo: f.ratingTo < ratingFrom ? ratingFrom : f.ratingTo });
                }}
              >
                {RATING_GROUPS.map((r) => <option key={r} value={r}>{r === 0 ? 'Any' : r}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${id}-to`}>Rating up to</label>
              <select id={`${id}-to`} value={f.ratingTo} disabled={!!progress} onChange={(e) => set({ ratingTo: Number(e.target.value) as RatingGroup })}>
                {RATING_GROUPS.filter((r) => r >= f.ratingFrom).map((r) => <option key={r} value={r}>{ratingLimit(r) ?? 'No limit'}</option>)}
              </select>
            </div>
          </div>
          <p className="hint">These are Lichess ratings. They are not the same as chess.com ratings.</p>
          <div className="checks" role="group" aria-label="Time controls">
            {SPEEDS.map((speed) => {
              const checked = f.speeds.includes(speed);
              return (
                <label className="check" key={speed}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!!progress || (checked && f.speeds.length === 1)}
                    onChange={() => set({ speeds: checked ? f.speeds.filter((s) => s !== speed) : [...f.speeds, speed] })}
                  />
                  {speed[0]!.toUpperCase() + speed.slice(1)}
                </label>
              );
            })}
          </div>
        </>
      )}

      <p data-testid="statistics">
        {data.length === 0
          ? 'No statistics downloaded for this selection. White follows the app\'s estimates, not real games.'
          : `Statistics for ${data.length} of ${nodes.length} positions, downloaded on ${formatDay(trainingDay(oldest))}${outdated ? ', more than 30 days ago' : ''}.${few > 0 ? ` ${plural(few, 'position has', 'positions have')} fewer than ${MIN_GAMES} games and ${few === 1 ? 'uses' : 'use'} estimates.` : ''}${data.length < nodes.length ? ' The other positions use estimates.' : ''}`}
      </p>

      <div role="status">{lichess.message && <p className="note">{lichess.message}</p>}</div>
      {progress ? (
        <div className="field">
          <label htmlFor={`${id}-progress`}>Downloading {progress.done} of {progress.total}. You can go on training.</label>
          <progress id={`${id}-progress`} value={progress.done} max={progress.total} />
          <div className="controls start"><button onClick={lichess.cancel}>Stop download</button></div>
        </div>
      ) : (
        <>
          {!canDownload && <p className="hint">Lichess gives out statistics about its players only to signed-in users. The app asks for no permissions and never sees your password.</p>}
          <div className="controls start">
            {canDownload && <button onClick={lichess.download}>{complete ? 'Update statistics' : data.length > 0 ? 'Continue download' : 'Download statistics'}</button>}
            {signedIn ? <button onClick={lichess.signOut}>Sign out of Lichess</button> : !canDownload && <button onClick={lichess.signIn}>Sign in with Lichess</button>}
          </div>
        </>
      )}
    </fieldset>
  );
}
