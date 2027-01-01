import { useEffect, useMemo, useState } from 'react';
import { formatLine } from '../chess/position';
import type { Memory } from '../learning/memory';
import type { RepertoireGraph } from '../repertoire/types';
import { strengthOf } from '../training/rewards';
import { plural } from './format';

/** The golden sweep runs once each time the app is opened. */
let swept = false;

/** One tile per position. It lights up as the memory gets stronger, and a day off never dims it. */
export function RepertoireMap({ graph, memories, moved }: { graph: RepertoireGraph; memories: ReadonlyMap<string, Memory>; moved?: ReadonlySet<string> }) {
  const [sweep] = useState(!swept && !moved);
  useEffect(() => {
    swept = true;
  }, []);
  const groups = useMemo(
    () => graph.variations.map((v) => ({ id: v.id, name: v.name, nodes: [...graph.decisionsById].filter(([, n]) => n.variation === v.id) })).filter((g) => g.nodes.length > 0),
    [graph],
  );
  const strengths = [...graph.decisionsById.keys()].map((id) => strengthOf(memories.get(id)));
  const count = (...list: string[]) => strengths.filter((s) => list.includes(s)).length;
  return (
    <section className="map" aria-labelledby="map-title" data-testid="map">
      <h3 id="map-title">Your repertoire</h3>
      <p data-testid="map-summary"><strong>{count('seen', 'holding', 'mastered')}</strong> of {strengths.length} seen · <strong>{count('holding')}</strong> holding · <strong>{count('mastered')}</strong> mastered</p>
      {moved && moved.size > 0 && <p className="moved" data-testid="moved">{plural(moved.size, 'position')} moved up</p>}
      <div className={sweep ? 'groups sweep' : 'groups'} aria-hidden="true">
        {groups.map((g) => (
          <div key={g.id}>
            <span>{g.name}</span>
            <div className="tiles-row">
              {g.nodes.map(([id, n]) => <i key={id} title={formatLine(n.line)} className={`${strengthOf(memories.get(id))}${moved?.has(id) ? ' up' : ''}`} />)}
            </div>
          </div>
        ))}
      </div>
      <p className="legend hint" aria-hidden="true"><i className="new" /> Not seen <i className="seen" /> Seen <i className="holding" /> Holding <i className="mastered" /> Mastered</p>
    </section>
  );
}
