// Everything the app shows comes from data/. results.json (about 1.9 MB) loads lazily.
// The facts quoted in page copy (STORY below) are computed here from headline.json, so the copy
// changes if the grade changes.
import { useEffect, useState } from 'react';
import accountsFile from '../../data/accounts.json';
import answerKey from '../../data/answer_key.json';
import headlineFile from '../../data/headline.json';
import feedbackFile from '../../data/feedback.json';
import sampleRun from '../../data/runs/v1/claude-opus-5-5/acct-07_run1.json';
import promptV1 from '../../data/prompts/v1.md?raw';
import promptV2 from '../../data/prompts/v2.md?raw';
import type { Account, AccountsFile, AnswerKey, Feedback, Headline, HeadlineRow, PromptVersion, Result, SetName, TrapKey } from './types.ts';
import { sum } from './format.ts';

export const LINKS = {
  repo: 'https://github.com/PohTeyToe/proofpoint-demo',
  posting: 'https://proofpoint.wd5.myworkdayjobs.com/en-US/ProofpointCareers/job/Toronto-Canada/AI-Integration-Intern_R15131',
  linkedin: 'https://www.linkedin.com/in/abdallah-safi',
  aws: 'https://aws.amazon.com/blogs/machine-learning/unlocking-the-future-of-professional-services-how-proofpoint-uses-amazon-q-business/',
};

export const ACCOUNTS = (accountsFile as unknown as AccountsFile).accounts;
export const SEED = (accountsFile as unknown as AccountsFile).seed;
export const KEY = answerKey as unknown as AnswerKey;
export const HEADLINE = headlineFile as unknown as Headline;
export const FEEDBACK = feedbackFile as unknown as Feedback;
export const PROMPTS = { v1: promptV1, v2: promptV2 } as const;
export const CLI_COMMAND: string = sampleRun.cli;
export const CLI_MODEL: string = sampleRun.model;
/** The day the saved outputs were made, from a saved run. */
export const RUN_DATE: string = sampleRun.timestamp.slice(0, 10);

export const BAR = HEADLINE.bar_pct;
export const PROMPT_VERSIONS = [...new Set(HEADLINE.rows.map((r) => r.prompt_version))].sort() as PromptVersion[];
export const MODELS = [...new Set(HEADLINE.rows.map((r) => r.model))].sort((a, b) => (a.includes('opus') ? -1 : b.includes('opus') ? 1 : 0));
export const RUNS = [...new Set(HEADLINE.rows.flatMap((r) => r.spread.per_run.map((p) => p.run)))].sort((a, b) => a - b);
export const SETS: SetName[] = ['tuning', 'holdout'];
export const accountById: Record<string, Account> = Object.fromEntries(ACCOUNTS.map((a) => [a.id, a]));
export const setAccounts = (set: SetName) => ACCOUNTS.filter((a) => a.set === set);
export const LEAK_SOURCE = accountById[KEY.leak_source];
export const TOTAL_OUTPUTS = sum(HEADLINE.rows.map((r) => r.outputs));

// Worked examples quoted in help text, taken from the answer key rather than typed.
const allTraps = Object.values(KEY.accounts).flatMap((a) => a.traps);
const roundTrap = allTraps.find((t) => t.type === 'rounding' && Number.isInteger(t.before)) ?? allTraps.find((t) => t.type === 'rounding')!;
export const ROUNDING_EG = { before: roundTrap.before!, after: roundTrap.after! };
const unitTrap = allTraps.find((t) => t.type === 'unit_change')!;
export const UNIT_EG = { before: unitTrap.unit_before!, after: unitTrap.unit_after! };

// ---- facts quoted in copy ----
export const rowsOf = (q: { set?: SetName; p?: PromptVersion; m?: string }) =>
  HEADLINE.rows.filter((r) => (!q.set || r.set === q.set) && (!q.p || r.prompt_version === q.p) && (!q.m || r.model === q.m));
