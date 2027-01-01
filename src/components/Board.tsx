import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { describePosition, legalTargets, playMove, sideToMove, type PlayedMove } from '../chess/position';

interface Props {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: { from: string; to: string };
  /** Square to point out, for example as a hint. */
  highlight?: string;
  /** Draws an arrow along the last move, to point out a move the user did not play. */
  arrow?: boolean;
  disabled?: boolean;
  /** Called with a legal move. Returns whether the move should stay on the board. */
  onMove: (move: PlayedMove) => boolean;
}

export function Board({ fen, orientation, lastMove, highlight, arrow = false, disabled = false, onMove }: Props) {
  // The selection belongs to one position, so it disappears when the position changes.
  const [selection, setSelection] = useState<{ fen: string; square: string } | null>(null);
  const selected = !disabled && selection?.fen === fen ? selection.square : null;
  const targets = selected ? legalTargets(fen, selected) : [];

  const description = useMemo(() => describePosition(fen), [fen]);
  // The board library makes every piece an unnamed button and a stop for the Tab key.
  // Without the mouse, moves are typed into the field next to the board.
  const squares = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const board = squares.current!;
    const skipPieces = () => board.querySelectorAll('[tabindex="0"]').forEach((e) => e.setAttribute('tabindex', '-1'));
    skipPieces();
    const observer = new MutationObserver(skipPieces);
    observer.observe(board, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const attempt = (from: string, to: string): boolean => {
    const move = playMove(fen, { from, to, promotion: 'q' });
    if (!move) return false;
    setSelection(null);
    return onMove(move);
  };

  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastMove) {
    for (const s of [lastMove.from, lastMove.to]) squareStyles[s] = { backgroundColor: 'rgba(214, 178, 60, 0.45)' };
  }
  if (highlight) squareStyles[highlight] = { backgroundColor: 'rgba(60, 160, 110, 0.6)' };
  if (selected) squareStyles[selected] = { backgroundColor: 'rgba(60, 130, 200, 0.55)' };
  for (const t of targets) squareStyles[t] = { boxShadow: 'inset 0 0 0 4px rgba(60, 130, 200, 0.6)' };

  return (
    <>
      <p className="visually-hidden" data-testid="position">{description}</p>
    <div ref={squares} aria-hidden="true">
    <Chessboard
      options={{
        id: 'board',
        position: fen,
        boardOrientation: orientation,
        squareStyles,
        // Black's own moves arrive just before they hit the board (see Hit.tsx).
        animationDurationInMs: sideToMove(fen) === 'w' ? 70 : 150,
        allowDrawingArrows: false,
        arrows: arrow && lastMove ? [{ startSquare: lastMove.from, endSquare: lastMove.to, color: '#3c9a6a' }] : [],
        allowDragging: !disabled,
        darkSquareStyle: { backgroundColor: '#7b8f9e' },
        lightSquareStyle: { backgroundColor: '#e6eaec' },
        darkSquareNotationStyle: { color: '#1f2a32' },
        lightSquareNotationStyle: { color: '#3c4a54' },
        canDragPiece: ({ piece }) => piece.pieceType.startsWith(sideToMove(fen)),
        onPieceDrop: ({ sourceSquare, targetSquare }) => targetSquare !== null && attempt(sourceSquare, targetSquare),
        onSquareClick: ({ piece, square }) => {
          if (disabled) return;
          if (selected && targets.includes(square)) attempt(selected, square);
          else if (piece?.pieceType.startsWith(sideToMove(fen)) && square !== selected) setSelection({ fen, square });
          else setSelection(null);
        },
      }}
    />
    </div>
    </>
  );
}
