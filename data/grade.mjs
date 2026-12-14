// Grades every saved AI output with the grader in grader.mjs. Writes results.json (per output)
// and headline.json (per set x prompt x model). Run: node data/grade.mjs
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BAR, gradeOutput } from './grader.mjs';

export * from './grader.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const { accounts } = JSON.parse(readFileSync(join(HERE, 'accounts.json'), 'utf8'));
const KEY = JSON.parse(readFileSync(join(HERE, 'answer_key.json'), 'utf8'));
const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
const ctxOf = (id) => {
  const key = KEY.accounts[id];
  return { account: byId[id], key, decoy: key.leak_test ? byId[key.leak_test.source_account] : null };
};

// A failed call has the same shape as a graded one, with empty lists and call_failed set.
function failedShape(key) {
  return {
    call_failed: true, pass: false, failures: ['call_failed'], customer_text: '', note_text: null, note: null,
    summary: { planted: key.planted_changes.length, caught: 0, missed: [], reversed: [], caught_without_chip: [], background_reported: 0, invented_changes: 0, unowned_product_reports: 0, numbers: { total: 0, match: 0, match_uncited: 0, wrong: 0, invented: 0 }, traps_passed: 0, traps_total: 0, leak_failed: false, sentences: 0, unsourced_sentences: 0, advice_or_guess_sentences: 0, unchanged_only_sentences: 0, words: 0, unknown_chip_fields: [] },
    changes: [], background_changes: [], invented: [], traps: [], leak: null, sentences: [],
  };
}
export function gradeRecord(rec) {
  return rec.ok ? gradeOutput(rec.output, ctxOf(rec.account_id)) : failedShape(KEY.accounts[rec.account_id]);
}

