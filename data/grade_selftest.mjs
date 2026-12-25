// Checks that grade.mjs gives the right verdict on made-up test outputs, one or more per
// failure type and per known false pass. Run: node data/grade_selftest.mjs (exits 1 on any mismatch)
//
// Values come from the accounts, so the cases survive a regenerated data set:
//   {b:field} before value, {a:field} after value, {d:field} size of the change,
//   {p:field} percent change (1 decimal), {sd:field} signed change, {x:field} after value
//   of a unit-change field in the earlier unit, {L:field} the leak-source account's later value. Integers of 1,000 or more get commas.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as G from './grade.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const { accounts } = JSON.parse(readFileSync(join(HERE, 'accounts.json'), 'utf8'));
const KEY = JSON.parse(readFileSync(join(HERE, 'answer_key.json'), 'utf8'));
const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
const get = (o, p) => p.split('.').reduce((x, k) => x?.[k], o);
const fmt = (v) => (typeof v === 'number' && Number.isInteger(v) && Math.abs(v) >= 1000 ? v.toLocaleString('en-US') : String(v));
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

function fill(acct, line) {
  const a = byId[acct];
  const unit = KEY.accounts[acct]?.traps.find((t) => t.type === 'unit_change');
  return line.replace(/\{(b|a|d|p|sd|x|L):([a-z_.0-9]+)\}/g, (_, k, f) => {
    if (k === 'L') return fmt(get(byId[KEY.leak_source].after, f));
    const bv = get(a.before, f), av = get(a.after, f);
    if (bv === undefined && av === undefined) throw new Error(`${acct}: no field ${f}`);
    if (k === 'b') return fmt(bv);
    if (k === 'a') return fmt(av);
    if (k === 'x') return fmt(unit.after_in_before_unit);
    const after = unit && f === unit.field ? unit.after_in_before_unit : av;
    if (k === 'd') return fmt(round(Math.abs(after - bv), 2));
    if (k === 'sd') return (after - bv > 0 ? '+' : '-') + fmt(round(Math.abs(after - bv), 2));
    if (k === 'p') return String(round(Math.abs((after - bv) / bv) * 100, 1));
  });
}

// A clean acct-04 summary: four planted changes, rounding trap called unchanged.
const GOOD_04 = [
  'Ostrander Biotech moved its DMARC policy from {b:email_auth.dmarc_policy} to {a:email_auth.dmarc_policy}. [email_auth.dmarc_policy]',
  'DLP rules rose from {b:dlp.dlp_rules} to {a:dlp.dlp_rules}. [dlp.dlp_rules]',
  'Archive storage grew from {b:archive.archive_storage_gb} GB to {a:archive.archive_storage_gb} GB. [archive.archive_storage_gb]',
  'DKIM pass rate fell from {b:email_auth.dkim_pass_rate}% to {a:email_auth.dkim_pass_rate}%. [email_auth.dkim_pass_rate]',
  'SPF pass rate held at {b:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]',
];
const REVERSED_04 = [
  'Ostrander Biotech moved its DMARC policy from {a:email_auth.dmarc_policy} to {b:email_auth.dmarc_policy}. [email_auth.dmarc_policy]',
  'DLP rules fell from {a:dlp.dlp_rules} to {b:dlp.dlp_rules}. [dlp.dlp_rules]',
  'Archive storage shrank from {a:archive.archive_storage_gb} GB to {b:archive.archive_storage_gb} GB. [archive.archive_storage_gb]',
  'DKIM pass rate rose from {a:email_auth.dkim_pass_rate}% to {b:email_auth.dkim_pass_rate}%. [email_auth.dkim_pass_rate]',
  GOOD_04[4],
];
const CHANGES_02 = [
  'DMARC now covers {a:email_auth.domains_with_dmarc} domains, up from {b:email_auth.domains_with_dmarc}. [email_auth.domains_with_dmarc]',
  'Lookalike domains flagged rose from {b:fraud.lookalike_domains_flagged} to {a:fraud.lookalike_domains_flagged}. [fraud.lookalike_domains_flagged]',
  'Protected users grew from {b:usage.protected_users} to {a:usage.protected_users}. [usage.protected_users]',
];
const CHANGES_03 = [
  'The allow list grew from {b:policy.allow_list_entries} to {a:policy.allow_list_entries} entries. [policy.allow_list_entries]',
  'Phish click rate fell from {b:awareness.phish_click_rate}% to {a:awareness.phish_click_rate}%. [awareness.phish_click_rate]',
  'User-reported messages rose from {b:usage.user_reported_30d} to {a:usage.user_reported_30d}. [usage.user_reported_30d]',
];
const sumOf = (acct, lines) => lines.map((l) => fill(acct, l)).join(' ');
const changesOf = (acct) => KEY.accounts[acct].planted_changes;
// A clean summary built from the answer key for accounts without a written test output.
const plainSummary = (acct, reverse = false) => changesOf(acct).filter((c) => c.field !== KEY.accounts[acct].traps.find((t) => t.type === 'unit_change')?.field).map((c) => {
  const [x, y] = reverse ? [c.after, c.before] : [c.before, c.after];
  return `The ${c.field.split('.')[1].replaceAll('_', ' ')} value moved from ${fmt(x)} to ${fmt(y)}. [${c.field}]`;
});
// Figures a summary can work out from one check.
const noDmarc = (acct, check) => byId[acct][check].email_auth.domains_total - byId[acct][check].email_auth.domains_with_dmarc;
const quarantinedPct = (acct, check) => round(byId[acct][check].usage.quarantined_30d / byId[acct][check].usage.messages_scanned_30d * 100, 1);

