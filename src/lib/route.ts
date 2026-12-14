import { useEffect, useState } from 'react';
import { MODELS, PROMPT_VERSIONS, RUNS, SETS, accountById } from './data.ts';
import type { PromptVersion, SetName } from './types.ts';

export const VIEWS = [
  { id: 'check', label: 'Live check' },
  { id: 'scoreboard', label: 'Scores' },
  { id: 'prompts', label: 'Prompt changes' },
  { id: 'monitoring', label: 'Monitoring' },
  { id: 'guide', label: 'Guide' },
] as const;
export type View = (typeof VIEWS)[number]['id'];

export interface Route {
  view: View;
  set?: SetName;
  acct?: string;
  p?: PromptVersion;
  m?: string;
  r?: number;
}

// A hand-edited URL with a value the data doesn't have reads as "not given", so the view falls
// back to its default instead of showing "v3" or waiting for an output that doesn't exist.
const oneOf = <T>(v: string | null | undefined, allowed: readonly T[]): T | undefined =>
  allowed.includes(v as T) ? (v as T) : undefined;
const runOf = (v: string | null) => (v && /^\d+$/.test(v) && RUNS.includes(Number(v)) ? Number(v) : undefined);
const acctOf = (v: string | null) => (v && Object.hasOwn(accountById, v) ? v : undefined);

export function parse(hash: string): Route {
  const [path, qs = ''] = hash.replace(/^#\/?/, '').split('?');
  // Old links (#/why, #/bench) land on the live check.
  const view = VIEWS.find((v) => v.id === path)?.id ?? 'check';
  const q = new URLSearchParams(qs);
  return {
    view,
    set: oneOf(q.get('set'), SETS),
    acct: acctOf(q.get('a')),
    p: oneOf(q.get('p'), PROMPT_VERSIONS),
    m: oneOf(q.get('m'), MODELS),
    r: runOf(q.get('r')),
  };
}

export function href(r: Route): string {
  const q = new URLSearchParams();
  if (r.set) q.set('set', r.set);
  if (r.acct) q.set('a', r.acct);
  if (r.p) q.set('p', r.p);
  if (r.m) q.set('m', r.m);
  if (r.r) q.set('r', String(r.r));
  const s = q.toString();
  return `#/${r.view}${s ? `?${s}` : ''}`;
}

/** Live-check link for one saved output id like "v1/claude-opus-5-5/acct-07/run1". */
export function outputHref(outputId: string): string {
  const [p, m, acct, run] = outputId.split('/');
  return href({ view: 'check', acct, p: p as PromptVersion, m, r: Number(run.replace('run', '')) });
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}
