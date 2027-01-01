import { useState } from 'react';
import { plural } from '../../components/format';
import { middlegames, type MiddlegameStart } from '../../middlegame/positions';
import { solvedPuzzles, type PuzzleAttempt } from '../../punish/session';
import type { RepertoireGraph, VariationId } from '../../repertoire/types';
import { LIMITS, type Settings } from '../../settings/settings';

interface Props {
  graph: RepertoireGraph;
  settings: Settings;
  rating: number;
  puzzleAttempts: readonly PuzzleAttempt[];
  /** Why no exercises were started. */
  puzzlesProblem: 'failed' | 'none' | null;
  onPunish: (variation: VariationId | 'all') => void;
  onMiddlegame: (start: MiddlegameStart | 'random') => void;
  onSettings: (settings: Settings) => void;
}

const LEVELS = [600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500, LIMITS.engineElo[1]];

/** Start page: Punish and middlegames. */
export function OtherModes({ graph, settings, rating, puzzleAttempts, puzzlesProblem, onPunish, onMiddlegame, onSettings }: Props) {
  const [variation, setVariation] = useState<VariationId | 'all'>('all');
  const [from, setFrom] = useState('random');
  const solved = [...solvedPuzzles(puzzleAttempts)].filter((id) => !id.startsWith('own:')).length;
  return (
    <>
      <section className="card" aria-labelledby="punish-title">
        <h3 id="punish-title">Punish</h3>
        <p>White leaves theory or blunders. Find the way to take advantage.</p>
        <div className="field">
          <label htmlFor="punish-variation">Variation to punish in</label>
          <select id="punish-variation" value={variation} onChange={(e) => setVariation(e.target.value as VariationId | 'all')}>
            <option value="all">{settings.variations.length === graph.variations.length ? 'All' : 'All selected in the settings'}</option>
            {graph.variations.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <button onClick={() => onPunish(variation)}>Start Punish</button>
        {puzzlesProblem && <p className="note" role="alert">{puzzlesProblem === 'failed' ? 'The exercises could not be loaded. Check your connection and try again.' : 'You have solved everything here for now. Choose another variation.'}</p>}
        <p className="hint" data-testid="punish-level">
          Mistakes that suit opponents rated about {rating}. <a href="#settings">Adjust the level</a>{solved > 0 && `. Solved so far: ${solved}.`}
        </p>
      </section>

      <section className="card" aria-labelledby="middlegame-title">
        <h3 id="middlegame-title">Middlegame</h3>
        <p>Play on against the computer from {plural(middlegames.length, 'typical position')}, with a plan to follow.</p>
        <div className="field">
          <label htmlFor="middlegame-start">Position</label>
          <select id="middlegame-start" value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="random">{settings.variations.length === graph.variations.length ? 'Random' : 'Random, from the variations selected in the settings'}</option>
            {graph.variations.map((v) => (
              <optgroup key={v.id} label={v.name}>
                {middlegames.filter((m) => m.variation === v.id).map((m) => <option key={m.from} value={m.from}>{m.title}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="middlegame-elo">Strength of the computer</label>
          <select id="middlegame-elo" value={settings.engineElo ?? ''} onChange={(e) => onSettings({ ...settings, engineElo: e.target.value === '' ? null : Number(e.target.value) })}>
            <option value="">Like my opponents (about {rating})</option>
            {LEVELS.map((n) => <option key={n} value={n}>About {n}</option>)}
          </select>
        </div>
        <button onClick={() => onMiddlegame(middlegames.find((m) => m.from === from) ?? 'random')}>Start middlegame</button>
      </section>
    </>
  );
}
