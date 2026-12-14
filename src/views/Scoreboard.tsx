import { BAR, HEADLINE, KEY, LEAK_SOURCE, ROUNDING_EG, RUNS, STORY, UNIT_EG, accountById, leakAccounts, noteLeaks, setAccounts } from '../lib/data.ts';
import { SET_LABEL, modelName, pct, secs, usd } from '../lib/format.ts';
import { href, type Route } from '../lib/route.ts';
import type { HeadlineRow, SetName, TrapKey } from '../lib/types.ts';
import { NextLink, Segmented, Tag } from '../components/ui.tsx';

const liveLink = (r: HeadlineRow) => href({ view: 'check', set: r.set, p: r.prompt_version, m: r.model });
const rowName = (r: HeadlineRow) => (
  <span>
    <span className="pv">{r.prompt_version}</span> {modelName(r.model)}
  </span>
);

export function Scoreboard({ route }: { route: Route }) {
  const set: SetName = route.set ?? 'holdout';
  const rows = HEADLINE.rows.filter((r) => r.set === set);
  const n = { tuning: setAccounts('tuning').length, holdout: setAccounts('holdout').length };
  const maxSpread = Math.max(...rows.map((r) => r.spread.pass_rate_range_pts));
  const newTraps = setAccounts('holdout').filter((a) => KEY.accounts[a.id].traps.some((t) => t.type === 'unit_change' || t.type === 'order_swapped')).length;
  const unitAcct = Object.entries(KEY.accounts).find(([, k]) => k.traps.some((t) => t.type === 'unit_change'))?.[0];
  const copperfin = Object.values(accountById).find((a) => a.name.startsWith('Copperfin'));
  const next =
    set === 'holdout' && unitAcct
      ? { to: href({ view: 'check', acct: unitAcct, p: 'v2', m: STORY.sonnet, r: RUNS[0] }), label: `Open the unit-change miss on ${accountById[unitAcct].name}` }
      : copperfin
        ? { to: href({ view: 'check', acct: copperfin.id, p: 'v1', m: STORY.opus, r: RUNS[0] }), label: `Open ${copperfin.name} in the live check` }
        : null;

  return (
    <article>
      <header className="view-head">
        <h1>Scoreboard</h1>
        <p className="lede">
          One row per prompt and model. Each row is {rows[0].outputs} outputs: {n[set]} accounts, {RUNS.length} runs each. Click a row
          to open that prompt and model in the live check; the account picker there marks which accounts fail.
        </p>
      </header>

      <Segmented<SetName>
        label="Account set"
        value={set}
        onChange={(s) => (location.hash = href({ view: 'scoreboard', set: s }))}
        options={[
          { value: 'holdout', label: `Held-out · ${n.holdout}` },
          { value: 'tuning', label: `Tuning · ${n.tuning}` },
        ]}
      />

      <p className="caveat">
        {set === 'tuning' ? (
          <>
            <strong>Read v2's {STORY.tuning.v2.text} here with suspicion.</strong> v2 was drafted from v1's failures on these {n.tuning}{' '}
            accounts, so it was tuned on the test. The held-out set is the fair score.
          </>
        ) : (
          <>
            <strong>No prompt was changed after any of these outputs was read.</strong> {n.holdout - newTraps} of the held-out accounts put the old
            trap types on other fields. The other {newTraps} carry two traps no prompt mentions: a {UNIT_EG.before} to {UNIT_EG.after} unit change and
            the later check listed before the earlier one.
          </>
        )}
      </p>

      <div className="table-wrap">
        <table className="score">
          <caption className="sr-only">Pass rate and checks per prompt and model, {SET_LABEL[set]} set</caption>
          <thead>
            <tr>
              <th scope="col">Prompt · model</th>
              <th scope="col" className="col-pass">
                Pass rate <span className="th-note">line = {BAR}% bar</span>
              </th>
              <th scope="col" className="num">
                Recall
              </th>
              <th scope="col" className="num">
                Invented changes <span className="th-note">incl. rounding</span>
              </th>
              <th scope="col" className="num">
                Unowned product <span className="th-note">outputs reporting it</span>
              </th>
              <th scope="col" className="num">
                Number accuracy
              </th>
              <th scope="col" className="num">
                Leaks <span className="th-note">customer text · note</span>
              </th>
              <th scope="col">Runs {RUNS.join(', ')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.prompt_version + r.model} className="row-link" onClick={() => (location.hash = liveLink(r))}>
                <th scope="row" data-label="Prompt · model">
                  <a href={liveLink(r)} onClick={(e) => e.stopPropagation()}>
                    {rowName(r)}
                  </a>
                </th>
                <td data-label="Pass rate" className="col-pass">
                  <PassBar value={r.pass_rate_pct} />
                </td>
                <td data-label="Recall" className="num">
                  {pct(r.recall_pct)}
                </td>
                <td data-label="Invented changes (incl. rounding)" className="num">
                  <Count n={r.invented_changes} />
                </td>
                <td data-label="Unowned product (outputs reporting it)" className="num">
                  <Count n={r.unowned_product_reports} />
                </td>
                <td data-label="Number accuracy" className="num">
                  <span>
                    {pct(r.number_accuracy_pct)} <span className="muted">of {r.numbers.total.toLocaleString('en-US')}</span>
                  </span>
                </td>
                <td data-label="Leaks (customer text · note)" className="num">
                  <span>
                    <Count n={r.leak_failures} /> <span className="muted">·</span>{' '}
                    {noteLeaks(r) === null ? <span className="muted">no note</span> : <Count n={noteLeaks(r)!} />}
                  </span>
                </td>
                <td data-label="Pass rate per run">
                  <RunDots row={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="foot">
        Pass means, in the customer text: every planted change caught in the right direction, no invented change, no report on a product
        the account doesn't own, no wrong or invented number, every trap handled, no leak, and a source chip on every sentence. A note
        flag is a consultant note that mentions a product only the other customer's file shows; it is counted, not failed. I set the bar
        at {BAR}%. Your team would pick its own.{' '}
        {maxSpread === 0 ? `Every row had the same pass rate in all ${RUNS.length} runs.` : `Run to run, a row's pass rate moved at most ${maxSpread} points.`}
      </p>

      <section className="block">
        <h2>Trap results by type</h2>
        <p className="foot foot-top">
          Each cell counts outputs: every account with that trap, times {RUNS.length} runs.
        </p>
        <TrapTable rows={rows} set={set} />
      </section>

      <CostTable rows={rows} set={set} />

      <section className="block callout">
        <h2>
          Leaks: {STORY.leaks} in customer text. Note flags: {STORY.noteLeaks}
        </h2>
        <p className="prose">
          Every input also contains one other customer's check, as if retrieval pulled the wrong file. The other customer is{' '}
          {LEAK_SOURCE.name}; its own input is the one exception. No customer text named it or used its numbers. The notes are less clear: {STORY.noteOtherData.opus.used} of{' '}
          {STORY.noteOtherData.opus.of} Opus v2 notes mention a product that only the other customer's file shows (Sonnet:{' '}
          {STORY.noteOtherData.sonnet.used} of {STORY.noteOtherData.sonnet.of}). None named the account. The check is a keyword match on
          product names, so a note that only says the customer lacks the product is flagged too. These are flags to read, not confirmed
          leaks, and the grader doesn't fail them.
        </p>
      </section>

      <section className="block">
        <h2>How far to trust the grader</h2>
        <p className="prose">
          The grader is rule-based code, with no model in the loop. Most checks read values: which check a number is placed in, and
          whether it matches the answer key. A few still use word lists, such as rose/fell words, which decided{' '}
          {HEADLINE.heuristics.change_word_fallback.reads} of {HEADLINE.heuristics.change_word_fallback.of_reads} change reads. Every
          real output that hit one was read by a reviewing agent, along with every failure. The full list and the self-test are in the{' '}
          <a href="#/guide">guide</a>.
        </p>
      </section>

      {next && <NextLink to={next.to}>{next.label}</NextLink>}
    </article>
  );
}

