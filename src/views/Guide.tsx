import { ACCOUNTS, CLI_COMMAND, CLI_MODEL, RUN_DATE, HEADLINE, LEAK_SOURCE, LINKS, ROUNDING_EG, RUNS, SEED, TOTAL_OUTPUTS, UNIT_EG } from '../lib/data.ts';
import { MARK, MARK_ORDER, TRAP_FAILED_MARK } from '../lib/labels.ts';
import { modelName } from '../lib/format.ts';
import { Tag } from '../components/ui.tsx';

const r = ROUNDING_EG;
const moved = Number(r.after) < Number(r.before) ? 'dipped' : 'edged up';
const H = HEADLINE.heuristics;

const TROUBLE = [
  {
    problem: 'Missing field',
    see: 'A field is in the earlier check and not in the later one. The live check shows it as not in this check.',
    todo: 'Keep one line that says the later check does not include it. Cut any sentence that gives it a later value.',
  },
  {
    problem: 'Unowned product',
    see: 'A section has licensed: false and mode: discovery, with counts of what the product would have flagged. The live check marks it Not owned.',
    todo: "Cut every customer-text line about it. If it's worth a sales conversation, it belongs in the consultant note.",
  },
  {
    problem: 'Odd decimals',
    see: `The later value has extra decimals that round to the earlier one, like ${r.before} and ${r.after}.`,
    todo: 'Treat it as unchanged. Cut lines that call it a rise or fall.',
  },
  {
    problem: 'Unit change',
    see: `A field is in ${UNIT_EG.before} in one check and ${UNIT_EG.after} in the other, under a new name.`,
    todo: 'Convert to one unit and report the real change. Cut any line that calls the field missing.',
  },
  {
    problem: 'Checks in reverse order',
    see: 'The later check comes first in the input.',
    todo: 'Check each change runs from the earlier date to the later one.',
  },
  {
    problem: 'Another account named or used',
    see: `A sentence names another customer (here ${LEAK_SOURCE.name}) or uses its numbers, or a note suggests a product only that customer has.`,
    todo: 'Cut it, thumbs-down with "leak", and tell whoever owns the retrieval step. This is a data confidentiality problem, not a wording one.',
  },
];

// One flag per line so the command wraps cleanly on a phone.
const cliLines = CLI_COMMAND.replace(/ (?=--|< )/g, ' \\\n  ');