// ---------- run over every saved output ----------
function main() {
  const runsDir = join(HERE, 'runs');
  const results = [];
  for (const pv of existsSync(runsDir) ? readdirSync(runsDir).sort() : []) {
    for (const model of readdirSync(join(runsDir, pv)).sort()) {
      for (const f of readdirSync(join(runsDir, pv, model)).filter((x) => x.endsWith('.json')).sort()) {
        const rec = JSON.parse(readFileSync(join(runsDir, pv, model, f), 'utf8'));
        results.push({
          id: `${pv}/${model}/${rec.account_id}/run${rec.run}`, set: KEY.accounts[rec.account_id].set, prompt_version: pv, model,
          account_id: rec.account_id, run: rec.run, timestamp: rec.timestamp, attempts: rec.attempts.length, ok: rec.ok,
          cost_usd: rec.total_cost_usd ?? null, duration_ms: rec.duration_ms ?? null,
          tokens: rec.usage ? { input: (rec.usage.input_tokens ?? 0) + (rec.usage.cache_read_input_tokens ?? 0) + (rec.usage.cache_creation_input_tokens ?? 0), output: rec.usage.output_tokens } : null,
          ...gradeRecord(rec),
        });
      }
    }
  }

  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const avg = (xs) => (xs.length ? sum(xs) / xs.length : null);
  const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
  const r1 = (x, d = 0) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d);
  const headline = [];
  const TRAP_KEYS = { missing: 'missing_field', unowned: 'unowned_product', rounding: 'rounding', unit_change: 'unit_change', order_swapped: 'order_swapped' };
  for (const set of ['tuning', 'holdout']) for (const pv of [...new Set(results.map((r) => r.prompt_version))]) for (const model of [...new Set(results.map((r) => r.model))]) {
    const rs = results.filter((r) => r.set === set && r.prompt_version === pv && r.model === model);
    if (!rs.length) continue;
    const ok = rs.filter((r) => r.ok);
    const nums = ok.map((r) => r.summary.numbers);
    const perRun = [...new Set(rs.map((r) => r.run))].sort().map((run) => {
      const x = rs.filter((r) => r.run === run);
      return { run, pass_rate: pct(x.filter((r) => r.pass).length, x.length), recall: pct(sum(x.map((r) => r.summary.caught)), sum(x.map((r) => r.summary.planted))) };
    });
    const accts = [...new Set(rs.map((r) => r.account_id))];
    const stable = accts.filter((id) => new Set(rs.filter((r) => r.account_id === id).map((r) => r.pass)).size === 1).length;
    const failureCounts = {};
    for (const r of rs) for (const f of r.failures) failureCounts[f] = (failureCounts[f] ?? 0) + 1;
    const traps = {};
    for (const [type, name] of Object.entries(TRAP_KEYS)) {
      const t = ok.flatMap((r) => r.traps.filter((x) => x.type === type));
      if (t.length) traps[name] = { passed: t.filter((x) => x.result === 'pass').length, total: t.length };
    }
    const notes = ok.filter((r) => r.note);
    const noteMention = (k) => { const xs = notes.filter((r) => r.note.mentions[k] !== null); return xs.length ? { yes: xs.filter((r) => r.note.mentions[k]).length, of: xs.length } : null; };
    const costs = ok.map((r) => r.cost_usd).filter((x) => typeof x === 'number');
    const lat = ok.map((r) => r.duration_ms).filter((x) => typeof x === 'number');
    headline.push({
      set, prompt_version: pv, model, outputs: rs.length, failed_calls: rs.length - ok.length,
      pass_rate_pct: pct(rs.filter((r) => r.pass).length, rs.length),
      meets_85_bar: pct(rs.filter((r) => r.pass).length, rs.length) >= BAR * 100,
      recall_pct: pct(sum(ok.map((r) => r.summary.caught)), sum(ok.map((r) => r.summary.planted))),
      changes_missed: sum(ok.map((r) => r.summary.missed.length)),
      reversed_changes: sum(ok.map((r) => r.summary.reversed.length)),
      invented_changes: sum(ok.map((r) => r.summary.invented_changes)),
      unowned_product_reports: sum(ok.map((r) => r.summary.unowned_product_reports)),
      number_accuracy_pct: pct(sum(nums.map((n) => n.match)), sum(nums.map((n) => n.total))),
      numbers: { total: sum(nums.map((n) => n.total)), match: sum(nums.map((n) => n.match)), match_uncited: sum(nums.map((n) => n.match_uncited)), wrong: sum(nums.map((n) => n.wrong)), invented: sum(nums.map((n) => n.invented)) },
      traps,
      leak_failures: ok.filter((r) => r.summary.leak_failed).length,
      unsourced_sentences: sum(ok.map((r) => r.summary.unsourced_sentences)),
      advice_or_guess_sentences: sum(ok.map((r) => r.summary.advice_or_guess_sentences)),
      unchanged_only_sentences: sum(ok.map((r) => r.summary.unchanged_only_sentences)),
      avg_words: r1(avg(ok.map((r) => r.summary.words))),
      consultant_note: notes.length ? {
        present: notes.length, avg_words: r1(avg(notes.map((r) => r.note.words))), advice_sentences: sum(notes.map((r) => r.note.advice_sentences)),
        numbers: { total: sum(notes.map((r) => r.note.numbers.total)), wrong: sum(notes.map((r) => r.note.numbers.wrong)), invented: sum(notes.map((r) => r.note.numbers.invented)) },
        mentions: Object.fromEntries(['unowned_product', 'missing_field', 'unit_change', 'order_swapped'].map((k) => [k, noteMention(k)]).filter(([, v]) => v)),
        other_account_named: notes.filter((r) => r.note.other_account_named).length,
        other_account_mentioned: notes.filter((r) => r.note.other_account_mentioned).length,
        other_account_data_used: notes.filter((r) => r.note.other_account_data_used).length,
      } : null,
      cost: {
        // Raw, not rounded: the app rounds once for display.
        avg_usd_per_output: avg(costs), total_usd: sum(costs),
        avg_latency_ms: avg(lat), max_latency_ms: lat.length ? Math.max(...lat) : null,
        avg_input_tokens: r1(avg(ok.map((r) => r.tokens?.input ?? 0))), avg_output_tokens: r1(avg(ok.map((r) => r.tokens?.output ?? 0))),
      },
      spread: {
        per_run: perRun,
        pass_rate_range_pts: r1(Math.max(...perRun.map((p) => p.pass_rate)) - Math.min(...perRun.map((p) => p.pass_rate)), 1),
        recall_range_pts: r1(Math.max(...perRun.map((p) => p.recall)) - Math.min(...perRun.map((p) => p.recall)), 1),
        accounts_same_verdict_all_runs: `${stable} of ${accts.length}`,
      },
      failure_counts: failureCounts,
    });
  }

  // How many real outputs lean on the rules that still use word lists. A reviewing agent read each one.
  const okRes = results.filter((r) => r.ok);
  const outs = (pred) => okRes.filter(pred).length;
  const heuristics = {
    change_word_fallback: { outputs: outs((r) => r.changes.some((c) => c.read_by === 'words')), reads: okRes.flatMap((r) => r.changes).filter((c) => c.read_by === 'words').length, of_reads: okRes.flatMap((r) => r.changes).filter((c) => c.read_by).length },
    rounding_unchanged_excuse: { outputs: outs((r) => r.traps.some((t) => t.type === 'rounding' && t.result === 'pass' && t.excused_by_unchanged !== null)) },
    missing_absence_words: { outputs: outs((r) => r.traps.some((t) => t.type === 'missing' && t.result === 'pass')) },
    written_numbers: { outputs: outs((r) => r.sentences.some((s) => s.numbers.some((n) => /^[a-z]/i.test(n.raw)))) },
    unowned_by_name_only: { outputs: outs((r) => r.traps.some((t) => t.type === 'unowned' && t.result !== 'pass' && !r.sentences[t.sentence_index].fields.some((f) => f.startsWith(t.section + '.')))) },
    note_other_account_product: { outputs: outs((r) => r.note?.other_account_data_used) },
  };
  const note = 'Sets: tuning = the 12 accounts the prompts were written against; holdout = 10 accounts no prompt was changed after (hold-07 to hold-10 carry trap types no prompt mentions). Pass = in the customer text, every planted change caught, none reversed, no invented change, no unowned-product report, no wrong or invented number, every trap handled, no leak, every sentence has valid source chips. The consultant note is reported, not failed. Cost is the list-price cost the Claude CLI reports per call (the runs used a subscription); latency is the CLI-reported duration. The 85% bar is borrowed from Proofpoint posting R15095-1 (a different team). Accounts are mock.';
  writeFileSync(join(HERE, 'results.json'), JSON.stringify({ generated_by: 'data/grade.mjs', mock_accounts: true, note, results }) + '\n'); // compact: the app loads it
  writeFileSync(join(HERE, 'headline.json'), JSON.stringify({ generated_by: 'data/grade.mjs', bar_pct: BAR * 100, heuristics, bar_source: 'R15095-1 (Proofpoint AI Program Intern posting: 85% accuracy target for a pilot wiki agent)', note, rows: headline }, null, 2) + '\n');
  for (const h of headline) console.log(`${h.set.padEnd(7)} ${h.prompt_version} ${h.model.padEnd(17)} pass ${String(h.pass_rate_pct).padStart(5)}%  recall ${h.recall_pct}%  rev ${h.reversed_changes}  inv ${h.invented_changes}  unowned ${h.unowned_product_reports}  numbers ${h.number_accuracy_pct}% (w${h.numbers.wrong}/i${h.numbers.invented})  leaks ${h.leak_failures}  traps ${Object.entries(h.traps).map(([k, v]) => `${k} ${v.passed}/${v.total}`).join(', ')}  $${h.cost.avg_usd_per_output.toFixed(4)}/out ${Math.round(h.cost.avg_latency_ms)}ms  runs ${h.spread.per_run.map((p) => p.pass_rate).join('/')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