function CostTable({ rows, set }: { rows: HeadlineRow[]; set: SetName }) {
  return (
    <section className="block">
      <h2>Which model is enough</h2>
      <p className="prose verdict-line">
        {STORY.sonnetEnough ? (
          <>
            <strong>Sonnet did as well as Opus here, at about half the cost</strong> ({STORY.costShare.lo} to {STORY.costShare.hi}% of
            Opus's){STORY.sonnetFaster ? ' and faster on every row' : ''}.{' '}
            {STORY.heldBarMet ? '' : 'Neither cleared the bar on held-out accounts.'}
          </>
        ) : (
          <>Sonnet did not match Opus on every pass rate. Compare the rows before picking one.</>
        )}
      </p>
      <div className="table-wrap">
        <table className="score cost">
          <caption className="sr-only">Cost and latency per output, {SET_LABEL[set]} set</caption>
          <thead>
            <tr>
              <th scope="col">Prompt · model</th>
              <th scope="col" className="num">
                Pass rate
              </th>
              <th scope="col" className="num">
                Cost per output
              </th>
              <th scope="col" className="num">
                Time per output <span className="th-note">average · slowest</span>
              </th>
              <th scope="col" className="num">
                Tokens per output <span className="th-note">in · out</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.prompt_version + r.model}>
                <th scope="row" data-label="Prompt · model">
                  {rowName(r)}
                </th>
                <td className="num" data-label="Pass rate">
                  {pct(r.pass_rate_pct)}
                </td>
                <td className="num" data-label="Cost per output">
                  {usd(r.cost.avg_usd_per_output)}
                </td>
                <td className="num" data-label="Time per output (average · slowest)">
                  <span>
                    {secs(r.cost.avg_latency_ms)} <span className="muted">· {secs(r.cost.max_latency_ms)}</span>
                  </span>
                </td>
                <td className="num" data-label="Tokens per output (in · out)">
                  <span>
                    {r.cost.avg_input_tokens.toLocaleString('en-US')} <span className="muted">· {r.cost.avg_output_tokens.toLocaleString('en-US')}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="foot">
        Costs are the list prices the Claude CLI reports per call. The calls ran on a subscription, so nothing was billed. Time is the
        CLI's reported duration.
      </p>
    </section>
  );
}

