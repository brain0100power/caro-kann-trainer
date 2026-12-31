/** Written by vite.config.ts. */
declare module 'virtual:known-moves' {
  const known: import('./chess/known-moves').KnownMoves;
  export default known;
}
