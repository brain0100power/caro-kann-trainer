import type { GraphNode } from '../repertoire/types';
import { filterKey, ratingGroups, SPEEDS, type Filters, type PositionStatistics, type Statistics } from './statistics';

const SITE = 'https://lichess.org';
const EXPLORER = 'https://explorer.lichess.org';
/** Shown by Lichess when it asks for permission. Any name is allowed; there is no registration. */
const CLIENT_ID = 'caro-kann-trainer';
const SECOND = 1000;
const DAY = 86_400_000;
/** The app starts only after the sign-in is finished, so a stalled answer must not take long. */
const LOGIN_TIMEOUT = 10 * SECOND;
const REQUEST_TIMEOUT = 20 * SECOND;
/** Older statistics are downloaded again. */
export const MAX_AGE = 30 * DAY;

type Fetch = typeof fetch;

export interface Account {
  token: string;
  expiresAt: number;
}

export const isAccount = (v: unknown): v is Account =>
  typeof v === 'object' && v !== null && typeof (v as Account).token === 'string' && typeof (v as Account).expiresAt === 'number';

/** Secrets of a sign-in that is under way. Kept in this tab only. */
export interface PendingLogin {
  verifier: string;
  state: string;
}

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Starts OAuth with PKCE. No permissions are requested: the statistics only need some signed-in user. */
export async function startLogin(redirectUri: string): Promise<{ url: string; pending: PendingLogin }> {
  const secret = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const pending = { verifier: secret(), state: secret() };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier));
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: base64Url(new Uint8Array(digest)),
    state: pending.state,
  });
  return { url: `${SITE}/oauth?${query}`, pending };
}

export type LoginResult = { kind: 'none' } | { kind: 'expired' } | { kind: 'success'; account: Account } | { kind: 'denied' } | { kind: 'failed' };

/** Finishes the sign-in after Lichess has sent the user back. */
export async function finishLogin(query: URLSearchParams, pending: PendingLogin | null, redirectUri: string, now: number, request: Fetch): Promise<LoginResult> {
  if (!query.has('code') && !query.has('error')) return { kind: 'none' };
  // An answer that this tab did not ask for could sign the user in to someone else's account.
  if (!pending || query.get('state') !== pending.state) return { kind: 'failed' };
  const code = query.get('code');
  if (!code) return { kind: query.get('error') === 'access_denied' ? 'denied' : 'failed' };
  try {
    const response = await request(`${SITE}/api/token`, {
      method: 'POST',
      signal: AbortSignal.timeout(LOGIN_TIMEOUT),
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: pending.verifier, redirect_uri: redirectUri, client_id: CLIENT_ID }),
    });
    const data = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (!response.ok || typeof data.access_token !== 'string' || typeof data.expires_in !== 'number') return { kind: 'failed' };
    return { kind: 'success', account: { token: data.access_token, expiresAt: now + data.expires_in * SECOND } };
  } catch {
    return { kind: 'failed' };
  }
}

/** Cancels the token at Lichess. Returns whether that worked. */
export async function revokeToken(token: string, request: Fetch): Promise<boolean> {
  try {
    const response = await request(`${SITE}/api/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    // 401: the token was no longer valid anyway.
    return response.ok || response.status === 401;
  } catch {
    return false;
  }
}

export function explorerUrl(fen: string, f: Filters): string {
  const query = new URLSearchParams({ fen, moves: '50', topGames: '0' });
  if (f.database === 'lichess') {
    query.set('variant', 'standard');
    query.set('ratings', ratingGroups(f).join(','));
    query.set('speeds', SPEEDS.filter((s) => f.speeds.includes(s)).join(','));
    query.set('recentGames', '0');
  }
  return `${EXPLORER}/${f.database}?${query}`;
}

/** Returns null if the response does not have the documented shape. */
export function parseExplorer(data: unknown, now: number): PositionStatistics | null {
  const games = (v: unknown): number | null => {
    const r = v as { white?: unknown; draws?: unknown; black?: unknown } | null;
    const parts = [r?.white, r?.draws, r?.black];
    return parts.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0) ? (parts as number[]).reduce((a, b) => a + b, 0) : null;
  };
  const total = games(data);
  const list = (data as { moves?: unknown } | null)?.moves;
  if (total === null || !Array.isArray(list)) return null;
  const moves: Record<string, number> = {};
  for (const m of list as { san?: unknown }[]) {
    const count = games(m);
    if (count === null || typeof m.san !== 'string') return null;
    moves[m.san] = count;
  }
  return { total, moves, fetchedAt: now };
}

export type StopReason = 'signed-out' | 'rate-limit' | 'network' | 'unusable' | 'cancelled';

export interface DownloadOptions {
  nodes: readonly GraphNode[];
  filters: Filters;
  /** Not needed for master games. */
  token: string | null;
  /** Data already stored for these filters. Kept until it is replaced. */
  previous: Statistics | null;
  /** Positions fetched before this time are downloaded again. */
  refreshBefore: number;
  request: Fetch;
  now: () => number;
  wait: (ms: number) => Promise<void>;
  signal: AbortSignal;
  /** Called before each position and at the end. The statistics can be saved at any time. */
  onProgress: (done: number, total: number, statistics: Statistics) => void;
}

/**
 * Downloads the statistics position by position, one request at a time as
 * Lichess asks. Whatever was received is returned, also after a failure, so the
 * next call continues there.
 */
export async function downloadStatistics(o: DownloadOptions): Promise<{ statistics: Statistics; stopped: StopReason | null }> {
  const positions = { ...o.previous?.positions };
  const statistics: Statistics = { key: filterKey(o.filters), positions, refreshBefore: o.refreshBefore };
  const missing = o.nodes.filter((n) => (positions[n.key]?.fetchedAt ?? -1) < o.refreshBefore);

  for (const [i, node] of missing.entries()) {
    o.onProgress(i, missing.length, statistics);
    if (i > 0) await o.wait(0.3 * SECOND);
    for (let attempt = 1; ; attempt++) {
      if (o.signal.aborted) return { statistics, stopped: 'cancelled' };
      let status = 0;
      let result: PositionStatistics | null = null;
      try {
        const response = await o.request(explorerUrl(node.fen, o.filters), {
          headers: o.token === null ? {} : { Authorization: `Bearer ${o.token}` },
          signal: AbortSignal.any([o.signal, AbortSignal.timeout(REQUEST_TIMEOUT)]),
        });
        status = response.status;
        if (response.ok) result = parseExplorer(await response.json(), o.now());
      } catch {
        // Offline, blocked or unreadable: handled below like a failed response.
      }
      if (result) {
        positions[node.key] = result;
        break;
      }
      if (o.signal.aborted) return { statistics, stopped: 'cancelled' };
      if (status === 401) return { statistics, stopped: 'signed-out' };
      if (attempt >= 3) return { statistics, stopped: status === 429 ? 'rate-limit' : status === 0 || status >= 500 ? 'network' : 'unusable' };
      // Lichess asks for a full minute of pause after a 429.
      await o.wait(status === 429 ? 61 * SECOND : 2 * SECOND);
    }
  }
  delete statistics.refreshBefore;
  o.onProgress(missing.length, missing.length, statistics);
  return { statistics, stopped: null };
}
