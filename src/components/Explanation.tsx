import type { MoveNote, PositionSpec } from '../repertoire/types';

/** In training, notes on moves that are not on the board stay folded away (`compact`). */
export function Explanation({ position: d, compact = false }: { position: PositionSpec; compact?: boolean }) {
  const others = (
    <>
      <MoveNotes title="Accepted alternatives" notes={d.also} />
      <MoveNotes title="Playable, but not in this repertoire" notes={d.outside} />
      <MoveNotes title="Typical mistakes" notes={d.mistakes} />
    </>
  );
  const hasOthers = [d.also, d.outside, d.mistakes].some((n) => n?.length);
  return (
    <div className="explanation">
      <p data-testid="why">{d.why}</p>
      {d.tactics?.map((t) => <p key={t}><strong>Tactics:</strong> {t}</p>)}
      {compact && hasOthers ? <details><summary>Other moves for Black instead of {d.play}</summary>{others}</details> : others}
      {d.themes && <ul className="themes" aria-label="Themes">{d.themes.map((t) => <li key={t}>{t}</li>)}</ul>}
    </div>
  );
}

function MoveNotes({ title, notes }: { title: string; notes?: MoveNote[] }) {
  if (!notes?.length) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul>{notes.map((n) => <li key={n.move}><strong>{n.move}</strong>: {n.note}</li>)}</ul>
    </>
  );
}
