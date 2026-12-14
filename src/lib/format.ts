import type { Check, Scalar } from './types.ts';

export const modelName = (id: string) =>
  id.replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/^./, (c) => c.toUpperCase());

export const fmt = (v: Scalar | undefined) =>
  v === undefined ? '' : typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : String(v);

export const pct = (n: number) => `${n}%`;

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Round once, half up, from the raw value (headline.json stores raw averages). */
const roundTo = (n: number, d: number) => (Math.round(n * 10 ** d) / 10 ** d).toFixed(d);

export const usd = (n: number) => `$${roundTo(n, 3)}`;

export const secs = (ms: number) => `${roundTo(ms / 1000, 1)} s`;

export const SET_LABEL = { tuning: 'Tuning', holdout: 'Held-out' } as const;

export type FlatCheck = Record<string, Scalar>;

/** "section.field" -> value, without check_date. */
export function flatten(check: Check | Record<string, unknown>, pre = '', out: FlatCheck = {}): FlatCheck {
  for (const [k, v] of Object.entries(check)) {
    if (k === 'check_date') continue;
    const p = pre ? `${pre}.${k}` : k;
    if (v && typeof v === 'object') flatten(v as Record<string, unknown>, p, out);
    else out[p] = v as Scalar;
  }
  return out;
}
