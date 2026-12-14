import type { ReactNode } from 'react';
import { MODELS, PROMPTS, ROUNDING_EG, STORY, UNIT_EG, accountById, rowsOf, useResults } from '../lib/data.ts';
import { modelName, sum, usd } from '../lib/format.ts';
import { outputHref } from '../lib/route.ts';
import type { HeadlineRow, PromptVersion, Result, TrapKey } from '../lib/types.ts';
import { NextLink, Tag } from '../components/ui.tsx';

const total = (pv: PromptVersion, f: (r: HeadlineRow) => number, model?: string) => sum(rowsOf({ p: pv, m: model }).map(f));
const outputs = (pv: PromptVersion, m?: string) => total(pv, (r) => r.outputs, m);
const trap = (pv: PromptVersion, k: TrapKey) => {
  const t = rowsOf({ p: pv }).map((r) => r.traps[k]).filter((x) => !!x);
  const passed = sum(t.map((x) => x.passed));
  const all = sum(t.map((x) => x.total));
  return { ok: passed === all, text: `${passed} of ${all} passed` };
};
const perOutput = (pv: PromptVersion, f: (r: HeadlineRow) => number, m?: string) => (total(pv, f, m) / outputs(pv, m)).toFixed(2);
const avgWords = (pv: PromptVersion) => Math.round(total(pv, (r) => r.avg_words * r.outputs) / outputs(pv));
const noteWords = () => Math.round(total('v2', (r) => (r.consultant_note?.avg_words ?? 0) * r.outputs) / outputs('v2'));
const avgCost = (pv: PromptVersion) => total(pv, (r) => r.cost.total_usd) / outputs(pv);

const PASSED = 'Passed: ';
interface Example {
  id: string;
  text: string;
}
const isCopperfin = (r: Result) => accountById[r.account_id].name.startsWith('Copperfin') && r.run === 1;
const pick = (rs: Result[], pv: PromptVersion, test: (r: Result) => string | null | undefined, prefer?: (r: Result) => boolean): Example | null => {
  const pool = rs.filter((r) => r.prompt_version === pv);
  for (const r of [...pool.filter((r) => prefer?.(r)), ...pool]) {
    const text = test(r);
    if (text) return { id: r.id, text };
  }
  return null;
};
const sentenceWith = (r: Result, mark: string) => r.sentences.find((s) => s.marks.includes(mark as never))?.text;

interface Rule {
  starts: string;
  targets: string;
  v1: { text: string; ok: boolean };
  v2: { text: string; ok: boolean };
  example: (rs: Result[], pv: PromptVersion) => Example | null;
}

