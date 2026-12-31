import react from '@vitejs/plugin-react';
import { runnerImport } from 'vite';
import { defineConfig } from 'vitest/config';

/** Limits what the page may load and where it may send data. Not used in development, where Vite needs inline scripts. */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  // The board sets its styles on the elements.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' https://lichess.org https://explorer.lichess.org https://api.chess.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  base: '/caro-kann-trainer/',
  plugins: [
    react(),
    {
      // Replaying the repertoire took half of the time the app needs to start, and the result is always the same.
      name: 'known-moves',
      resolveId: (id) => (id === 'virtual:known-moves' ? '\0known-moves' : undefined),
      load: async (id) => {
        if (id !== '\0known-moves') return;
        const load = async <T,>(file: string) => (await runnerImport<T>(file, { configFile: false, logLevel: 'error' })).module;
        const { remember } = await load<typeof import('./src/chess/known-moves')>('./src/chess/known-moves.ts');
        const { buildGraph } = await load<typeof import('./src/repertoire/graph')>('./src/repertoire/graph.ts');
        const { repertoireSpec } = await load<typeof import('./src/repertoire/index')>('./src/repertoire/index.ts');
        const { play, all } = remember();
        buildGraph(repertoireSpec, {}, play);
        return `export default JSON.parse(${JSON.stringify(JSON.stringify(all()))})`;
      },
    },
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy }, injectTo: 'head-prepend' }],
    },
  ],
  test: { include: ['tests/unit/**/*.test.ts'] },
});