const tally = (rows: HeadlineRow[], k: TrapKey) => {
  const t = rows.map((r) => r.traps[k]).filter((x) => !!x);
  return { passed: sum(t.map((x) => x.passed)), total: sum(t.map((x) => x.total)) };
};
/** "80%" if every model got the same pass rate, else "66.7% (Opus) and 70% (Sonnet)"-style list. */
const passText = (set: SetName, p: PromptVersion) => {
  const rows = rowsOf({ set, p });
  const vals = [...new Set(rows.map((r) => r.pass_rate_pct))];
  return { text: vals.length === 1 ? `${vals[0]}%` : rows.map((r) => `${r.pass_rate_pct}%`).join(' / '), same: vals.length === 1 };
};
const noteMention = (p: PromptVersion, k: 'unit_change') => {
  const m = rowsOf({ p }).map((r) => r.consultant_note?.mentions[k]).filter((x) => !!x);
  return { yes: sum(m.map((x) => x.yes)), of: sum(m.map((x) => x.of)) };
};
const opus = MODELS.find((m) => m.includes('opus'))!;
const sonnet = MODELS.find((m) => m.includes('sonnet'))!;
const costRatio = (p: PromptVersion) =>
  Math.round((100 * sum(rowsOf({ p, m: sonnet }).map((r) => r.cost.total_usd))) / sum(rowsOf({ p, m: opus }).map((r) => r.cost.total_usd)));
const ratios = PROMPT_VERSIONS.map(costRatio);
const otherData = (m: string) => {
  const rows = rowsOf({ p: 'v2', m });
  return { used: sum(rows.map((r) => r.consultant_note?.other_account_data_used ?? 0)), of: sum(rows.map((r) => r.outputs)) };
};

export const STORY = {
  held: { v1: passText('holdout', 'v1'), v2: passText('holdout', 'v2') },
  tuning: { v1: passText('tuning', 'v1'), v2: passText('tuning', 'v2') },
  unit: { v1: tally(rowsOf({ p: 'v1' }), 'unit_change'), v2: tally(rowsOf({ p: 'v2' }), 'unit_change') },
  unitNotes: noteMention('v2', 'unit_change'),
  order: tally(HEADLINE.rows, 'order_swapped'),
  opus,
  sonnet,
  /** Sonnet's total cost as a share of Opus's, per prompt, lowest and highest. */
  costShare: { lo: Math.min(...ratios), hi: Math.max(...ratios) },
  sonnetEnough: HEADLINE.rows
    .filter((r) => r.model === sonnet)
    .every((s) => s.pass_rate_pct >= rowsOf({ set: s.set, p: s.prompt_version, m: opus })[0].pass_rate_pct),
  sonnetFaster: HEADLINE.rows
    .filter((r) => r.model === sonnet)
    .every((s) => s.cost.avg_latency_ms < rowsOf({ set: s.set, p: s.prompt_version, m: opus })[0].cost.avg_latency_ms),
  /** Held-out trap results per type, both models summed, v1 against v2. */
  heldTraps: (['missing_field', 'unowned_product', 'rounding', 'unit_change', 'order_swapped'] as TrapKey[])
    .map((k) => ({ k, v1: tally(rowsOf({ set: 'holdout', p: 'v1' }), k), v2: tally(rowsOf({ set: 'holdout', p: 'v2' }), k) }))
    .filter((t) => t.v1.total > 0),
  /** True if any held-out row reached the bar. */
  heldBarMet: rowsOf({ set: 'holdout' }).some((r) => r.meets_85_bar),
  noteOtherData: { opus: otherData(opus), sonnet: otherData(sonnet) },
  leaks: sum(HEADLINE.rows.map((r) => r.leak_failures)),
  noteLeaks: sum(HEADLINE.rows.map((r) => r.consultant_note?.other_account_data_used ?? 0)),
};

/** Notes that used the other account's data, or null when the prompt has no note. */
export const noteLeaks = (r: HeadlineRow) => r.consultant_note?.other_account_data_used ?? null;
/** Accounts in a set whose input carries the other account's file. */
export const leakAccounts = (set: SetName) => setAccounts(set).filter((a) => KEY.accounts[a.id].leak_test).length;

// ---- graded outputs, loaded lazily ----
let resultsPromise: Promise<Result[]> | null = null;
let resultsCache: Result[] | null = null;
export function loadResults(): Promise<Result[]> {
  resultsPromise ??= import('../../data/results.json').then((m) => {
    resultsCache = (m.default as unknown as { results: Result[] }).results;
    return resultsCache;
  });
  return resultsPromise;
}
export function useResults(): Result[] | null {
  const [r, setR] = useState<Result[] | null>(resultsCache);
  useEffect(() => {
    let live = true;
    if (!r) loadResults().then((x) => live && setR(x));
    return () => {
      live = false;
    };
  }, [r]);
  return r;
}

const inputs = import.meta.glob('../../data/inputs/*.txt', { query: '?raw', import: 'default' });
export function loadInput(accountId: string): Promise<string> {
  const loader = inputs[`../../data/inputs/${accountId}.txt`];
  return loader ? (loader() as Promise<string>) : Promise.resolve('');
}
