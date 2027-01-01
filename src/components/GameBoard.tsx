import type { ReactNode } from 'react';
import type { PieceSymbol } from 'chess.js';
import { listPieces, materialDifference } from '../chess/material';
import type { PlayedMove } from '../chess/position';
import { blackShare, describeBalance, type Balance } from '../engine/balance';
import type { ShownBalance } from './useBalance';
import { Board } from './Board';
import type { Replay } from './replay';

interface Props {
  replay: Replay;
  orientation: 'white' | 'black';
  /** Balance of the shown position. */
  balance: ShownBalance;
  /** The following apply to the current position only. */
  highlight?: string;
  arrow?: boolean;
  disabled?: boolean;
  /** Moves may also be played in earlier positions. */
  playEarlier?: boolean;
  onMove: (move: PlayedMove) => boolean;
  /** Decoration over the board. */
  children?: ReactNode;
  /** More buttons next to the ones that step through the moves. */
  controls?: ReactNode;
}

/** Board with material, balance and buttons to look at earlier positions. */
export function GameBoard({ replay, orientation, balance, highlight, arrow, disabled = false, playEarlier = false, onMove, children, controls }: Props) {
  const { positions, ply, live, goTo } = replay;
  const { fen, move } = positions[ply]!;
  const other = orientation === 'black' ? 'white' : 'black';
  return (
    <section className="board-column" aria-label="Chessboard">
      <div className="board-frame">
        <MaterialRow fen={fen} side={other} />
        {balance !== undefined && <BalanceBar balance={balance === 'unavailable' ? null : balance} fen={fen} orientation={orientation} />}
        <div className="board">
          <Board
            fen={fen}
            orientation={orientation}
            lastMove={move ?? undefined}
            highlight={live ? highlight : undefined}
            arrow={live && arrow}
            disabled={disabled || (!live && !playEarlier)}
            onMove={onMove}
          />
          {/* Only made invisible, so that stepping back and forth does not play it again. */}
          <div style={live ? undefined : { visibility: 'hidden' }}>{children}</div>
        </div>
        <div className="under-board">
          <MaterialRow fen={fen} side={orientation} />
          {balance !== undefined && <span className="balance" data-testid="balance">{balance === null ? 'Evaluating' : balance === 'unavailable' ? 'No evaluation' : describeBalance(balance, fen)}</span>}
        </div>
      </div>
      <div className="controls">
        <div className="steps" role="group" aria-label="Look at earlier positions">
          <button aria-label="Start" title="First position" onClick={() => goTo(0)} disabled={ply === 0}>«</button>
          <button aria-label="Back" title="One move back (left arrow key)" onClick={() => goTo(ply - 1)} disabled={ply === 0}>‹</button>
          <button aria-label="Forward" title="One move forward (right arrow key)" onClick={() => goTo(ply + 1)} disabled={live}>›</button>
          <button aria-label="Latest" title="Current position" onClick={() => goTo(positions.length - 1)} disabled={live}>»</button>
        </div>
        {controls}
      </div>
      {!live && !disabled && !playEarlier && <p className="hint looking-back" data-testid="looking-back">You are looking at an earlier position. Go forward to play on.</p>}
    </section>
  );
}

const SYMBOL: Record<PieceSymbol, string> = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟', k: '♚' };
const NAME: Record<PieceSymbol, string> = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn', k: 'king' };

/** Pieces that the side has more of than the opponent, and its lead in pawns. */
function MaterialRow({ fen, side }: { fen: string; side: 'white' | 'black' }) {
  const material = materialDifference(fen);
  const pieces = listPieces(material[side]);
  const lead = side === 'black' ? material.lead : -material.lead;
  const name = side === 'black' ? 'Black' : 'White';
  const label = pieces.length === 0 ? `${name}: no extra material` : `${name} has more: ${pieces.map((p) => NAME[p]).join(', ')}${lead > 0 ? `. Ahead by ${lead}` : ''}`;
  return (
    <div className="material" role="img" aria-label={label} data-testid={`material-${side}`}>
      <span className={`pieces ${side}`}>{pieces.map((p) => SYMBOL[p]).join('')}</span>
      {lead > 0 && <span className="lead">+{lead}</span>}
    </div>
  );
}

function BalanceBar({ balance, fen, orientation }: { balance: Balance | null; fen: string; orientation: 'white' | 'black' }) {
  const share = balance ? blackShare(balance, fen) : 0.5;
  return (
    <div className={`balance-bar ${orientation}`} aria-hidden="true">
      <span style={{ height: `${share * 100}%` }} />
    </div>
  );
}

/** Clickable moves. */
export function MoveList({ replay }: { replay: Replay }) {
  return (
    <ol className="moves" aria-label="Move history" data-testid="line">
      {replay.positions.slice(1).map(({ move }, i) => (
        <li key={i}>
          {i % 2 === 0 && <span className="number">{i / 2 + 1}.</span>}
          <button aria-current={i + 1 === replay.ply ? 'step' : undefined} onClick={() => replay.goTo(i + 1)}>{move!.san}</button>
          {/* Read by copy and paste, and by screen readers, as "1.e4 c6 2.d4". */}
          {i < replay.positions.length - 2 && ' '}
        </li>
      ))}
    </ol>
  );
}