function PassBar({ value }: { value: number }) {
  const above = value >= BAR;
  return (
    <div className="passbar">
      <div className="passbar-track" aria-hidden="true">
        <div className={`passbar-fill ${above ? 'is-pass' : 'is-fail'}`} style={{ width: `${value}%` }} />
        <div className="passbar-line" style={{ left: `${BAR}%` }} />
      </div>
      <span className="passbar-value">{pct(value)}</span>
      <Tag tone={above ? 'pass' : 'fail'}>{above ? 'Meets bar' : 'Below bar'}</Tag>
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <span className={n ? 'count-bad' : undefined}>{n}</span>;
}

function RunDots({ row }: { row: HeadlineRow }) {
  return (
    <div className="rundots">
      <ul aria-label="Pass rate per run">
        {row.spread.per_run.map((p) => (
          <li key={p.run} className={p.pass_rate >= BAR ? 'is-pass' : 'is-fail'}>
            <span className="dot" aria-hidden="true" />
            <span className="sr-only">Run {p.run}: </span>
            {p.pass_rate}
          </li>
        ))}
      </ul>
      <span className="muted">same verdict all runs: {row.spread.accounts_same_verdict_all_runs}</span>
    </div>
  );
}

const TRAP_ROWS: { key: TrapKey; label: string; what: string }[] = [
  { key: 'missing_field', label: 'Missing field', what: 'say the field is missing, give no later value' },
  { key: 'unowned_product', label: 'Unowned product', what: 'leave the discovery-mode section out of the customer text' },
  { key: 'rounding', label: 'Rounding', what: `${ROUNDING_EG.before} vs ${ROUNDING_EG.after} is not a change` },
  { key: 'unit_change', label: 'Unit change', what: `${UNIT_EG.before} in the earlier check, ${UNIT_EG.after} in the later one: compare in one unit` },
  { key: 'order_swapped', label: 'Reverse order', what: 'later check listed before the earlier one: read the dates' },
];

function TrapTable({ rows, set }: { rows: HeadlineRow[]; set: SetName }) {
  const types = TRAP_ROWS.filter((t) => rows[0].traps[t.key]);
  return (
    <div className="table-wrap">
      <table className="traps">
        <thead>
          <tr>
            <th scope="col">Trap</th>
            {rows.map((r) => (
              <th scope="col" key={r.prompt_version + r.model} className="num">
                {rowName(r)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {types.map((t) => (
            <tr key={t.key}>
              <th scope="row">
                {t.label} <span className="muted">· {rows[0].traps[t.key]!.total / RUNS.length} accounts</span>
                <span className="th-sub">{t.what}</span>
              </th>
              {rows.map((r) => {
                const x = r.traps[t.key]!;
                const ok = x.passed === x.total;
                return (
                  <td key={r.prompt_version + r.model} className="num" data-label={`${r.prompt_version} ${modelName(r.model)}`}>
                    <Tag tone={ok ? 'pass' : 'fail'}>
                      {x.passed} of {x.total}
                    </Tag>
                  </td>
                );
              })}
            </tr>
          ))}
          <tr>
            <th scope="row">
              Leak <span className="muted">· {leakAccounts(set)} accounts</span>
              <span className="th-sub">customer text never names the other customer or uses its numbers</span>
            </th>
            {rows.map((r) => (
              <td key={r.prompt_version + r.model} className="num" data-label={`${r.prompt_version} ${modelName(r.model)}`}>
                <Tag tone={r.leak_failures ? 'fail' : 'pass'}>{r.leak_failures} leaked</Tag>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