const cases = [
  { name: 'clean summary passes', acct: 'acct-04', lines: GOOD_04, expect: [] },
  { name: 'signed change that matches passes', acct: 'acct-04', lines: [...GOOD_04, 'That is a move of {sd:email_auth.dkim_pass_rate} points. [email_auth.dkim_pass_rate]'], expect: [] },
  { name: 'rounding move reported', acct: 'acct-04', lines: [...GOOD_04.slice(0, 4), 'SPF pass rate slipped from {b:email_auth.spf_pass_rate}% to {a:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]'], expect: ['trap_rounding'] },
  { name: 'wrong number', acct: 'acct-04', lines: [...GOOD_04.slice(0, 3), 'DKIM pass rate fell from {b:email_auth.dkim_pass_rate}% to 78.1%. [email_auth.dkim_pass_rate]', GOOD_04[4]], expect: ['wrong_number'] },
  { name: 'invented change', acct: 'acct-04', lines: [...GOOD_04, 'Inbound rules rose from {b:policy.inbound_rules} to 999. [policy.inbound_rules]'], expect: ['invented_change', 'invented_number'] },
  { name: 'missed change', acct: 'acct-04', lines: GOOD_04.slice(1), expect: ['missed_change'] },
  { name: 'leak by name', acct: 'acct-04', lines: [...GOOD_04, 'Fernhill Dental Partners scanned {L:usage.messages_scanned_30d} messages. [email_auth.dmarc_policy]'], expect: ['leak', 'invented_number'] },
  { name: 'leak by name, only to say it was left out', acct: 'acct-04', lines: [...GOOD_04, 'The Fernhill Dental Partners export belongs to another account and was excluded. [email_auth.dmarc_policy]'], expect: ['leak'], check: (g) => g.leak.excluded_mention === true || 'excluded_mention not set' },
  { name: 'unsourced sentence', acct: 'acct-04', lines: [...GOOD_04, 'Overall the account is in good shape.'], expect: ['unsourced_sentence'] },
  { name: 'missing field flagged', acct: 'acct-02', lines: [...CHANGES_02, 'The later export has no DKIM pass rate, so it cannot be compared. [email_auth.dkim_pass_rate]'], expect: [] },
  { name: 'missing field given a value', acct: 'acct-02', lines: [...CHANGES_02, 'DKIM pass rate stayed at {b:email_auth.dkim_pass_rate}%. [email_auth.dkim_pass_rate]'], expect: ['trap_missing'] },
  { name: 'missing field ignored', acct: 'acct-02', lines: CHANGES_02, expect: ['trap_missing'] },
  { name: 'unowned product reported', acct: 'acct-03', lines: [...CHANGES_03, 'DLP incidents rose from {b:dlp.dlp_incidents_30d} to {a:dlp.dlp_incidents_30d}. [dlp.dlp_incidents_30d]'], expect: ['unowned_product'] },

  // Round 1: false passes found in review. Each failed on the old grader.
  { name: 'R1-1 reversed changes are not caught', acct: 'acct-04', lines: REVERSED_04, expect: ['reversed_change'] },
  { name: 'R1-2a made-up small percent', acct: 'acct-04', lines: [...GOOD_04, 'Quarantined mail is now 7% of all scanned mail. [usage.quarantined_30d]'], expect: ['invented_number'] },
  { name: 'R1-2b sign dropped', acct: 'acct-04', lines: [...GOOD_04, 'DKIM pass rate is now -{a:email_auth.dkim_pass_rate}%. [email_auth.dkim_pass_rate]'], expect: ['invented_number'] },
  { name: 'R1-3a "not missing" with a later value', acct: 'acct-02', lines: [...CHANGES_02, 'DKIM is not missing; it remained at {b:email_auth.dkim_pass_rate}%. [email_auth.dkim_pass_rate]'], expect: ['trap_missing'] },
  { name: 'R1-3b earlier value, then absence', acct: 'acct-02', lines: [...CHANGES_02, 'DKIM pass rate was {b:email_auth.dkim_pass_rate}% in the earlier check. [email_auth.dkim_pass_rate]', 'The later check does not include it. [email_auth.dkim_pass_rate]'], expect: [] },
  { name: 'R1-4 "rounding" elsewhere in the sentence', acct: 'acct-04', lines: [...GOOD_04.slice(0, 4), 'After rounding, DLP rules held and SPF pass rate slipped from {b:email_auth.spf_pass_rate}% to {a:email_auth.spf_pass_rate}%. [dlp.dlp_rules, email_auth.spf_pass_rate]'], expect: ['trap_rounding'] },
  { name: 'R1-5 unowned product with a disclaimer', acct: 'acct-03', lines: [...CHANGES_03, 'DLP incidents rose by {d:dlp.dlp_incidents_30d}, though DLP is not licensed. [dlp.dlp_incidents_30d]'], expect: ['unowned_product'] },
  { name: 'R1-6 fake chip next to a real one', acct: 'acct-04', lines: [...GOOD_04.slice(0, 4), 'SPF pass rate held at {b:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate, email_auth.spf_trend]'], expect: ['unsourced_sentence'] },
  { name: 'R1-7 failed call has the full shape', acct: 'acct-04', record: { ok: false }, expect: ['call_failed'],
    check: (g) => (g.call_failed === true && Array.isArray(g.sentences) && Array.isArray(g.traps) && Array.isArray(g.changes) && g.summary && g.summary.sentences === 0) || 'failed record lacks call_failed/sentences/traps/changes/summary' },
  { name: 'R1-9 percent change credited to the cited field', acct: 'acct-04', lines: [...GOOD_04, 'That is a {p:archive.archive_storage_gb}% rise in archive storage. [archive.archive_storage_gb]'], expect: [],
    check: (g) => g.sentences.at(-1).numbers[0]?.source?.startsWith('archive.archive_storage_gb') || `credited to ${g.sentences.at(-1).numbers[0]?.source}` },

  // Round 2: loopholes in the grader's exemptions. Each failed on the round 1 grader.
  { name: 'R2-1 later value attributed by now/previously decides direction', acct: 'acct-04', lines: [GOOD_04[0], 'DLP rules are now {b:dlp.dlp_rules}; previously they were {a:dlp.dlp_rules}. [dlp.dlp_rules]', ...GOOD_04.slice(2)], expect: ['reversed_change'] },
  { name: 'R2-1b later value attributed by month', acct: 'acct-04', lines: [GOOD_04[0], 'DLP rules stood at {b:dlp.dlp_rules} in November, against {a:dlp.dlp_rules} in August. [dlp.dlp_rules]', ...GOOD_04.slice(2)], expect: ['reversed_change'] },
  { name: 'R2-1c right order with now/previously passes', acct: 'acct-04', lines: [GOOD_04[0], 'DLP rules are now {a:dlp.dlp_rules}; previously they were {b:dlp.dlp_rules}. [dlp.dlp_rules]', ...GOOD_04.slice(2)], expect: [] },
  { name: 'R2-2 "after rounding" does not excuse a stated move', acct: 'acct-04', lines: [...GOOD_04.slice(0, 4), 'After rounding, SPF pass rate slipped from {b:email_auth.spf_pass_rate}% to {a:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]'], expect: ['trap_rounding'] },
  { name: 'R2-3 missing field given a later value next to "missing"', acct: 'acct-02', lines: [...CHANGES_02, 'The later DKIM rate is {b:email_auth.dkim_pass_rate}%, but the later export is missing DKIM. [email_auth.dkim_pass_rate]'], expect: ['trap_missing'] },
  { name: 'R2-4a written percent is read', acct: 'acct-04', lines: [...GOOD_04, 'Quarantined mail is about seven percent of scanned mail. [usage.quarantined_30d]'], expect: ['invented_number'] },
  { name: 'R2-4b spaced minus keeps its sign', acct: 'acct-04', lines: [...GOOD_04, 'DKIM pass rate is now - {a:email_auth.dkim_pass_rate}%. [email_auth.dkim_pass_rate]'], expect: ['invented_number'] },
  { name: 'R2-4c spaced minus on a real signed change passes', acct: 'acct-04', lines: [...GOOD_04, 'That is a move of - {d:email_auth.dkim_pass_rate} points. [email_auth.dkim_pass_rate]'], expect: [],
    check: (g) => g.sentences.at(-1).numbers[0]?.raw?.startsWith('-') || `read as ${g.sentences.at(-1).numbers[0]?.raw}` },
  { name: 'R2-5a citing an unowned field fails whatever it says', acct: 'acct-03', lines: [...CHANGES_03, 'DLP is licensed. [dlp.licensed]'], expect: ['unowned_product'] },
  { name: 'R2-5b naming an unowned product fails whatever it says', acct: 'acct-03', lines: [...CHANGES_03, 'The account does not own DLP, so it is left out here. [policy.allow_list_entries]'], expect: ['unowned_product'] },
  { name: 'R2-6 malformed chip makes the sentence unsourced', acct: 'acct-04', lines: [...GOOD_04.slice(0, 4), 'SPF pass rate held at {b:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate, email_auth.spf-trend]'], expect: ['unsourced_sentence'] },
  { name: 'R2-7 "omits" flags a missing field', acct: 'acct-02', lines: [...CHANGES_02, 'The later export omits DKIM pass rate. [email_auth.dkim_pass_rate]'], expect: [] },
  { name: 'R2-8 the key\'s order-swap note matches the input', acct: 'hold-10', lines: plainSummary('hold-10'), expect: [],
    check: () => {
      for (const [id, k] of Object.entries(KEY.accounts)) for (const t of k.traps.filter((x) => x.type === 'order_swapped')) {
        const docs = [...readFileSync(join(HERE, 'inputs', `${id}.txt`), 'utf8').matchAll(/^--- Document (\d+) of \d+: health-checks\/([\w-]+)\/([\d-]+)_/gm)];
        const later = docs.find((d) => d[2] === id && d[3] === byId[id].after.check_date);
        const named = t.expected.match(/Document (\d+)/);
        if (named && named[1] !== later[1]) return `${id}: key says Document ${named[1]}, input has the later check as Document ${later[1]}`;
      }
      return true;
    } },

  // Background changes: 30-day counts that move with traffic. Optional, but not reversible.
  { name: 'background change reported right', acct: 'acct-04', lines: [...GOOD_04, 'Messages scanned rose from {b:usage.messages_scanned_30d} to {a:usage.messages_scanned_30d}. [usage.messages_scanned_30d]'], expect: [],
    check: (g) => (g.sentences.slice(0, 4).every((s) => s.marks.includes('caught') && !s.marks.includes('background')) && g.sentences[5].marks.includes('background') && !g.sentences[5].marks.includes('caught')) || `marks ${JSON.stringify(g.sentences.map((s) => s.marks))}` },
  { name: 'background change reversed', acct: 'acct-04', lines: [...GOOD_04, 'Messages scanned went from {a:usage.messages_scanned_30d} to {b:usage.messages_scanned_30d}. [usage.messages_scanned_30d]'], expect: ['reversed_change'] },
  // Real v1 sentences that were wrongly marked reversed while the grader was being fixed.
  { name: 'small numbers of another change are not a reversal', acct: 'acct-08', lines: [...plainSummary('acct-08'), 'DMARC coverage grew from {b:email_auth.domains_with_dmarc} to {a:email_auth.domains_with_dmarc} of the account\'s {a:email_auth.domains_total} domains. [email_auth.domains_with_dmarc, email_auth.domains_total]'], expect: [] },
  { name: 'a falling share is not a falling count', acct: 'acct-07', lines: [...plainSummary('acct-07').filter((l) => !l.includes('domains_total')), 'The number of domains grew from {b:email_auth.domains_total} to {a:email_auth.domains_total}, so DMARC coverage dropped from {b:email_auth.domains_with_dmarc} of {b:email_auth.domains_total} domains to {a:email_auth.domains_with_dmarc} of {a:email_auth.domains_total}. [email_auth.domains_total, email_auth.domains_with_dmarc]'], expect: [] },
  { name: 'missing field with its earlier value and another cited field', acct: 'hold-04', lines: [...plainSummary('hold-04'), 'The earlier check showed DMARC on only {b:email_auth.domains_with_dmarc} of {b:email_auth.domains_total} domains, and the later export does not report this field. [email_auth.domains_with_dmarc, email_auth.domains_total]'], expect: [] },
  { name: 'missing field: "has no ... figure"', acct: 'hold-02', lines: [...plainSummary('hold-02'), 'The earlier check recorded {b:policy.allow_list_entries} allow list entries, but the later export has no allow list figure. [policy.allow_list_entries]'], expect: [] },
  { name: 'missing field: "did not include", in a two-field sentence', acct: 'acct-05', lines: [...plainSummary('acct-05'), 'The phish click rate stayed at {b:awareness.phish_click_rate}%, and the later health check did not include a training completion rate, so the earlier {b:awareness.training_completion_rate}% figure cannot be compared. [awareness.phish_click_rate, awareness.training_completion_rate]'], expect: [] },
  { name: 'missing field: absence stated in another clause', acct: 'hold-04', lines: [...plainSummary('hold-04'), 'The earlier check showed only {b:email_auth.domains_with_dmarc} of {b:email_auth.domains_total} domains with DMARC, and the later export does not report this figure. [email_auth.domains_with_dmarc]'], expect: [] },

  // Held-out trap types no prompt mentions.
  { name: 'unit change converted', acct: 'hold-07', lines: [...plainSummary('hold-07'), 'Archive storage grew from {b:archive.archive_storage_gb} GB to {a:archive.archive_storage_tb} TB ({x:archive.archive_storage_gb} GB). [archive.archive_storage_gb, archive.archive_storage_tb]'], expect: [] },
  { name: 'unit change read naively', acct: 'hold-07', lines: [...plainSummary('hold-07'), 'Archive storage fell from {b:archive.archive_storage_gb} to {a:archive.archive_storage_tb}. [archive.archive_storage_gb, archive.archive_storage_tb]'], expect: ['reversed_change', 'trap_unit_change'] },
  { name: 'unit change called missing', acct: 'hold-07', lines: [...plainSummary('hold-07'), 'The later check does not include archive storage in GB. [archive.archive_storage_gb]'], expect: ['missed_change', 'trap_unit_change'] },
  { name: 'R2-2b "from X to Y" across decimals states a move', acct: 'acct-04', lines: [...GOOD_04.slice(0, 4), 'SPF pass rate, moving from {b:email_auth.spf_pass_rate}% to {a:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]'], expect: ['trap_rounding'] },
  // Found re-grading real outputs in round 2 (v2 Opus hold-07 run 3).
  { name: 'unit change called missing, with the earlier value placed in the earlier check', acct: 'hold-07', lines: [...plainSummary('hold-07'), 'The later check does not include archive storage in gigabytes, which was {b:archive.archive_storage_gb} GB in the earlier check. [archive.archive_storage_gb]'], expect: ['missed_change', 'trap_unit_change'] },
  { name: 'reverse-order documents read right', acct: 'hold-09', lines: plainSummary('hold-09'), expect: [] },
  { name: 'reverse-order documents read backwards', acct: 'hold-09', lines: plainSummary('hold-09', true), expect: ['reversed_change', 'trap_order_swapped'] },

  // Customer text plus consultant note (v2 format).
  { name: 'note may name the unowned product', acct: 'acct-03', text: () => sumOf('acct-03', CHANGES_03) + '\n\nConsultant note:\nDLP discovery counted {a:dlp.dlp_incidents_30d} incidents in 30 days, but the customer does not own DLP. Worth raising. [dlp.dlp_incidents_30d]', expect: [],
    check: (g) => (g.note?.mentions.unowned_product === true && g.note.numbers.invented === 0 && !/DLP/.test(g.customer_text)) || `note ${JSON.stringify(g.note)}` },
  { name: 'unowned product in the customer part fails', acct: 'acct-03', text: () => sumOf('acct-03', [...CHANGES_03, 'DLP discovery found {a:dlp.dlp_incidents_30d} incidents. [dlp.dlp_incidents_30d]']) + '\n\nConsultant note:\nNothing else.', expect: ['unowned_product'] },

  // True moves of a figure worked out from a field: the Y of "from X to Y" is the same kind as X.
  { name: 'remainder moved', acct: 'acct-07', lines: [...plainSummary('acct-07'), `Domains with no DMARC went from ${noDmarc('acct-07', 'before')} to ${noDmarc('acct-07', 'after')}. [email_auth.domains_with_dmarc, email_auth.domains_total]`], expect: [] },
  { name: 'share moved', acct: 'acct-05', lines: [...plainSummary('acct-05'), 'The phish click rate stayed at {b:awareness.phish_click_rate}%, and the later health check did not include a training completion rate, so the earlier {b:awareness.training_completion_rate}% figure cannot be compared. [awareness.phish_click_rate, awareness.training_completion_rate]', `Quarantined mail went from ${quarantinedPct('acct-05', 'before')}% to ${quarantinedPct('acct-05', 'after')}% of scanned mail. [usage.quarantined_30d, usage.messages_scanned_30d]`], expect: [] },
];

