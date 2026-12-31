import type { Ratio } from '../learning/stats';

export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** A share with its basis, because 100% of two answers means little. */
export const ratio = ({ hits, total }: Ratio): string => (total === 0 ? 'No data yet' : `${percent(hits / total)} (${hits} of ${total})`);

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Formats a training day number, which counts days and has no time zone. */
export const formatDay = (day: number): string =>
  new Date(day * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
