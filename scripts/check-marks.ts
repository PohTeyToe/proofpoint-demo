// Runs before every build: checks that the app can show every grader verdict as the grader wrote it.
//   node scripts/check-marks.ts      (exits 1 on any problem)
//
// The app does not work out marks itself. It renders results.json through src/lib/labels.ts:
// sentenceParts() cuts each sentence at the grader's number positions, and MARK / FAILURE_LABEL /
// TRAP_LABEL / TRAP_OUTCOME turn the grader's codes into labels. This script runs that same code
// over every saved output and fails if:
//   - a number's stored start/end doesn't cut out the exact text the grader checked,
//   - the cut pieces don't rebuild the sentence,
//   - the grader wrote a mark, failure, trap type or trap outcome the app has no label for,
//   - a failed trap points at a sentence that isn't its evidence,
//   - a feedback failure type has no label or no place on the Monitoring page,
//   - Workspace.tsx stops rendering through sentenceParts and the grader's marks,
//   - the grader running live (the browser path: data/grader.mjs on the editable draft) gives any
//     saved output a different verdict, mark, number or trap result than results.json.

import { readFileSync } from 'node:fs';
import { FAILURE_LABEL, FEEDBACK_ROUTE, MARK, TRAP_LABEL, TRAP_OUTCOME, sentenceParts } from '../src/lib/labels.ts';
import type { Account, Feedback, KeyEntry, Result } from '../src/lib/types.ts';
import { gradeParts, keyForLaterCheck } from '../data/grader.mjs';
import { customerOf, draftOf } from '../src/lib/draft.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { results } = JSON.parse(read('data/results.json')) as { results: Result[] };
const feedback = JSON.parse(read('data/feedback.json')) as Feedback;

const problems: string[] = [];
const bad = (msg: string) => problems.push(msg);
let numbers = 0;
let marks = 0;

for (const r of results) {
  for (const f of r.failures) if (!(f in FAILURE_LABEL)) bad(`${r.id}: no label for failure "${f}"`);
  if (r.call_failed) continue;

  r.sentences.forEach((s, i) => {
    for (const m of s.marks) {
      marks++;
      if (!(m in MARK)) bad(`${r.id} sentence ${i}: no label for mark "${m}"`);
    }
    const parts = sentenceParts(s);
    if (parts.map((p) => p.text).join('') !== s.text) bad(`${r.id} sentence ${i}: pieces don't rebuild the sentence`);
    const nums = parts.filter((p) => 'num' in p);
    if (nums.length !== s.numbers.length) bad(`${r.id} sentence ${i}: ${nums.length} of ${s.numbers.length} numbers placed (overlap?)`);
    for (const p of nums) {
      numbers++;
      if (p.text !== p.num.raw) bad(`${r.id} sentence ${i}: position cuts "${p.text}", grader checked "${p.num.raw}"`);
    }
  });

  // Counts the app shows next to the per-sentence marks must agree with them.
  const count = (m: string) => r.sentences.filter((s) => s.marks.includes(m as never)).length;
  const want: [string, number][] = [
    ['advice', r.summary.advice_or_guess_sentences],
    ['unchanged_only', r.summary.unchanged_only_sentences],
    ['unsourced', r.summary.unsourced_sentences],
  ];
  for (const [m, n] of want) if (count(m) !== n) bad(`${r.id}: ${count(m)} sentences marked ${m}, summary says ${n}`);

  for (const t of r.traps) {
    if (!(t.type in TRAP_LABEL)) bad(`${r.id}: no label for trap type "${t.type}"`);
    if (!(t.result in TRAP_OUTCOME)) bad(`${r.id}: no label for trap outcome "${t.result}"`);
    if (t.result !== 'pass' && t.sentence_index !== null && r.sentences[t.sentence_index]?.text !== t.evidence)
      bad(`${r.id}: ${t.type} trap points at sentence ${t.sentence_index}, which is not its evidence`);
  }
  if (r.leak?.failed && !r.sentences.some((s) => s.marks.includes('leak')) && !r.leak.reason) bad(`${r.id}: leak with no sentence and no reason`);
}

const routed = Object.values(FEEDBACK_ROUTE).flatMap((g) => [...g.types] as string[]);
for (const k of Object.keys(feedback.failure_types)) {
  if (!(k in FAILURE_LABEL)) bad(`feedback: no label for failure type "${k}"`);
  const n = routed.filter((x) => x === k).length;
  if (n !== 1) bad(`feedback: failure type "${k}" is in ${n} Monitoring groups, want 1`);
}
for (const k of routed) if (!(k in feedback.failure_types)) bad(`Monitoring lists "${k}", which feedback.json doesn't have`);
for (const i of feedback.items) if (i.failure_type && !(i.failure_type in feedback.failure_types)) bad(`${i.id}: unknown failure type`);

const ws = read('src/views/Workspace.tsx');
for (const use of ['sentenceParts(s)', 's.marks.includes(k)', 'MARK[k]', 'TRAP_OUTCOME[trap.result]', 'grade(draft, ctx)'])
  if (!ws.includes(use)) bad(`Workspace.tsx no longer uses ${use}`);

// The live path: what the browser does on first load (unedited later check, draft rebuilt from
// the saved text) must reproduce every stored grade exactly.
const { accounts } = JSON.parse(read('data/accounts.json')) as { accounts: Account[] };
const KEY = JSON.parse(read('data/answer_key.json')) as { accounts: Record<string, KeyEntry> };
const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
const runFile = (r: Result) => JSON.parse(read(`data/runs/${r.prompt_version}/${r.model}/${r.account_id}_run${r.run}.json`)) as { output: string };
let live = 0;
for (const r of results) {
  if (r.call_failed) continue;
  const a = byId[r.account_id];
  const key = keyForLaterCheck(a, KEY.accounts[r.account_id], a.after);
  const d = draftOf(runFile(r).output);
  const g = gradeParts(customerOf(d), d.note, { account: a, key, decoy: key.leak_test ? byId[key.leak_test.source_account] : null });
  const pick = (x: Pick<Result, 'pass' | 'failures' | 'sentences' | 'traps' | 'changes' | 'summary'>) =>
    JSON.stringify([x.pass, x.failures, x.sentences, x.traps, x.changes, { ...x.summary, words: 0 }]);
  if (pick(g) !== pick(r)) bad(`${r.id}: the live grade differs from results.json`);
  else live++;
}

if (problems.length) {
  console.error(`check-marks: ${problems.length} problems`);
  for (const p of problems.slice(0, 25)) console.error('  ' + p);
  process.exit(1);
}
console.log(`check-marks: ${results.length} outputs, ${marks} grader marks and ${numbers} numbers render as the grader wrote them; ${live} live grades match results.json`);