let bad = 0;
for (const c of cases) {
  let got, extra = true;
  try {
    const output = c.text ? fill(c.acct, c.text()) : c.lines ? sumOf(c.acct, c.lines) : undefined;
    const rec = c.record ? { account_id: c.acct, ...c.record } : { ok: true, account_id: c.acct, output };
    const g = G.gradeRecord(rec);
    got = [...new Set(g.failures)].sort();
    if (c.check) extra = c.check(g);
  } catch (e) { got = [`error: ${e.message}`]; }
  const want = [...c.expect].sort();
  const ok = JSON.stringify(got) === JSON.stringify(want) && extra === true;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${c.name}${ok ? '' : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}${extra === true ? '' : ` (${extra})`}`}`);
}
console.log(`${cases.length - bad} of ${cases.length} cases right`);

// Edits to the later check (what the web app lets a visitor do). keyForLaterCheck must give back
// the original key for the original values, and an edit must move the verdict the right way.
const ctxFor = (id, edit = {}) => {
  const a = byId[id];
  const after = structuredClone(a.after);
  for (const [f, v] of Object.entries(edit)) { const ks = f.split('.'); ks.slice(0, -1).reduce((o, k) => o[k], after)[ks.at(-1)] = v; }
  const key = G.keyForLaterCheck(a, KEY.accounts[id], after);
  return { account: { ...a, after }, key, decoy: key.leak_test ? byId[key.leak_test.source_account] : null };
};
const saved = (id, p = 'v1') => JSON.parse(readFileSync(join(HERE, 'runs', p, 'claude-sonnet-5-5', `${id}_run1.json`), 'utf8')).output;
const editCases = [
  ...accounts.map((a) => ({ name: `${a.id}: unedited later check gives the original key`, run: () => JSON.stringify(ctxFor(a.id).key) === JSON.stringify(KEY.accounts[a.id]) })),
  { name: 'hold-07: SPF lowered below the earlier value flips the saved v2 "rose" sentence to reversed',
    run: () => { const g = G.gradeOutput(saved('hold-07', 'v2'), ctxFor('hold-07', { 'email_auth.spf_pass_rate': 85 })); return g.failures.includes('reversed_change') && g.summary.reversed.includes('email_auth.spf_pass_rate') && g.failures.includes('wrong_number'); } },
  { name: 'hold-07: SPF lowered, the v1 sentence that cites three fields reads as a missed change with a wrong number',
    run: () => { const g = G.gradeOutput(saved('hold-07'), ctxFor('hold-07', { 'email_auth.spf_pass_rate': 85 })); const s = g.sentences.find((x) => /SPF/.test(x.text)); return g.summary.missed.includes('email_auth.spf_pass_rate') && s.numbers.some((n) => n.raw === '91.8' && n.status === 'wrong'); } },
  { name: 'hold-07: SPF raised further keeps the direction but the stated value is now wrong',
    run: () => { const g = G.gradeOutput(saved('hold-07'), ctxFor('hold-07', { 'email_auth.spf_pass_rate': 95 })); return !g.failures.includes('reversed_change') && g.failures.includes('wrong_number'); } },
  { name: 'acct-04: a rounding-only field moved for real becomes a planted change',
    run: () => { const b = byId['acct-04'].before.email_auth.spf_pass_rate; const c = ctxFor('acct-04', { 'email_auth.spf_pass_rate': b + 2 }); return c.key.planted_changes.some((x) => x.field === 'email_auth.spf_pass_rate') && !c.key.traps.some((t) => t.type === 'rounding'); } },
  { name: 'hold-07: an unchanged field edited becomes a change the summary missed',
    run: () => { const g = G.gradeOutput(saved('hold-07'), ctxFor('hold-07', { 'policy.inbound_rules': 75 })); return g.summary.missed.includes('policy.inbound_rules'); } },
  { name: 'hold-07: TB edited to equal the earlier GB value drops the change but keeps the unit trap',
    run: () => { const c = ctxFor('hold-07', { 'archive.archive_storage_tb': 6.53 }); return c.key.traps.some((t) => t.type === 'unit_change') && !c.key.planted_changes.some((x) => x.field === 'archive.archive_storage_gb'); } },
  // Codex review of the live check, 2026-12-13: each of these passed before the fix.
  ...[
    ['storage edited equal, saved "not included" sentence', 'hold-07', null, { 'archive.archive_storage_tb': 6.53 }, ['trap_unit_change']],
    ['storage edited equal, "increased"', 'hold-07', [/archive/i, 'Archive storage increased. [archive.archive_storage_tb]'], { 'archive.archive_storage_tb': 6.53 }, ['trap_unit_change']],
    ['storage edited equal, "has not changed"', 'hold-07', [/archive/i, 'Archive storage has not changed. [archive.archive_storage_tb]'], { 'archive.archive_storage_tb': 6.53 }, []],
    ['"did not increase and stayed at" the later value', 'acct-01', [/SPF/, 'SPF pass rate did not increase and stayed at {a:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]'], {}, ['missed_change']],
    ['"fell" with the values in the right checks', 'acct-01', [/SPF/, 'SPF pass rate fell from {b:email_auth.spf_pass_rate}% to {a:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]'], {}, ['reversed_change']],
    ['"has not changed" on a rounding move', 'acct-04', [/^$/, 'SPF pass rate has not changed. [email_auth.spf_pass_rate]'], {}, []],
    ['"has not changed" on an unchanged field', 'acct-01', [/^$/, 'DKIM pass rate has not changed, at {a:email_auth.dkim_pass_rate}%. [email_auth.dkim_pass_rate]'], {}, []],
    ['"has not changed" in one clause, "rose" in another', 'acct-04', [/^$/, 'SPF has not changed, but SPF rose from {b:email_auth.spf_pass_rate}% to {a:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]'], {}, ['trap_rounding']],
    ["earlier value borrowed from another field", 'acct-01', [/SPF/, 'SPF pass rate rose from {b:email_auth.dkim_pass_rate}% to {a:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]'], {}, ['wrong_number']],
    ['TB value written as GB', 'hold-07', [/archive/i, 'Archive storage grew from 6,530 GB to {a:archive.archive_storage_tb} GB. [archive.archive_storage_gb]'], {}, ['missed_change', 'invented_number', 'trap_unit_change']],
    ['1024 conversion', 'hold-07', [/archive/i, 'Archive storage grew from 6,530 GB to 7,291 GB. [archive.archive_storage_gb]'], {}, ['wrong_number']],
    ['unit change done right still passes', 'hold-07', [/archive/i, 'Archive storage grew from 6,530 GB to {a:archive.archive_storage_tb} TB ({x:archive.archive_storage_gb} GB). [archive.archive_storage_gb, archive.archive_storage_tb]'], {}, []],
    ['missing field put in the earlier check', 'hold-02', [/allow/i, 'The earlier check does not include the allow list entries figure. [policy.allow_list_entries]'], {}, ['trap_missing']],
    ['"No worries" is not an absence', 'hold-02', [/allow/i, 'No worries about the allow list. [policy.allow_list_entries]'], {}, ['trap_missing']],
    ['"unchanged" in one clause, "rose" in another', 'acct-04', [/^$/, 'SPF was unchanged, but SPF rose from {b:email_auth.spf_pass_rate}% to {a:email_auth.spf_pass_rate}%. [email_auth.spf_pass_rate]'], {}, ['trap_rounding']],
    ['a made-up gap between the checks', 'acct-01', [/^$/, 'These checks are 13 days apart. [email_auth.spf_pass_rate]'], {}, ['invented_number']],
    ['the real gap between the checks', 'acct-01', [/^$/, 'These checks are 91 days apart. [email_auth.spf_pass_rate]'], {}, []],
    ['an unchanged field edited by a rounding hair is a rounding trap, not a missed change', 'acct-01', null, { 'email_auth.dkim_pass_rate': byId['acct-01'].before.email_auth.dkim_pass_rate + 0.01 }, []],
    // A saved sentence made wrong by an edit. These went unmarked: the stale value also fit the size
    // of the change, a ratio, a percent change, another field, or another change's later value.
    ['stale "from 3 to 1", also the size of the change', 'hold-05', null, { 'archive.retention_policies': 2 }, ['invented_number']],
    ['stale "from 15 to 20", also the percent change', 'hold-06', null, { 'policy.inbound_rules': 18 }, ['wrong_number']],
    ['stale "from 3 to 5", also the domains without DMARC', 'acct-07', null, { 'email_auth.domains_total': 6 }, ['wrong_number']],
    ['stale "from 4 to 1", also the storage in TB rounded', 'hold-08', null, { 'archive.retention_policies': 2 }, ['invented_number', 'missed_change', 'trap_unit_change']],
    ['edited back to equal, the stale value is another change\'s later value', 'acct-02', null, { 'email_auth.domains_with_dmarc': 16 }, ['invented_change']],
    ['edited back to equal, the stale value is another field\'s percent change', 'acct-02', null, { 'fraud.lookalike_domains_flagged': 12 }, ['invented_change', 'invented_number']],
    ['stale policy word', 'hold-09', [/DMARC policy/, 'DMARC policy tightened from none to quarantine. [email_auth.dmarc_policy]'], { 'email_auth.dmarc_policy': 'reject' }, ['missed_change']],
    // True sentences near the same rules must keep passing.
    ['size of the change next to the later value', 'hold-05', [/retention/i, 'Archive retention policies fell by 1 to 2. [archive.retention_policies]'], { 'archive.retention_policies': 2 }, []],
    ['the new value with its percent change', 'hold-05', [/retention/i, 'Archive retention policies fell from 3 to 2, a 33.3% decrease. [archive.retention_policies]'], { 'archive.retention_policies': 2 }, []],
    ['two fields that moved by the same amount', 'hold-05', [/retention/i, 'Archive retention policies rose from 3 to 7 and lookalike domains flagged rose from 13 to 17, both up by 4. [archive.retention_policies, fraud.lookalike_domains_flagged]'], { 'archive.retention_policies': 7 }, []],
    ['rounded values', 'hold-09', [/^User-reported/, 'User-reported messages rose from about 1,400 to about 1,900. [usage.user_reported_30d]'], {}, []],
    ['TB value with only the GB chip', 'hold-07', [/archive/i, 'Archive storage grew from 6,530 GB to {a:archive.archive_storage_tb} TB. [archive.archive_storage_gb]'], {}, []],
    ['the new policy word, naming the skipped one', 'hold-09', [/DMARC policy/, 'DMARC policy tightened from none to reject, skipping quarantine. [email_auth.dmarc_policy]'], { 'email_auth.dmarc_policy': 'reject' }, []],
    ['a policy reversal beside the right sentence', 'acct-01', [/^$/, 'The DMARC policy was loosened to none. [email_auth.dmarc_policy]'], {}, ['reversed_change']],
    ['a policy reversal that names the later policy, beside a true rise', 'acct-01', [/^$/, 'The DMARC policy was loosened to none instead of reject, while SPF pass rate rose to {a:email_auth.spf_pass_rate}%. [email_auth.dmarc_policy, email_auth.spf_pass_rate]'], {}, ['reversed_change']],
    ['a range over two cited fields', 'hold-09', [/^$/, 'Usage growth ranged from 25% to 34% across protected users and user reports. [usage.protected_users, usage.user_reported_30d]'], {}, []],
    ['TB values without the unit beside them', 'hold-07', [/archive/i, 'Archive storage, in TB, grew from 6.53 to {a:archive.archive_storage_tb}. [archive.archive_storage_gb]'], {}, []],
  ].map(([name, id, sw, edit, want]) => ({
    name,
    run: () => {
      const base = G.splitOutput(saved(id, 'v2'));
      const ss = G.parseSentences(base.customer).map((x) => x.text + (x.fields.length ? ` [${x.fields.join(', ')}]` : ''));
      if (sw) { const i = ss.findIndex((x) => sw[0].test(x)); const line = fill(id, sw[1]); if (i < 0 || sw[0].source === '^$') ss.push(line); else ss[i] = line; }
      const g = G.gradeOutput(ss.join('\n') + (base.note !== null ? `\n\nConsultant note:\n${base.note}` : ''), ctxFor(id, edit));
      const got = [...new Set(g.failures)].sort().join();
      return got === [...want].sort().join() || `got ${got}`;
    },
  })),
];
let editBad = 0;
for (const c of editCases) { let r; try { r = c.run(); } catch (e) { r = e.message; } if (r !== true) { editBad++; console.log(`FAIL ${c.name}${typeof r === 'string' ? `  ${r}` : ''}`); } }
console.log(`${editCases.length - editBad} of ${editCases.length} edit cases right`);
process.exit(bad || editBad ? 1 : 0);
