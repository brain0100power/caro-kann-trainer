import { useEffect, useState } from 'react';
import { playMove, sideToMove, type PlayedMove } from '../../chess/position';
import { Board } from '../../components/Board';
import { judgeMove, type MoveVerdict } from '../../repertoire/graph';
import type { GraphNode, RepertoireGraph } from '../../repertoire/types';
import { currentNode, follow, goTo, walkLine } from './navigation';

interface Feedback {
  key: string;
  san: string;
  verdict: MoveVerdict;
}

export function LearnView({ graph }: { graph: RepertoireGraph }) {
  const [walk, setWalk] = useState(() => walkLine(graph, []));
  const [orientation, setOrientation] = useState<'white' | 'black'>('black');
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const node = currentNode(graph, walk);
  const variation = graph.variations.find((v) => v.id === node.variation)!;
  const blackToMove = sideToMove(node.fen) === 'b';
  const previous = walk.cursor > 0 ? graph.nodes.get(walk.keys[walk.cursor - 1]!)! : null;
  const lastMove = previous ? playMove(previous.fen, walk.sans[walk.cursor - 1]!) : null;

  const onMove = (move: PlayedMove): boolean => {
    const edge = node.edges.find((e) => e.uci === move.uci);
    if (edge) {
      setFeedback(null);
      setWalk(follow(walk, edge));
      return true;
    }
    setFeedback({ key: node.key, san: move.san, verdict: judgeMove(node, move.san) });
    return false;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowLeft') setWalk((w) => goTo(w, w.cursor - 1));
      else if (e.key === 'ArrowRight') setWalk((w) => goTo(w, w.cursor + 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <main className="learn">
      <section className="board-column" aria-label="Chessboard">
        <div className="board">
          <Board fen={node.fen} orientation={orientation} lastMove={lastMove ?? undefined} onMove={onMove} />
        </div>
        <div className="controls">
          <button onClick={() => setWalk(goTo(walk, 0))} disabled={walk.cursor === 0}>Start</button>
          <button onClick={() => setWalk(goTo(walk, walk.cursor - 1))} disabled={walk.cursor === 0}>Back</button>
          <button onClick={() => setWalk(goTo(walk, walk.cursor + 1))} disabled={walk.cursor === walk.sans.length}>Forward</button>
          <button onClick={() => setOrientation(orientation === 'black' ? 'white' : 'black')}>Flip board</button>
        </div>
      </section>

      <section className="panel">
        <label className="field">
          Variation
          <select value={variation.id} onChange={(e) => setWalk(walkLine(graph, graph.variations.find((v) => v.id === e.target.value)!.start.split(' ')))}>
            {graph.variations.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        </label>

        <p className="status">
          <span data-testid="opening">{walk.cursor < 2 ? 'Starting moves' : `${variation.name} (${variation.eco})`}</span>
          <span data-testid="turn">{blackToMove ? 'Black to move' : 'White to move'}</span>
        </p>

        <ol className="moves" aria-label="Move history">
          {walk.sans.map((san, i) => (
            <li key={i}>
              {i % 2 === 0 && <span className="number">{i / 2 + 1}.</span>}
              <button aria-current={i + 1 === walk.cursor ? 'step' : undefined} onClick={() => setWalk(goTo(walk, i + 1))}>{san}</button>
            </li>
          ))}
        </ol>

        <div role="status">
          {feedback?.key === node.key && <MoveFeedback feedback={feedback} blackToMove={blackToMove} />}
        </div>

        <Moves node={node} onFollow={(e) => { setFeedback(null); setWalk(follow(walk, e)); }} />
        {node.decision && <Explanation node={node} />}

        <details>
          <summary>Plans in the {variation.name}</summary>
          <p>{variation.summary}</p>
          <p><strong>Structure:</strong> {variation.structure}</p>
          <h3>Black</h3>
          <ul>{variation.blackPlans.map((p) => <li key={p}>{p}</li>)}</ul>
          <h3>White</h3>
          <ul>{variation.whitePlans.map((p) => <li key={p}>{p}</li>)}</ul>
        </details>
      </section>
    </main>
  );
}

function MoveFeedback({ feedback: { san, verdict }, blackToMove }: { feedback: Feedback; blackToMove: boolean }) {
  if (verdict.kind === 'accepted') return <p className="note good"><strong>{san}</strong> is an accepted alternative. {verdict.note}</p>;
  if (verdict.kind === 'mistake') return <p className="note bad"><strong>{san}</strong> is a typical mistake. {verdict.note}</p>;
  const note = verdict.kind === 'outside' ? verdict.note : undefined;
  return (
    <p className="note">
      <strong>{san}</strong> is legal but {blackToMove ? 'outside this repertoire' : 'not covered yet'}. {note ?? 'That does not make it a bad move.'}
    </p>
  );
}

function Moves({ node, onFollow }: { node: GraphNode; onFollow: (edge: GraphNode['edges'][number]) => void }) {
  if (node.edges.length === 0) return <p className="note">End of the prepared line.</p>;
  return (
    <div className="next">
      <h2>{node.decision ? 'Repertoire move' : 'White can play'}</h2>
      <div className="next-moves">
        {node.edges.map((e) => <button key={e.uci} onClick={() => onFollow(e)}>{e.san}</button>)}
      </div>
    </div>
  );
}

function Explanation({ node }: { node: GraphNode }) {
  const d = node.decision!;
  return (
    <div className="explanation">
      <p data-testid="why">{d.why}</p>
      {d.tactics?.map((t) => <p key={t}><strong>Tactics:</strong> {t}</p>)}
      <MoveNotes title="Accepted alternatives" notes={d.also} />
      <MoveNotes title="Playable, but not in this repertoire" notes={d.outside} />
      <MoveNotes title="Typical mistakes" notes={d.mistakes} />
      {d.themes && <ul className="themes" aria-label="Themes">{d.themes.map((t) => <li key={t}>{t}</li>)}</ul>}
    </div>
  );
}

function MoveNotes({ title, notes }: { title: string; notes?: { move: string; note: string }[] }) {
  if (!notes?.length) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul>{notes.map((n) => <li key={n.move}><strong>{n.move}</strong>: {n.note}</li>)}</ul>
    </>
  );
}
