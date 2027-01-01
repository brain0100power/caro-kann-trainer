import licenseUrl from 'stockfish/Copying.txt?url';
import { useId } from 'react';
import type { RepertoireGraph } from '../../repertoire/types';
import { BackupSettings, type BackupActions } from './BackupSettings';
import { OpponentSettings } from '../opponent/OpponentSettings';
import type { Lichess } from '../opponent/useLichess';
import { DEFAULT_SETTINGS, LIMITS, normalizeSettings, type Settings } from '../../settings/settings';

interface Props {
  settings: Settings;
  graph: RepertoireGraph;
  lichess: Lichess;
  now: number;
  clock: () => number;
  backup: BackupActions;
  onChange: (settings: Settings) => void;
}

export function SettingsView({ settings: s, graph, lichess, now, clock, backup, onChange }: Props) {
  const set = (patch: Partial<Settings>) => onChange(normalizeSettings({ ...s, ...patch }));

  // At least one part has to stay switched on.
  const weightLimits = (part: keyof Settings['shares']): readonly [number, number] => {
    return [Object.entries(s.shares).every(([p, n]) => p === part || n === 0) ? 1 : LIMITS.shares[0], LIMITS.shares[1]];
  };

  return (
    <main className="page">
      <h2>Settings</h2>
      <p className="hint">Changes are saved immediately.</p>

      <fieldset>
        <legend>Daily training</legend>
        <NumberField label="Minutes" value={s.sessionMinutes} limits={LIMITS.sessionMinutes} onCommit={(sessionMinutes) => set({ sessionMinutes })} />
        <NumberField label="Exercises, at least" value={s.dailyMinimum} limits={LIMITS.dailyMinimum} onCommit={(dailyMinimum) => set({ dailyMinimum })} />
        <p className="hint">If less is due, the training is filled up with early reviews and extra new positions. 0 leaves it at what is due.</p>
        <p className="hint">Weights for the parts of the training. Only their ratio matters, and 0 switches a part off. If one part has too few positions, the others fill the time.</p>
        <NumberField label="Weight of due reviews" value={s.shares.reviews} limits={weightLimits('reviews')} onCommit={(reviews) => set({ shares: { ...s.shares, reviews } })} />
        <NumberField label="Weight of new positions" value={s.shares.fresh} limits={weightLimits('fresh')} onCommit={(fresh) => set({ shares: { ...s.shares, fresh } })} />
        <NumberField label="Weight of simulated games" value={s.shares.simulation} limits={weightLimits('simulation')} onCommit={(simulation) => set({ shares: { ...s.shares, simulation } })} />
        <NumberField label="Weight of earlier mistakes" value={s.shares.mistakes} limits={weightLimits('mistakes')} onCommit={(mistakes) => set({ shares: { ...s.shares, mistakes } })} />
      </fieldset>

      <fieldset>
        <legend>Learning</legend>
        <NumberField label="Review when estimated recall falls to, in percent" value={s.retention} limits={LIMITS.retention} onCommit={(retention) => set({ retention })} />
        <p className="hint">Higher values mean more frequent reviews.</p>
        <NumberField label="New positions, at most" value={s.newPositions} limits={LIMITS.newPositions} onCommit={(newPositions) => set({ newPositions })} />
        <p className="hint">Per day in daily training, per session in drills. Extra exercises can go beyond this.</p>
        <NumberField label="Exercises per drill, mistake or simulation session" value={s.exercises} limits={LIMITS.exercises} onCommit={(exercises) => set({ exercises })} />
        <label className="check">
          <input type="checkbox" checked={s.repeatMissed} onChange={(e) => set({ repeatMissed: e.target.checked })} />
          Repeat missed positions at the end of the session
        </label>
      </fieldset>

      <OpponentSettings settings={s} graph={graph} lichess={lichess} now={now} onChange={set} />

      <fieldset>
        <legend>Answers</legend>
        <Select label="After a wrong move" value={s.retries} onChange={(retries) => set({ retries })} options={[['none', 'Show the answer'], ['once', 'Allow one more try'], ['unlimited', 'Try until correct']]} />
        <Select label="Hints" value={String(s.maxHint)} onChange={(v) => set({ maxHint: Number(v) as Settings['maxHint'] })} options={[['0', 'Off'], ['1', 'Themes only'], ['2', 'Themes, then the piece'], ['3', 'Themes, piece, then its square']]} />
      </fieldset>

      <fieldset>
        <legend>Simulated games</legend>
        <label className="check">
          <input type="checkbox" checked={s.autoContinue} onChange={(e) => set({ autoContinue: e.target.checked })} />
          Continue by itself after a correct move
        </label>
      </fieldset>

      <fieldset>
        <legend>Variations to train</legend>
        {graph.variations.map((v) => {
          const checked = s.variations.includes(v.id);
          return (
            <label className="check" key={v.id}>
              <input
                type="checkbox"
                checked={checked}
                disabled={checked && s.variations.length === 1}
                onChange={() => set({ variations: checked ? s.variations.filter((id) => id !== v.id) : [...s.variations, v.id] })}
              />
              {v.name}
            </label>
          );
        })}
      </fieldset>

      <fieldset>
        <legend>Display</legend>
        <Select label="Side at the bottom" value={s.orientation} onChange={(orientation) => set({ orientation })} options={[['black', 'Black'], ['white', 'White']]} />
        <Select label="Theme" value={s.theme} onChange={(theme) => set({ theme })} options={[['system', 'Same as system'], ['light', 'Light'], ['dark', 'Dark']]} />
        <label className="check">
          <input type="checkbox" checked={s.showBalance} onChange={(e) => set({ showBalance: e.target.checked })} />
          Show who is better, according to Stockfish
        </label>
      </fieldset>

      <fieldset>
        <legend>Sound and rewards</legend>
        <Select label="Sound" value={s.sound} onChange={(sound) => set({ sound })} options={[['off', 'Off'], ['quiet', 'Quiet'], ['normal', 'Normal']]} />
        <label className="check">
          <input type="checkbox" checked={s.celebrate} onChange={(e) => set({ celebrate: e.target.checked })} />
          Celebrate correct moves and show progress
        </label>
      </fieldset>

      <BackupSettings settings={s} now={clock} actions={backup} />

      <button onClick={() => onChange({ ...DEFAULT_SETTINGS, names: s.names })}>Reset to defaults</button>
      <p className="hint">Evaluations by <a href="https://stockfishchess.org" target="_blank" rel="noreferrer">Stockfish</a> 19 (<a href={licenseUrl} target="_blank" rel="noreferrer">GPL 3 license</a>, <a href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noreferrer">source code</a>).</p>
    </main>
  );
}

function NumberField({ label, value, limits: [min, max], onCommit }: { label: string; value: number; limits: readonly [number, number]; onCommit: (v: number) => void }) {
  return (
    <label className="field">
      {label} ({min} to {max})
      {/* Committed on blur or Enter so that typing "12" does not pass through "1". */}
      <input
        key={value}
        type="number"
        min={min}
        max={max}
        defaultValue={value}
        onBlur={(e) => {
          const n = e.target.valueAsNumber;
          if (Number.isFinite(n) && n !== value) onCommit(Math.min(max, Math.max(min, n)));
          // Restores the shown value when the committed one ends up unchanged.
          e.target.value = String(Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : value);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}

function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </div>
  );
}
