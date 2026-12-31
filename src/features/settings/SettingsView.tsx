import { useId } from 'react';
import type { VariationSpec } from '../../repertoire/types';
import { DEFAULT_SETTINGS, LIMITS, normalizeSettings, type Settings } from '../../settings/settings';

interface Props {
  settings: Settings;
  variations: readonly VariationSpec[];
  onChange: (settings: Settings) => void;
}

export function SettingsView({ settings: s, variations, onChange }: Props) {
  const set = (patch: Partial<Settings>) => onChange(normalizeSettings({ ...s, ...patch }));

  return (
    <main className="page">
      <h2>Settings</h2>
      <p className="hint">Changes are saved immediately.</p>

      <fieldset>
        <legend>Session</legend>
        <NumberField label="Exercises per session" value={s.exercises} limits={LIMITS.exercises} onCommit={(exercises) => set({ exercises })} />
        <NumberField label="New positions per session, at most" value={s.newPositions} limits={[LIMITS.newPositions[0], Math.min(LIMITS.newPositions[1], s.exercises)]} onCommit={(newPositions) => set({ newPositions })} />
        <label className="check">
          <input type="checkbox" checked={s.repeatMissed} onChange={(e) => set({ repeatMissed: e.target.checked })} />
          Repeat missed positions at the end of the session
        </label>
      </fieldset>

      <fieldset>
        <legend>Answers</legend>
        <Select label="After a wrong move" value={s.retries} onChange={(retries) => set({ retries })} options={[['none', 'Show the answer'], ['once', 'Allow one more try'], ['unlimited', 'Try until correct']]} />
        <Select label="Hints" value={String(s.maxHint)} onChange={(v) => set({ maxHint: Number(v) as Settings['maxHint'] })} options={[['0', 'Off'], ['1', 'Themes only'], ['2', 'Themes, then the piece'], ['3', 'Themes, piece, then its square']]} />
      </fieldset>

      <fieldset>
        <legend>Variations to train</legend>
        {variations.map((v) => {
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
      </fieldset>

      <button onClick={() => onChange(DEFAULT_SETTINGS)}>Reset to defaults</button>
      <p className="hint">Settings and progress are stored only in this browser. They are not copied to your other devices.</p>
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
