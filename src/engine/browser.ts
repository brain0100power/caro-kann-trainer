import scriptUrl from 'stockfish/bin/stockfish-19-lite-single.js?url';
import wasmUrl from 'stockfish/bin/stockfish-19-lite-single.wasm?url';
import { UciEngine } from './uci';

/**
 * Stockfish in a web worker. The small single-threaded build needs no special
 * server headers, so it runs on GitHub Pages. It is loaded (1.8 MB) only when
 * something needs it.
 */
export function createEngineSource(): () => UciEngine {
  let engine: UciEngine | null = null;
  return () => {
    // After a failure, for example without network, the next call tries again.
    if (engine && !engine.failed) return engine;
    const worker = new Worker(`${scriptUrl}#${encodeURIComponent(new URL(wasmUrl, window.location.href).href)}`);
    engine = new UciEngine({
      post: (command) => worker.postMessage(command),
      listen: (onLine, onFail) => {
        worker.onmessage = (e: MessageEvent<unknown>) => {
          for (const line of String(e.data).split('\n')) onLine(line);
        };
        worker.onerror = (e) => {
          console.error('Stockfish failed', e.message);
          worker.terminate();
          onFail();
        };
      },
      close: () => worker.terminate(),
    });
    return engine;
  };
}