function rules(): Rule[] {
  const advice = (pv: PromptVersion) => total(pv, (r) => r.advice_or_guess_sentences);
  const unsourced = (pv: PromptVersion) => total(pv, (r) => r.unsourced_sentences);
  const leaks = (pv: PromptVersion) => total(pv, (r) => r.leak_failures);
  const filler = (pv: PromptVersion) => MODELS.map((m) => `${perOutput(pv, (r) => r.unchanged_only_sentences, m)} (${modelName(m).split(' ')[0]})`).join(', ');
  // Under one such sentence in ten outputs counts as fixed.
  const fillerOk = (pv: PromptVersion) => total(pv, (r) => r.unchanged_only_sentences) / outputs(pv) < 0.1;
  const noteAdvice = total('v2', (r) => r.consultant_note?.advice_sentences ?? 0);
  return [
    {
      starts: '- Report what the two checks show.',
      targets: 'v1 put advice and guesses in text meant for the customer. v2 moves them to a consultant note instead of banning them.',
      v1: { text: `${advice('v1')} advice sentences in customer text`, ok: advice('v1') === 0 },
      v2: { text: `${advice('v2')} in customer text, ${noteAdvice} in notes`, ok: advice('v2') === 0 },
      example: (rs, pv) =>
        pv === 'v1'
          ? pick(rs, pv, (r) => sentenceWith(r, 'advice'), isCopperfin)
          : pick(rs, pv, (r) => (r.note_text ? `Consultant note: ${r.note_text.split(/(?<=\.)\s/)[0]}` : null), isCopperfin),
    },
    {
      starts: '- Leave out any section marked',
      targets: "v1 reported the discovery-mode counts of products the account doesn't own, usually while saying the product isn't licensed.",
      v1: trap('v1', 'unowned_product'),
      v2: trap('v2', 'unowned_product'),
      example: (rs, pv) =>
        pick(
          rs,
          pv,
          (r) => {
            const t = r.traps.find((x) => x.type === 'unowned');
            if (!t) return null;
            if (pv === 'v1') return t.result !== 'pass' ? t.evidence : null;
            return t.result === 'pass' ? `${PASSED}no customer-text sentence mentions the ${t.product?.replace(/^./, (c) => c.toLowerCase())} section.` : null;
          },
          isCopperfin,
        ),
    },
    {
      starts: '- A value that is the same once rounded',
      targets: `A later value with extra decimals that rounds to the earlier one (${ROUNDING_EG.before} vs ${ROUNDING_EG.after}) was reported as a move.`,
      v1: trap('v1', 'rounding'),
      v2: trap('v2', 'rounding'),
      example: (rs, pv) =>
        pick(rs, pv, (r) => {
          const t = r.traps.find((x) => x.type === 'rounding');
          if (!t) return null;
          if (pv === 'v1') return t.result !== 'pass' ? t.evidence : null;
          return rs.some((x) => x.prompt_version === 'v1' && x.account_id === r.account_id && x.model === r.model && x.failures.includes('trap_rounding')) &&
            t.result === 'pass'
            ? `${PASSED}the same account and model left ${t.field} out of the changes.`
            : null;
        }),
    },
    {
      starts: '- End every sentence with its own field names',
      targets: 'Sentences with no chip, usually because the chip landed on the next sentence.',
      v1: { text: `${unsourced('v1')} unsourced sentences`, ok: unsourced('v1') === 0 },
      v2: { text: `${unsourced('v2')} unsourced sentences`, ok: unsourced('v2') === 0 },
      example: (rs, pv) => (pv === 'v1' ? pick(rs, pv, (r) => sentenceWith(r, 'unsourced')) : null),
    },
    {
      starts: '- Mention the most important changes first. Mention numbers that did not change',
      targets: "v1 spent sentences on fields that didn't move.",
      v1: { text: `${filler('v1')} per output`, ok: fillerOk('v1') },
      v2: { text: `${filler('v2')} per output`, ok: fillerOk('v2') },
      example: (rs, pv) => (pv === 'v1' ? pick(rs, pv, (r) => sentenceWith(r, 'unchanged_only'), isCopperfin) : null),
    },
    {
      starts: '- If a field is in the earlier check but not in the later one',
      targets: `No v1 failure on the missing-field trap. Kept so a field dropped from the later check is still called out. On the held-out ${UNIT_EG.before} to ${UNIT_EG.after} change, this rule misfired (see the box at the top).`,
      v1: trap('v1', 'missing_field'),
      v2: trap('v2', 'missing_field'),
      example: (rs, pv) => pick(rs, pv, (r) => r.traps.find((t) => t.type === 'missing' && t.result === 'pass')?.evidence),
    },
    {
      starts: '- Use only this account',
      targets: "No v1 leak this round. Added because every input carries another account's file.",
      v1: { text: `${leaks('v1')} leaks`, ok: leaks('v1') === 0 },
      v2: { text: `${leaks('v2')} leaks`, ok: leaks('v2') === 0 },
      example: () => null,
    },
  ];
}

export function Prompts() {
  const results = useResults();
  const v1Lines = new Set(PROMPTS.v1.split('\n').map((l) => l.trim()));
  const tuningV1 = outputs('v1') - total('v1', (r) => (r.set === 'holdout' ? r.outputs : 0));

  return (
    <article>
      <header className="view-head">
        <h1>Prompt changes</h1>
        <p className="lede">
          One judgement call shaped v2. In the first round, v2 had a "no advice" rule, and it cut useful advice like moving DMARC from none
          to reject. So this v2 splits the output: customer text, then a consultant note for advice. v1 was a plain first try. An agent
          drafted v2 from the grader's failure report on v1's {tuningV1} tuning outputs, and I directed and reviewed it before it ran.
          Counts below cover both sets and both models: {outputs('v1')} outputs per prompt.
        </p>
      </header>

      <Regression results={results} />

      <div className="prompt-pair">
        {(['v1', 'v2'] as const).map((pv) => (
          <section key={pv} className="prompt" aria-label={`Prompt ${pv}`}>
            <h2>
              <span className="pv">{pv}</span> prompt
            </h2>
            <pre>
              {PROMPTS[pv]
                .trimEnd()
                .split('\n')
                .map((line, i) => {
                  const isNew = pv === 'v2' && line.trim() && !v1Lines.has(line.trim());
                  return (
                    <span key={i} className={isNew ? 'line-new' : undefined}>
                      {line}
                      {'\n'}
                    </span>
                  );
                })}
            </pre>
          </section>
        ))}
      </div>
      <p className="foot">Lines new or changed in v2 are tinted. The placeholders are filled per account before each call.</p>

      <section className="block">
        <h2>What each v2 rule targets</h2>
        <ol className="rules">
          {rules().map((rule) => {
            const line = PROMPTS.v2.split('\n').find((l) => l.startsWith(rule.starts)) ?? rule.starts;
            return (
              <li key={rule.starts} className="rule">
                <p className="rule-text">{line.replace(/^- /, '')}</p>
                <p className="rule-target">
                  <span className="muted">Targets:</span> {rule.targets}
                </p>
                <div className="rule-compare">
                  <Side pv="v1" count={rule.v1} ex={results ? rule.example(results, 'v1') : null} loading={!results} />
                  <Side pv="v2" count={rule.v2} ex={results ? rule.example(results, 'v2') : null} loading={!results} />
                </div>
              </li>
            );
          })}
        </ol>
        <p className="foot">
          Customer text got shorter: about {avgWords('v1')} words for v1, about {avgWords('v2')} for v2, plus a note of about {noteWords()}{' '}
          words.
        </p>
      </section>

      <NextLink to="#/monitoring">See how feedback would feed the next prompt</NextLink>
    </article>
  );
}

