/** Decoration over the board after a correct move. Hidden from screen readers, never in the way of a click. */
export function Celebration({ square, orientation, big }: { square: string; orientation: 'white' | 'black'; big: boolean }) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const [column, row] = orientation === 'white' ? [file, 7 - rank] : [7 - file, rank];
  const count = big ? 36 : 12;
  return (
    <div className={big ? 'celebration big' : 'celebration'} aria-hidden="true" data-testid="celebration">
      <div className="origin" style={{ left: `${column * 12.5 + 6.25}%`, top: `${row * 12.5 + 6.25}%` }}>
        <span className="ring" />
        {Array.from({ length: count }, (_, i) => (
          <i
            key={i}
            style={{
              '--angle': `${(360 / count) * i + (i % 3) * 9}deg`,
              '--distance': `${(big ? 9 : 4) + (i % 4) * (big ? 3 : 1)}rem`,
              '--hue': `${(i * 67) % 360}`,
            } as React.CSSProperties}
          />
        ))}
      </div>
    </div>
  );
}
