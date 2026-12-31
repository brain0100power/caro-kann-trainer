import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_AGE, downloadStatistics, revokeToken, startLogin, type Account, type LoginResult, type StopReason } from '../../opponent/lichess';
import { filterKey, whiteNodes, type Filters, type Statistics } from '../../opponent/statistics';
import type { RepertoireGraph } from '../../repertoire/types';
import type { Store } from '../../storage/store';

export const redirectUri = (): string => window.location.origin + import.meta.env.BASE_URL;
/** Session storage key for the secrets of a sign-in that is under way. */
export const LOGIN_KEY = 'lichess-login';

export interface Lichess {
  signedIn: boolean;
  /** Secret: only for requests to Lichess. */
  token: string | null;
  /** Master games are open to everyone; games of Lichess players need a sign-in. */
  canDownload: boolean;
  /** Statistics for the current filters. */
  statistics: Statistics | null;
  progress: { done: number; total: number } | null;
  message: string | null;
  signIn: () => void;
  signOut: () => void;
  /** Continues an unfinished download, or replaces everything. */
  download: () => void;
  cancel: () => void;
}

const STOPPED: Record<StopReason, string> = {
  'signed-out': 'Lichess no longer accepts the sign-in. Sign in again.',
  'rate-limit': 'Lichess asked for a pause. Continue the download in a few minutes; nothing is lost.',
  network: 'Lichess could not be reached. Training continues with the data you have.',
  unusable: 'Lichess sent an answer that the app does not understand. Training continues with the data you have.',
  cancelled: 'The download was stopped. You can continue it later.',
};
const LOGIN: Record<LoginResult['kind'], string | null> = {
  none: null,
  success: null,
  expired: 'Your Lichess sign-in has expired. Sign in again to download new statistics.',
  denied: 'You did not allow access, so nothing was changed.',
  failed: 'The sign-in did not work. Please try again.',
};

interface Options {
  store: Store;
  graph: RepertoireGraph;
  filters: Filters;
  initial: { account: Account | null; statistics: Statistics[]; login: LoginResult['kind'] };
  now: () => number;
  save: (work: Promise<void>) => void;
}

export function useLichess({ store, graph, filters, initial, now, save }: Options): Lichess {
  const [account, setAccount] = useState(initial.account);
  const [all, setAll] = useState(() => new Map(initial.statistics.map((s) => [s.key, s])));
  const [progress, setProgress] = useState<Lichess['progress']>(null);
  const [message, setMessage] = useState(LOGIN[initial.login]);
  const running = useRef<AbortController | null>(null);
  const statistics = all.get(filterKey(filters)) ?? null;

  const canDownload = account !== null || filters.database === 'masters';

  const run = useCallback(async () => {
    if (!canDownload || running.current) return;
    const controller = new AbortController();
    running.current = controller;
    // Lets an effect call this without updating the state immediately.
    await Promise.resolve();
    setMessage(null);
    const stored = Object.keys(statistics?.positions ?? {}).length;
    const nodes = whiteNodes(graph);
    const result = await downloadStatistics({
      nodes,
      filters,
      token: account?.token ?? null,
      previous: statistics,
      // An unfinished download goes on where it stopped. A finished one is replaced as a whole.
      refreshBefore: Math.max(statistics?.refreshBefore ?? (stored >= nodes.length ? now() : 0), now() - MAX_AGE),
      request: (...args) => fetch(...args),
      now,
      wait: (ms) => new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        controller.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          resolve();
        });
      }),
      signal: controller.signal,
      onProgress: (done, total, current) => {
        setProgress({ done, total });
        // Closing the page should not lose more than a few seconds.
        if (done > 0 && done % 10 === 0) save(store.saveStatistics(current));
      },
    });
    running.current = null;
    setProgress(null);
    if (Object.keys(result.statistics.positions).length > 0) {
      setAll((old) => new Map(old).set(result.statistics.key, result.statistics));
      save(store.saveStatistics(result.statistics));
    }
    if (result.stopped) setMessage(STOPPED[result.stopped]);
    if (result.stopped === 'signed-out') {
      setAccount(null);
      save(store.saveAccount(null));
    }
  }, [account, canDownload, filters, graph, now, save, statistics, store]);

  // Right after signing in, the download starts by itself.
  const startNow = useRef(initial.login === 'success');
  useEffect(() => {
    if (!startNow.current) return;
    startNow.current = false;
    void run();
  }, [run]);

  return {
    signedIn: account !== null,
    token: account?.token ?? null,
    canDownload,
    statistics,
    progress,
    message,
    signIn: () => {
      startLogin(redirectUri())
        .then(({ url, pending }) => {
          sessionStorage.setItem(LOGIN_KEY, JSON.stringify(pending));
          window.location.assign(url);
        })
        .catch((e: unknown) => {
          console.error('Sign-in could not start', e);
          setMessage('This browser does not allow the sign-in, for example because storage is blocked.');
        });
    },
    signOut: () => {
      if (!account) return;
      running.current?.abort();
      setAccount(null);
      save(store.saveAccount(null));
      void revokeToken(account.token, (...args) => fetch(...args)).then((ok) => {
        setMessage(ok ? 'Signed out. Downloaded statistics stay available.' : 'Signed out here, but Lichess could not be reached to cancel the access. You can do that in your Lichess account under Security.');
      });
    },
    download: () => void run(),
    cancel: () => running.current?.abort(),
  };
}