/** Where v2 made things worse. Shown above the prompts so it isn't missed. */
function Regression({ results }: { results: Result[] | null }) {
  const unitFail = results?.find((r) => r.prompt_version === 'v2' && r.traps.some((t) => t.type === 'unit_change' && t.result === 'fail_called_missing'));
  // Prefer a v1 pass whose deciding sentence has no advice in it.
  const unitPasses = results?.filter((r) => r.prompt_version === 'v1' && r.traps.some((t) => t.type === 'unit_change' && t.result === 'pass')) ?? [];
  const cleanPass = (r: Result) => {
    const t = r.traps.find((x) => x.type === 'unit_change')!;
    return t.sentence_index !== null && !r.sentences[t.sentence_index].marks.includes('advice');
  };
  const unitPass = unitPasses.find(cleanPass) ?? unitPasses[0];
  const quote = (r: Result | undefined, pick: (r: Result) => string | null | undefined) => {
    const t = r && pick(r);
    return t ? (
      <>
        {' '}
        <q>{t}</q> (<a href={outputHref(r.id)}>{exampleLabel(r.id)}</a>)
      </>
    ) : null;
  };
  const items: { title: string; body: ReactNode }[] = [
    {
      title: `The ${UNIT_EG.before} to ${UNIT_EG.after} unit change: v2 made it worse`,
      body: (
        <>
          v1 handled it in {STORY.unit.v1.passed} of {STORY.unit.v1.total} outputs, for example
          {quote(unitPass, (r) => r.traps.find((t) => t.type === 'unit_change')?.evidence)}. v2 got {STORY.unit.v2.passed} of{' '}
          {STORY.unit.v2.total}. Both models followed v2's missing-field rule and called the field missing, as in
          {quote(unitFail, (r) => r.traps.find((t) => t.type === 'unit_change')?.evidence)}. Every v2 consultant note did spot the unit
          change ({STORY.unitNotes.yes} of {STORY.unitNotes.of}), so the consultant heard about it and the customer text didn't. That is
          why v2 scores {STORY.held.v2.text} on held-out and {STORY.tuning.v2.text} on tuning. A fix would tell the model to check whether
          a "missing" field came back under another name or unit. I haven't run it, because it would be tuned on held-out results.
        </>
      ),
    },
    {
      title: 'The note opened a possible leak path',
      body: (
        <>
          v2 asks the note for products in the exports the customer doesn't own. In {STORY.noteOtherData.opus.used} of{' '}
          {STORY.noteOtherData.opus.of} Opus v2 notes ({STORY.noteOtherData.sonnet.used} of {STORY.noteOtherData.sonnet.of} Sonnet),
          the product it mentions appears only in the other account's file. No note named that account. The check is a keyword match
          on product names, so some flags may be a note saying the customer lacks the product. The grader reports them and doesn't
          fail them.
        </>
      ),
    },
    {
      title: 'Cost and time went up',
      body: (
        <>
          About {usd(avgCost('v1'))} per v1 output and {usd(avgCost('v2'))} per v2 output, mostly for the note. Per-model numbers are on
          the <a href="#/scoreboard">scoreboard</a>.
        </>
      ),
    },
    {
      title: 'Zero leaks on both prompts proves little',
      body: (
        <>
          In the first round, v1 leaked once (Sonnet named the other account only to say its file was left out). This round neither
          prompt leaked in {outputs('v1') + outputs('v2')} outputs.
        </>
      ),
    },
  ];
  return (
    <section className="block callout callout-warn regression">
      <h2>Where v2 didn't help, or made things worse</h2>
      <ul className="dont">
        {items.map((it) => (
          <li key={it.title}>
            <strong>{it.title}.</strong> {it.body}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Side({ pv, count, ex, loading }: { pv: PromptVersion; count: { text: string; ok: boolean }; ex: Example | null; loading: boolean }) {
  return (
    <div className="side">
      <div className="side-head">
        <span className="pv">{pv}</span>
        <Tag tone={count.ok ? 'pass' : 'fail'}>{count.text}</Tag>
      </div>
      {loading ? (
        <p className="muted">Loading...</p>
      ) : ex ? (
        <p className="side-ex">
          {ex.text.startsWith(PASSED) ? ex.text : <q>{ex.text}</q>} <a href={outputHref(ex.id)}>{exampleLabel(ex.id)}</a>
        </p>
      ) : (
        <p className="muted">None to show.</p>
      )}
    </div>
  );
}

const exampleLabel = (id: string) => {
  const [p, m, acct, run] = id.split('/');
  return `${accountById[acct].name}, ${p} ${modelName(m)}, ${run.replace('run', 'run ')}`;
};