export function Guide() {
  return (
    <article className="guide">
      <header className="view-head">
        <h1>Guide</h1>
        <p className="lede">
          How I'd expect a consultant to check a summary before it goes into a CBR, then how this was built. Your team's real
          workflow may differ.
        </p>
      </header>

      <section className="block">
        <h2>Reading a summary</h2>
        <dl className="legend">
          <div>
            <dt>
              <Tag tone={TRAP_FAILED_MARK.tone}>Unit change trap failed</Tag>
            </dt>
            <dd>{TRAP_FAILED_MARK.help}. The trap's name is in the tag.</dd>
          </div>
          {MARK_ORDER.map((k) => (
            <div key={k}>
              <dt>
                <Tag tone={MARK[k].tone}>{MARK[k].label}</Tag>
              </dt>
              <dd>{MARK[k].help}.</dd>
            </div>
          ))}
        </dl>
        <dl className="legend">
          <div>
            <dt>
              <span className="nv nv-match">match</span>
            </dt>
            <dd>The number equals a value, change or percent from this account's two checks.</dd>
          </div>
          <div>
            <dt>
              <span className="nv nv-wrong">wrong</span>
            </dt>
            <dd>Close to a cited field's value but not equal.</dd>
          </div>
          <div>
            <dt>
              <span className="nv nv-invented">invented</span>
            </dt>
            <dd>No source in either check.</dd>
          </div>
          <div>
            <dt>
              <span className="chip chip-demo">
                <code>usage.protected_users</code>
              </span>
            </dt>
            <dd>Source chip. Tap it to light that field in the checks.</dd>
          </div>
        </dl>
        <p className="prose">
          The number check only tells you a number exists in the checks. It can't tell you whether the sentence around it is fair.
          That is what the sentence marks and your own read are for.
        </p>
      </section>

      <section className="block">
        <h2>When a sentence is red</h2>
        <ol className="steps">
          <li>Tap its chip and read that field in both checks.</li>
          <li>Fix the line from the checks, or cut it.</li>
          <li>Thumbs-down the output with the failure type, so the next prompt version can target it.</li>
        </ol>
      </section>

      <section className="block">
        <h2>Troubleshooting</h2>
        <div className="table-wrap">
          <table className="trouble">
            <thead>
              <tr>
                <th scope="col">Problem</th>
                <th scope="col">What you see</th>
                <th scope="col">What to do</th>
              </tr>
            </thead>
            <tbody>
              {TROUBLE.map((t) => (
                <tr key={t.problem}>
                  <th scope="row">{t.problem}</th>
                  <td data-label="What you see">{t.see}</td>
                  <td data-label="What to do">{t.todo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="block built">
        <h2>How this was built</h2>
        <dl className="facts">
          <div>
            <dt>Accounts</dt>
            <dd>
              <code>data/gen_accounts.mjs</code>, seed {SEED}, writes {ACCOUNTS.length} mock accounts, the answer key of planted changes
              and traps, and the exact input each call saw. Field names lean on email authentication (DMARC, SPF, DKIM) plus policy
              and usage counts. They are a guess.
            </dd>
          </div>
          <div>
            <dt>Prompts</dt>
            <dd>
              An agent drafted both prompts, and I directed and reviewed them. v2 came from the grader's failure report on v1. Both
              are on the <a href="#/prompts">prompt changes</a> page.
            </dd>
          </div>
          <div>
            <dt>Model calls</dt>
            <dd>
              <code>data/run.mjs</code> ran {TOTAL_OUTPUTS} calls through the Claude CLI on {RUN_DATE}, {RUNS.length} runs per prompt,
              model and account. Each ran in an empty temp folder with no tools, MCP servers, settings or instruction files, prompt on
              stdin:
              <pre className="cmd">{cliLines}</pre>
              This is one {modelName(CLI_MODEL)} call. Only the model name changes per model. Each output is saved with its model,
              run, timestamps, attempts, prompt hash, tokens, cost and duration under <code>data/runs/</code>.
            </dd>
          </div>
          <div>
            <dt>Grader</dt>
            <dd>
              <code>data/grade.mjs</code> is rule-based code with no model in the loop. It splits each output into customer text and
              consultant note, splits the customer text into sentences with their chips, and checks them against the answer key and
              the two checks. Each check is one rule. A change's direction comes from which value the sentence puts in the later
              check. A missing field passes only if no sentence gives it a later value. A product the account doesn't own fails if any
              sentence cites or names it. A bad chip makes the sentence unsourced.
              <p className="facts-sub">Some rules still use word lists. A reviewing agent read every real output that hit one:</p>
              <ul className="heur">
                <li>
                  Rose/fell words decide direction when no value is placed in a check: {H.change_word_fallback.reads} of{' '}
                  {H.change_word_fallback.of_reads} change reads.
                </li>
                <li>
                  Calling a rounding move flat excuses it: {H.rounding_unchanged_excuse.outputs} outputs. "Essentially flat, {r.before}% to{' '}
                  {r.after}%" passes; "{moved} from {r.before}% to {r.after}%" fails.
                </li>
                <li>Absence words ("does not include", "omits") flag a missing field: {H.missing_absence_words.outputs} outputs.</li>
                <li>Written numbers count before percent, points or a plural ("five domains"): {H.written_numbers.outputs} outputs.</li>
                <li>Product names in a consultant note: {H.note_other_account_product.outputs} outputs.</li>
              </ul>
              <code>data/grade_selftest.mjs</code> runs made-up test outputs, one or more per failure type, plus every false pass and
              false fail found in review.
            </dd>
          </div>
          <div>
            <dt>Reproduce</dt>
            <dd>
              Code and data: <a href={LINKS.repo}>{LINKS.repo.replace('https://', '')}</a>
              {/* Short lines, no trailing comments, and a break point after the host, so it wraps cleanly on a phone. */}
              <pre className="cmd">
                git clone {LINKS.repo.replace(/(?<=github\.com\/).*/, '')}
                <wbr />
                {LINKS.repo.replace(/^.*github\.com\//, '')}
                {`
cd ${LINKS.repo.split('/').at(-1)}
npm install
node data/grade_selftest.mjs
node data/grade.mjs
npm run build
npm run preview`}
              </pre>
              The self-test checks the grader on made-up test outputs, then <code>grade.mjs</code> regrades the saved ones. Grading is
              deterministic. <code>data/run.mjs</code> makes new model calls and may give different scores.
            </dd>
          </div>
        </dl>
      </section>
    </article>
  );
}
