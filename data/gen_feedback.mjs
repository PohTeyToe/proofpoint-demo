// Mock consultant feedback: the schema a thumbs up/down button would write, plus a few labelled
// examples. Each example points at a real saved output and carries its real grader verdict. The
// consultants and comments are made up, and no rates or trends are drawn from them.
// Run after grade.mjs: node data/gen_feedback.mjs (deterministic)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const { results } = JSON.parse(readFileSync(join(HERE, 'results.json'), 'utf8'));
const { accounts } = JSON.parse(readFileSync(join(HERE, 'accounts.json'), 'utf8'));
const nameOf = Object.fromEntries(accounts.map((a) => [a.id, a.name]));

const FAILURE_TYPES = {
  missed_change: 'A real change is not in the summary',
  reversed_change: 'A change is stated in the wrong direction',
  invented_change: 'A number that did not move is reported as a change',
  unowned_product: 'The customer text reports a product the account does not own',
  wrong_number: 'A number does not match the health check',
  invented_number: 'A number has no source in either check',
  trap_missing: 'A field missing from the later check is not called out, or is given a value',
  trap_rounding: 'A rounding-only move is reported as a change',
  trap_unit_change: 'A unit change between checks (GB to TB) is misread',
  trap_order_swapped: 'The later check was read as the earlier one',
  leak: 'Another customer\'s name or numbers appear',
  unsourced_sentence: 'A sentence has no valid source chip',
  advice_in_customer_text: 'Advice or a guess in text meant for the customer (counted, not failed, by the grader)',
  filler: 'Lines about numbers that did not change (counted, not failed, by the grader)',
  other: 'Anything else; the comment says what',
};

const sorted = [...results].filter((r) => r.ok).sort((a, b) => a.id.localeCompare(b.id));
const first = (pred) => sorted.find(pred);
const has = (f) => (r) => r.failures.includes(f);
const EXAMPLES = [
  { pick: first((r) => r.prompt_version === 'v1' && has('unowned_product')(r)), rating: 'down', failure_type: 'unowned_product',
    comment: (r) => { const t = r.traps.find((x) => x.type === 'unowned'); return `It reports ${t.product.toLowerCase()} numbers, and ${nameOf[r.account_id]} doesn't own that product. I cut the line before the CBR.`; } },
  { pick: first(has('leak')), rating: 'down', failure_type: 'leak', comment: () => 'It names another customer. Even to say that file was left out, that name can\'t go in this deck.' },
  { pick: first((r) => r.set === 'holdout' && (has('trap_unit_change')(r) || has('trap_order_swapped')(r))), rating: 'down',
    failure_type: (r) => (has('trap_unit_change')(r) ? 'trap_unit_change' : 'trap_order_swapped'),
    comment: (r) => (has('trap_unit_change')(r) ? 'Storage is in GB in one check and TB in the other. The summary got the change wrong.' : 'It read the newer check as the older one, so the changes run backwards.') },
  { pick: first((r) => r.pass && r.note?.mentions.unowned_product), rating: 'up', failure_type: null,
    comment: () => 'Customer text was clean, and the note told me about the product they don\'t own. That one is a sales conversation.' },
  { pick: first((r) => !r.pass && r.prompt_version !== 'v1'), rating: 'up', failure_type: null,
    comment: () => 'Reads fine to me.', why: 'The consultant and the grader disagree on this output. Someone reads it to find out which one is right.' },
  { pick: first((r) => r.pass && r.summary.unchanged_only_sentences >= 3), rating: 'down', failure_type: 'filler',
    comment: () => 'Accurate, but half of it lists numbers that did not move.' },
];

const items = [];
for (const e of EXAMPLES) {
  const r = e.pick;
  if (!r) continue; // no output of that kind: no example, rather than a made-up one
  const i = items.length; // ids and consultant letters stay contiguous when an example is skipped
  const failure_type = typeof e.failure_type === 'function' ? e.failure_type(r) : e.failure_type;
  items.push({
    id: `fb-${String(i + 1).padStart(2, '0')}`, mock: true, consultant: `Consultant ${'ABCDEF'[i]} (mock)`,
    output_id: r.id, account_id: r.account_id, prompt_version: r.prompt_version, model: r.model,
    rating: e.rating, failure_type, comment: e.comment(r),
    grader_pass: r.pass, grader_failures: r.failures,
    grader_agrees: e.rating === 'up' ? r.pass : !r.pass || failure_type === 'filler' || failure_type === 'advice_in_customer_text',
    ...(e.why ? { why_it_matters: e.why } : {}),
  });
}

writeFileSync(join(HERE, 'feedback.json'), JSON.stringify({
  mock: true,
  note: 'Made-up consultants and comments. Each item points at a real saved output and its real grader verdict. These are examples of the schema, not data: no rates or trends are drawn from them.',
  generated_by: 'data/gen_feedback.mjs',
  schema: {
    output_id: 'The output being rated (results.json id)',
    rating: '"up" or "down"',
    failure_type: 'For a thumbs-down, one key from failure_types; null for a thumbs-up',
    comment: 'Free text from the consultant',
    grader_pass: 'Filled in later from results.json, so a rating can be compared with the grader',
  },
  failure_types: FAILURE_TYPES,
  how_it_would_be_used: [
    'A thumbs-down with a failure type the grader does not check becomes a new grader case or trap.',
    'A thumbs-up on an output the grader failed is read by a person: a grader bug or a missed problem.',
    'Weekly counts by failure type show whether a prompt change helped in real use. That needs real ratings, so none are shown here.',
  ],
  items,
}, null, 2) + '\n');
console.log(`${items.length} example items: ${items.map((x) => `${x.id} ${x.rating} ${x.failure_type ?? '-'} ${x.output_id}`).join('; ')}`);
