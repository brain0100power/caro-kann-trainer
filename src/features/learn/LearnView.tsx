import { useMemo, useState } from 'react';
import { replayLine, sideToMove, type PlayedMove } from '../../chess/position';
import { GameBoard, MoveList } from '../../components/GameBoard';
import { MoveInput } from '../../components/MoveInput';
import { useArrowKeys, type Replay } from '../../components/replay';
import { pieceSound, type PieceSound } from '../../components/sound';
import { useBalance } from '../../components/useBalance';
import type { Balance } from '../../engine/balance';
import type { UciEngine } from '../../engine/uci';
import { Explanation } from '../../components/Explanation';
import { percent } from '../../components/format';
import { moveShares } from '../../opponent/frequencies';
import type { Source, Statistics } from '../../opponent/statistics';
import { judgeMove, type MoveVerdict } from '../../repertoire/graph';
import type { GraphNode, RepertoireGraph } from '../../repertoire/types';
import { currentNode, follow, goTo, walkLine } from './navigation';

interface Feedback {
  key: string;
  san: string;
  verdict: MoveVerdict;
}

interface Props {
  graph: RepertoireGraph;
  statistics: Statistics | null;
  /** Description of the games behind the statistics. */
  source: Source | null;
  /** Moves to open with, for example a position missed in training. */
  initialLine: readonly string[];
  initialOrientation: 'white' | 'black';
  playSound: (name: PieceSound) => void;
  /** Null: the balance is switched off. */
  balances: ReadonlyMap<string, Balance> | null;
  engine: () => UciEngine;
}

export function LearnView({ graph, statistics, source, initialLine, initialOrientation, playSound, balances, engine }: Props) {
  const [walk, setWalk] = useState(() => walkLine(graph, initialLine));
  const [orientation, setOrientation] = useState(initialOrientation);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const node = currentNode(graph, walk);
  const variation = graph.variations.find((v) => v.id === node.variation)!;
  const blackToMove = sideToMove(node.fen) === 'b';
  const positions = useMemo(() => replayLine(walk.sans), [walk.sans]);
  // In Learn mode every position is playable, so earlier ones are not treated differently.
  const replay: Replay = {
    positions,
    ply: walk.cursor,
    live: walk.cursor === walk.sans.length,
    goTo: (ply) => {
      const next = goTo(walk, ply);
      if (next.cursor === walk.cursor) return;
      playSound(next.cursor > walk.cursor ? pieceSound(walk.sans[next.cursor - 1]!) : 'move');
      setWalk(next);
    },
  };
  useArrowKeys((by) => replay.goTo(walk.cursor + by));
  const balance = useBalance(positions[walk.cursor]!.fen, { enabled: balances !== null, known: balances ?? NONE, engine });

  const onMove = (move: PlayedMove): boolean => {
    const edge = node.edges.find((e) => e.uci === move.uci);
    if (edge) {
      playSound(pieceSound(edge.san));
      setFeedback(null);
      setWalk(follow(walk, edge));
      return true;
    }
    setFeedback({ key: node.key, san: move.san, verdict: judgeMove(node, move.san) });
    return false;
  };

  return (
    <main className="learn">
      <GameBoard
        replay={replay}
        orientation={orientation}
        balance={balance}
        playEarlier
        onMove={onMove}
        controls={<button onClick={() => setOrientation(orientation === 'black' ? 'white' : 'black')}>Flip board</button>}
      />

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

        <MoveList replay={replay} />

        <MoveInput fen={node.fen} disabled={false} onMove={onMove} />

        <div role="status">
          {feedback?.key === node.key && <MoveFeedback feedback={feedback} blackToMove={blackToMove} />}
        </div>

        <Moves node={node} statistics={statistics} source={source} onFollow={(e) => { playSound(pieceSound(e.san)); setFeedback(null); setWalk(follow(walk, e)); }} />
        {node.decision && <Explanation position={node.decision} />}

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

const NONE: ReadonlyMap<string, Balance> = new Map();

function MoveFeedback({ feedback: { san, verdict }, blackToMove }: { feedback: Feedback; blackToMove: boolean }) {
  if (verdict.kind === 'accepted') return <p className="note good"><strong>{san}</strong> is an accepted alternative. {verdict.note}</p>;
  if (verdict.kind === 'mistake') return <p className="note bad"><strong>{san}</strong> is a {verdict.byEngine ? '' : 'typical '}mistake. {verdict.note}</p>;
  const note = verdict.kind === 'outside' ? verdict.note : undefined;
  return (
    <p className="note">
      <strong>{san}</strong> is legal but {blackToMove ? 'outside this repertoire' : 'not covered yet'}. {note ?? 'The trainer has not evaluated this move.'}
    </p>
  );
}

function Moves({ node, statistics, source, onFollow }: { node: GraphNode; statistics: Statistics | null; source: Source | null; onFollow: (edge: GraphNode['edges'][number]) => void }) {
  if (node.edges.length === 0) return <p className="note">End of the prepared line.</p>;
  const shares = node.decision ? null : moveShares(node, statistics);
  const other = shares ? 1 - shares.moves.reduce((sum, m) => sum + m.share, 0) : 0;
  return (
    <div className="next">
      <h2>{node.decision ? 'Repertoire move' : 'White can play'}</h2>
      <div className="next-moves">
        {node.edges.map((e) => <button key={e.uci} onClick={() => onFollow(e)}>{e.san}</button>)}
      </div>
      {shares?.source === 'games' && (
        <p className="hint" data-testid="shares">
          {shares.moves.map((m) => `${m.edge.san} ${percent(m.share)}`).join(', ')}
          {other >= 0.005 && `, other moves ${percent(other)}`}. White's moves here in {source?.games}.
        </p>
      )}
    </div>
  );
}
