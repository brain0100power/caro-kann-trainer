import { useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { legalTargets, playMove, sideToMove, type PlayedMove } from '../chess/position';

interface Props {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: { from: string; to: string };
  /** Called with a legal move. Returns whether the move should stay on the board. */
  onMove: (move: PlayedMove) => boolean;
}

export function Board({ fen, orientation, lastMove, onMove }: Props) {
  // The selection belongs to one position, so it disappears when the position changes.
  const [selection, setSelection] = useState<{ fen: string; square: string } | null>(null);
  const selected = selection?.fen === fen ? selection.square : null;
  const targets = selected ? legalTargets(fen, selected) : [];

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
  if (selected) squareStyles[selected] = { backgroundColor: 'rgba(60, 130, 200, 0.55)' };
  for (const t of targets) squareStyles[t] = { boxShadow: 'inset 0 0 0 4px rgba(60, 130, 200, 0.6)' };

  return (
    <Chessboard
      options={{
        id: 'board',
        position: fen,
        boardOrientation: orientation,
        squareStyles,
        animationDurationInMs: 150,
        allowDrawingArrows: false,
        darkSquareStyle: { backgroundColor: '#7b8f9e' },
        lightSquareStyle: { backgroundColor: '#e6eaec' },
        darkSquareNotationStyle: { color: '#1f2a32' },
        lightSquareNotationStyle: { color: '#3c4a54' },
        canDragPiece: ({ piece }) => piece.pieceType.startsWith(sideToMove(fen)),
        onPieceDrop: ({ sourceSquare, targetSquare }) => targetSquare !== null && attempt(sourceSquare, targetSquare),
        onSquareClick: ({ piece, square }) => {
          if (selected && targets.includes(square)) attempt(selected, square);
          else if (piece?.pieceType.startsWith(sideToMove(fen)) && square !== selected) setSelection({ fen, square });
          else setSelection(null);
        },
      }}
    />
  );
}
