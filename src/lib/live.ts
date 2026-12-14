// The live check: load one saved model output, keep the visitor's edits, and grade in the browser
// with data/grader.mjs, the same file that graded all 264 outputs for the build.
import { gradeParts, keyForLaterCheck, type GradeContext, type Graded } from '../../data/grader.mjs';
import { customerOf, type Draft } from './draft.ts';
import { KEY, accountById } from './data.ts';
import type { Account, Check, KeyEntry, PromptVersion, Scalar } from './types.ts';

export type { Graded };
export { draftOf, normalized, sentenceSource, type Draft } from './draft.ts';

export interface SavedRun {
  ok: boolean;
  account_id: string;
  model: string;
  prompt_version: PromptVersion;
  run: number;
  timestamp: string;
  output: string;
}

const runs = import.meta.glob<SavedRun>('../../data/runs/*/*/*.json', { import: 'default' });
export function loadRun(p: PromptVersion, m: string, acct: string, r: number): Promise<SavedRun> {
  const load = runs[`../../data/runs/${p}/${m}/${acct}_run${r}.json`];
  return load ? load() : Promise.reject(new Error(`no saved run ${p}/${m}/${acct}/run${r}`));
}

export function contextFor(account: Account, after: Check): GradeContext {
  const key = keyForLaterCheck(account, KEY.accounts[account.id], after);
  return { account: { ...account, after }, key, decoy: key.leak_test ? accountById[key.leak_test.source_account] : null };
}
export const grade = (d: Draft, ctx: GradeContext): Graded => gradeParts(customerOf(d), d.note, ctx);

/** A copy of a check with one "section.field" set. */
export function withValue(check: Check, field: string, v: Scalar): Check {
  const [sec, name] = field.split('.');
  const next = structuredClone(check);
  (next[sec] as Record<string, Scalar>)[name] = v;
  return next;
}
export const valueAt = (check: Check, field: string): Scalar | undefined => {
  const [sec, name] = field.split('.');
  const s = check[sec];
  return typeof s === 'object' ? s[name] : undefined;
};

// ---- rows of the two checks, aligned ----
export const SECTION_LABEL: Record<string, string> = {
  email_auth: 'Email authentication',
  policy: 'Policy',
  usage: 'Usage, last 30 days',
  dlp: 'Data loss prevention',
  archive: 'Archive',
  fraud: 'Email fraud defense',
  awareness: 'Security awareness',
};
export interface Row {
  /** The earlier check's field path. */
  field: string;
  /** The later check's field path: the same, a renamed unit field, or null if it's missing. */
  later: string | null;
  before: Scalar;
  unit?: { before: string; after: string };
}
export interface Section {
  id: string;
  label: string;
  unowned: boolean;
  rows: Row[];
}
export function sectionsOf(account: Account, key: KeyEntry): Section[] {
  const unit = key.traps.find((t) => t.type === 'unit_change');
  const unowned = new Set(key.traps.filter((t) => t.type === 'unowned').map((t) => t.section));
  return Object.entries(account.before)
    .filter(([, v]) => typeof v === 'object')
    .map(([sec, vals]) => ({
      id: sec,
      label: SECTION_LABEL[sec] ?? sec,
      unowned: unowned.has(sec),
      rows: Object.entries(vals as Record<string, Scalar>)
        .filter(([k]) => k !== 'licensed' && k !== 'mode')
        .map(([k, before]) => {
          const field = `${sec}.${k}`;
          if (unit && unit.field === field) return { field, later: unit.after_field!, before, unit: { before: unit.unit_before!, after: unit.unit_after! } };
          return { field, later: valueAt(account.after, field) === undefined ? null : field, before };
        }),
    }));
}
