import { useState } from 'react';
import { playMove, type PlayedMove } from '../chess/position';

/** Lets the user type a move, for keyboards and screen readers. */
export function MoveInput({ fen, disabled, onMove }: { fen: string; disabled: boolean; onMove: (move: PlayedMove) => void }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState(false);
  return (
    <form
      className="field"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled) return;
        const move = playMove(fen, typed.trim());
        setError(!move);
        if (!move) return;
        setTyped('');
        onMove(move);
      }}
    >
      <label htmlFor="typed-move">Or type a move, for example Nf6</label>
      <div className="row">
        <input id="typed-move" value={typed} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={error} aria-describedby="typed-error" onChange={(e) => { setTyped(e.target.value); setError(false); }} />
        <button disabled={disabled || !typed.trim()}>Play</button>
      </div>
      <span id="typed-error" className="error">{error && 'That is not a legal move here. It does not count as an answer.'}</span>
    </form>
  );
}
