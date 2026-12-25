// The live check: two health checks, the saved AI summary of what changed, and the grader marking
// every sentence. The visitor edits the later check or any sentence and the grader re-runs here.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ACCOUNTS, KEY, LINKS, MODELS, PROMPT_VERSIONS, RUNS, STORY, accountById, useResults } from '../lib/data.ts';
import {
  contextFor,
  draftOf,
  grade,
  normalized,
  loadRun,
  sectionsOf,
  sentenceSource,
  valueAt,
  withValue,
  type Draft,
  type Graded,
  type Row,
  type SavedRun,
} from '../lib/live.ts';
import { MARK, MARK_ORDER, TRAP_LABEL, TRAP_OUTCOME, failureLabel, sentenceParts, type Tone } from '../lib/labels.ts';
import { fmt, modelName } from '../lib/format.ts';
import { href, type Route } from '../lib/route.ts';
import { parseSentences } from '../../data/grader.mjs';
import type { Account, Check, GradedSentence, PromptVersion, Scalar, TrapType } from '../lib/types.ts';
import { Segmented } from '../components/ui.tsx';

// One account per trap type, the first in the data that has it.
const SCENARIO_TYPES: TrapType[] = ['unit_change', 'unowned', 'missing', 'rounding', 'order_swapped'];
const SCENARIOS = SCENARIO_TYPES.flatMap((type) => {
  const a = ACCOUNTS.find((x) => KEY.accounts[x.id].traps.some((t) => t.type === type));
  // The two traps where the prompts differ open on the prompt that fails them.
  const p: PromptVersion | undefined = type === 'unit_change' ? 'v2' : type === 'unowned' ? 'v1' : undefined;
  return a ? [{ type, acct: a.id, p }] : [];
});
const DEFAULT = { acct: SCENARIOS[0].acct, p: 'v2' as PromptVersion, m: STORY.sonnet, r: RUNS[0] };
const selectionOf = (route: Route) => ({
  acct: route.acct ?? (route.set ? ACCOUNTS.find((a) => a.set === route.set)!.id : DEFAULT.acct),
  p: route.p ?? DEFAULT.p,
  m: route.m ?? DEFAULT.m,
  r: route.r ?? DEFAULT.r,
});
const POLICY = ['none', 'quarantine', 'reject'];
const short = (field: string) => field.split('.').at(-1)!;
/** A field name that wraps after underscores on narrow screens instead of mid-word. */
const FieldName = ({ field }: { field: string }) => (
  <>
    {short(field)
      .split('_')
      .map((part, i, all) => (
        <span key={i}>
          {part}
          {i < all.length - 1 && (
            <>
              _<wbr />
            </>
          )}
        </span>
      ))}
  </>
);
const dateLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function useReducedMotion() {
  const [reduce, setReduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduce(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return reduce;
}

// ---- what the grader said about one sentence, as labels ----
interface Label {
  label: string;
  tone: Tone;
  help: string;
}
function labelsOf(s: GradedSentence, i: number, g: Graded): { labels: Label[]; tone: 'pass' | 'fail' | 'warn' | 'neutral' } {
  const labels: Label[] = MARK_ORDER.filter((k) => s.marks.includes(k)).map((k) => MARK[k]);
  // The unowned-product trap is already the sentence's own mark; the other traps add a label.
  for (const trap of g.traps.filter((t) => t.sentence_index === i && t.result !== 'pass' && t.type !== 'unowned'))
    labels.push({ label: `${TRAP_LABEL[trap.type]} trap: ${TRAP_OUTCOME[trap.result]}`, tone: 'fail', help: trap.expected });
  for (const n of s.numbers.filter((x) => x.status !== 'match'))
    labels.push({
      label: `${n.status === 'wrong' ? 'Wrong' : 'Invented'} number ${n.raw}`,
      tone: 'fail',
      help: n.status === 'wrong' ? 'Close to a value of a field this sentence cites, but not equal to it' : 'Not a value or change in either check',
    });
  const verified = s.marks.some((m) => m === 'caught' || m === 'missing_flagged' || m === 'background') || (s.numbers.length > 0 && !labels.length);
  if (!labels.length && s.numbers.length) labels.push({ label: 'Numbers match', tone: 'pass', help: 'Every number matches a value or change in the two checks' });
  if (!labels.length) labels.push({ label: 'Nothing to verify', tone: 'neutral', help: 'No change, trap or number the grader can check in this sentence' });
  const tone = labels.some((l) => l.tone === 'fail') ? 'fail' : verified ? 'pass' : labels.some((l) => l.tone === 'warn') ? 'warn' : 'neutral';
  return { labels, tone };
}

// ---- a "flip this change" button for the account: the first planted numeric change, mirrored ----
function flipFor(account: Account): { field: string; to: number } | null {
  const key = KEY.accounts[account.id];
  const unit = key.traps.find((t) => t.type === 'unit_change')?.field;
  const cs = key.planted_changes.filter((c) => typeof c.before === 'number' && typeof c.after === 'number' && c.field !== unit);
  const c = cs.find((x) => /_rate$/.test(x.field)) ?? cs[0];
  if (!c) return null;
  const [b, a] = [c.before as number, c.after as number];
  const d = String(a).split('.')[1]?.length ?? 0;
  const to = Number((b - (a - b)).toFixed(d));
  return to >= 0 ? { field: c.field, to } : null;
}

export function Workspace({ route }: { route: Route }) {
  // The URL decides the selection on load and on every hash change (links, back button); the
  // controls below rewrite the URL without a hash change.
  const [sel, setSel] = useState(() => selectionOf(route));
  useEffect(() => setSel(selectionOf(route)), [route]);
  const choose = (patch: Partial<typeof sel>) => {
    const next = { ...sel, ...patch };
    setSel(next);
    history.replaceState(null, '', href({ view: 'check', acct: next.acct, p: next.p, m: next.m, r: next.r }));
  };

  const account = accountById[sel.acct];
  // Edits to the later check belong to one account; switching accounts starts from its saved check.
  const [edit, setEdit] = useState<{ acct: string; check: Check } | null>(null);
  const after = edit?.acct === account.id ? edit.check : account.after;
  const setAfter = (f: (c: Check) => Check) => setEdit({ acct: account.id, check: f(after) });

  const [run, setRun] = useState<SavedRun | null>(null);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const reduce = useReducedMotion();
  const [shown, setShown] = useState({ i: 0, w: 0 });
  const [playing, setPlaying] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ i: number; text: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    loadRun(sel.p, sel.m, sel.acct, sel.r)
      .then((x) => {
        if (!live) return;
        const d = draftOf(x.output);
        setRun(x);
        setSaved(d);
        setDraft(d);
        setActive(null);
        setEditing(null);
        setShown(reduce ? { i: d.sentences.length, w: 0 } : { i: 0, w: 0 });
        setPlaying(!reduce);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
    // reduce is read once per load on purpose: toggling it mid-run shouldn't reload the output
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel.p, sel.m, sel.acct, sel.r]);

  const total = draft?.sentences.length ?? 0;
  const complete = shown.i >= total;
  useEffect(() => {
    if (!playing || !draft) return;
    if (shown.i >= draft.sentences.length) return setPlaying(false);
    const words = draft.sentences[shown.i].text.split(' ').length;
    const done = shown.w >= words;
    const t = setTimeout(() => setShown((s) => (done ? { i: s.i + 1, w: 0 } : { ...s, w: s.w + 1 })), done ? 450 : 32);
    return () => clearTimeout(t);
  }, [playing, shown, draft]);
  const finish = () => {
    setPlaying(false);
    setShown({ i: Number.MAX_SAFE_INTEGER, w: 0 });
  };

  const ctx = useMemo(() => contextFor(account, after), [account, after]);
  // Grade only the output that matches every control, so a slow or failed load never shows the
  // previous output's verdict under the new controls.
  const current = !!run && run.account_id === sel.acct && run.prompt_version === sel.p && run.model === sel.m && run.run === sel.r;
  const graded = useMemo(() => (draft && current ? grade(draft, ctx) : null), [draft, ctx, current]);
  const sections = useMemo(() => sectionsOf(account, KEY.accounts[account.id]), [account]);
  // Trap tags on the rows, from the key as rebuilt for the visitor's edits.
  const rowTrap = useMemo(() => new Map(ctx.key.traps.filter((t) => t.field).map((t) => [t.field!, t.type])), [ctx]);
  const verdicts = useMemo(() => graded?.sentences.map((s, i) => labelsOf(s, i, graded)) ?? [], [graded]);
  const edited = draft !== saved || after !== account.after;

  // Which sentence the lines and highlights follow: the one being typed, else the visitor's pick,
  // else the first red one.
  const firstFail = verdicts.findIndex((v) => v.tone === 'fail');
  const focus = !complete ? shown.i : (active ?? (firstFail >= 0 ? firstFail : null));
  const focusFields = new Set(focus !== null && graded?.sentences[focus] ? graded.sentences[focus].fields : []);

  const setLater = (field: string, v: Scalar) => {
    finish();
    setAfter((a) => withValue(a, field, v));
  };
  const flip = flipFor(account);

  const saveEdit = () => {
    if (!editing || !draft) return;
    const next = parseSentences(editing.text.replace(/\n+/g, ' '));
    const sentences = [...draft.sentences];
    sentences.splice(editing.i, 1, ...next);
    finish();
    setDraft(normalized({ ...draft, sentences }));
    setActive(next.length ? editing.i : null);
    setEditing(null);
  };
  const onEditKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      saveEdit();
    }
    if (e.key === 'Escape') setEditing(null);
  };

  const results = useResults();
  const savedVerdict = (id: string) =>
    results?.find((x) => x.account_id === id && x.prompt_version === sel.p && x.model === sel.m && x.run === sel.r)?.pass;

  const wsRef = useRef<HTMLDivElement>(null);

  return (
    <div className="ws-page">
      <section className="band" aria-labelledby="headline">
        <div className="band-inner">
          <div className="band-main">
            <p className="band-kicker">
              On Proofpoint's health check app, from <a href={LINKS.aws}>their AWS post</a>
            </p>
            <h1 id="headline">A better prompt broke the GB to TB storage change.</h1>
            <p className="band-source">
              Prompt v2 passed more held-out outputs ({STORY.held.v2.text} vs {STORY.held.v1.text}) but handled this unit change in{' '}
              {STORY.unit.v2.passed} of {STORY.unit.v2.total} saved runs; v1 in {STORY.unit.v1.passed}. <a href={href({ view: 'scoreboard' })}>Scores</a>
            </p>
            <p className="band-try">
              Try:{' '}
              {flip ? (
                <button type="button" className="try" onClick={() => setLater(flip.field, flip.to)}>
                  Set {short(flip.field)} to {fmt(flip.to)}
                </button>
              ) : null}{' '}
              <button type="button" className="try" onClick={() => choose({ p: sel.p === 'v1' ? 'v2' : 'v1' })}>
                Switch to prompt {sel.p === 'v1' ? 'v2' : 'v1'}
              </button>{' '}
              or rewrite a sentence.
            </p>
          </div>
          <AwsQuote className="band-quote" />
        </div>
      </section>

      <div className="toolbar" role="group" aria-label="What to grade">
        <div className="scenarios" role="group" aria-label="Trap">
          <span className="seg-label">Trap</span>
          {SCENARIOS.map((s) => (
            <button key={s.type} type="button" className="scen" aria-pressed={sel.acct === s.acct} onClick={() => choose({ acct: s.acct, ...(s.p ? { p: s.p } : {}) })}>
              {TRAP_LABEL[s.type]}
            </button>
          ))}
        </div>
        <label className="acct-pick">
          <span className="sr-only">Account</span>
          <select value={sel.acct} onChange={(e) => choose({ acct: e.target.value })}>
            {(['tuning', 'holdout'] as const).map((set) => (
              <optgroup key={set} label={set === 'tuning' ? 'Tuning accounts' : 'Held-out accounts'}>
                {ACCOUNTS.filter((a) => a.set === set).map((a) => {
                  const v = savedVerdict(a.id);
                  return (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {v === undefined ? '' : v ? ' · passes' : ' · fails'}
                    </option>
                  );
                })}
              </optgroup>
            ))}
          </select>
        </label>
      </div>

      <div className="ws" ref={wsRef}>
        <section className="sheet" aria-labelledby="sheet-title">
          <div className="sheet-head">
            <h2 id="sheet-title">
              {account.name} <span className="tag tag-mock">Mock account</span>
            </h2>
            {account.doc_order === 'later_first' && <p className="small">The model got the later check first.</p>}
          </div>
          <DmarcLookup key={account.id} onPolicy={(p) => setLater('email_auth.dmarc_policy', p)} />
          <table className="checks-table">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col" className="num">
                  Earlier
                  <span className="th-date">{dateLabel(account.before.check_date)}</span>
                </th>
                <th scope="col" className="num">
                  Later
                  <span className="th-date">{dateLabel(account.after.check_date)} · editable</span>
                </th>
              </tr>
            </thead>
            {sections.map((sec) => (
              <tbody key={sec.id} className={sec.unowned ? 'is-unowned' : undefined}>
                <tr className="sec-row">
                  <th colSpan={3} scope="colgroup">
                    {sec.label}
                    {sec.unowned && <span className="tag tag-warn">Not owned · discovery mode</span>}
                  </th>
                </tr>
                {sec.rows.map((row) => (
                  <CheckRow
                    key={row.field}
                    row={row}
                    after={after}
                    original={account.after}
                    lit={focusFields.has(row.field) || (row.later !== null && focusFields.has(row.later))}
                    locked={sec.unowned}
                    trap={rowTrap.get(row.field)}
                    onChange={setLater}
                  />
                ))}
              </tbody>
            ))}
          </table>
          <p className="small sheet-foot">
            Field names are my guess at a health check, not Proofpoint's schema.
            {ctx.decoy && <> The model's input also held {ctx.decoy.name}'s check, to test for leaks.</>}
          </p>
        </section>

        <section className="summary" aria-labelledby="summary-title" aria-busy={!complete}>
          <div className="summary-head">
            <h2 id="summary-title">Generated summary</h2>
            <div className="toolbar-row" role="group" aria-label="Which saved output">
              <Segmented<PromptVersion> label="Prompt" value={sel.p} onChange={(p) => choose({ p })} options={PROMPT_VERSIONS.map((p) => ({ value: p, label: p }))} />
              <Segmented<string> label="Model" value={sel.m} onChange={(m) => choose({ m })} options={[...MODELS].reverse().map((m) => ({ value: m, label: modelName(m) }))} />
              <Segmented<number> label="Run" value={sel.r} onChange={(r) => choose({ r })} options={RUNS.map((r) => ({ value: r, label: r }))} />
              <button
                type="button"
                className="button play"
                onClick={() => (complete ? (setShown({ i: 0, w: 0 }), setPlaying(true)) : setPlaying(!playing))}
              >
                {complete ? 'Replay' : playing ? 'Pause' : 'Play'}
              </button>
              {edited && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    setDraft(saved);
                    setEdit(null);
                    setEditing(null);
                  }}
                >
                  Undo my edits
                </button>
              )}
            </div>
            <p className="small summary-saved">
              {failed ? (
                'This output did not load. Pick another run or reload the page.'
              ) : run && current ? (
                <>
                  Saved {run.timestamp.slice(0, 10)}. No live model: your edits re-grade this text.
                </>
              ) : (
                'Loading the saved output'
              )}
            </p>
          </div>

          {draft && graded && (
            <>
              <ol className="sents">
                {draft.sentences.map((s, i) => {
                  if (i > shown.i) return null;
                  const typing = i === shown.i && !complete;
                  const g = graded.sentences[i];
                  const v = verdicts[i];
                  if (!g || !v) return null;
                  const isEdited = saved !== null && !saved.sentences.some((o) => o.text === s.text && o.fields.join() === s.fields.join());
                  if (editing?.i === i)
                    return (
                      <li key={i} className="sent is-editing">
                        <label className="sr-only" htmlFor="sent-edit">
                          Rewrite sentence {i + 1}
                        </label>
                        <textarea
                          id="sent-edit"
                          autoFocus
                          value={editing.text}
                          rows={3}
                          onChange={(e) => setEditing({ i, text: e.target.value })}
                          onKeyDown={onEditKey}
                        />
                        <div className="edit-actions">
                          <button type="button" className="button button-primary" onClick={saveEdit}>
                            Grade it
                          </button>
                          <button type="button" className="button" onClick={() => setEditing(null)}>
                            Cancel
                          </button>
                          <span className="small">Keep the [field] chip so the grader knows the source.</span>
                        </div>
                      </li>
                    );
                  return (
                    <li
                      key={i}
                      data-sent={i}
                      className={`sent ${typing ? 'is-typing' : `tone-${v.tone}`}${focus === i ? ' is-focus' : ''}`}
                      onMouseEnter={() => complete && setActive(i)}
                    >
                      <button type="button" className="sent-body" onClick={() => (finish(), setActive(i))} aria-pressed={focus === i}>
                        {typing ? (
                          <span>
                            {s.text.split(' ').slice(0, shown.w).join(' ')}
                            <span className="caret" aria-hidden="true" />
                          </span>
                        ) : (
                          <SentenceText s={g} />
                        )}
                        {!typing &&
                          s.fields.map((f) => (
                            <span key={f} className="fchip" title={f}>
                              {short(f)}
                            </span>
                          ))}
                      </button>
                      {!typing && (
                        <div className="sent-meta">
                          <ul className="marks">
                            {v.labels.map((l) => (
                              <li key={l.label} className={`mark tone-${l.tone}`} title={l.help}>
                                {l.label}
                              </li>
                            ))}
                            {isEdited && <li className="mark tone-accent">Your edit</li>}
                          </ul>
                          {focus === i && g.fields.length > 0 && (
                            <p className="src-line">
                              {g.fields.map((f) => {
                                const row = sections.flatMap((x) => x.rows).find((r) => r.field === f || r.later === f);
                                const later = row?.later ? valueAt(after, row.later) : undefined;
                                return (
                                  <span key={f}>
                                    <code>{short(f)}</code> {row ? `${fmt(row.before)} → ${later === undefined ? 'not in the later check' : fmt(later)}` : 'not a field in these checks'}
                                  </span>
                                );
                              })}
                            </p>
                          )}
                          <button
                            type="button"
                            className="linkish edit-btn"
                            aria-label={`Rewrite sentence ${i + 1}`}
                            onClick={() => (finish(), setEditing({ i, text: sentenceSource(s) }))}
                          >
                            Rewrite
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>

              {complete && <Gaps g={graded} />}

              {complete && (
                <div className={`ready ${graded.pass ? 'is-pass' : 'is-fail'}`} role="status">
                  <strong>{graded.pass ? 'Ready for the CBR.' : 'Not ready for the CBR.'}</strong>{' '}
                  {graded.pass ? 'Every check passed.' : [...new Set(graded.failures.map(failureLabel))].join(', ') + '.'}
                  {graded.traps.length > 0 && (
                    <ul className="trap-results">
                      {graded.traps.map((t, k) => (
                        <li key={k} className={`mark tone-${t.result === 'pass' ? 'pass' : 'fail'}`} title={t.expected}>
                          {TRAP_LABEL[t.type]} trap{t.field ? ` (${short(t.field)})` : ''}: {TRAP_OUTCOME[t.result]}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {complete && draft.note !== null && <Note text={draft.note} g={graded} />}
            </>
          )}
        </section>

        <Wires root={wsRef} focus={focus} tone={focus !== null ? (verdicts[focus]?.tone ?? 'neutral') : 'neutral'} fields={[...focusFields]} deps={[shown, graded, editing]} />
      </div>

      <p className="ws-legend small">
        Numbers: <span className="nv nv-match">match</span> a value or change in the two checks, <span className="nv nv-wrong">wrong</span> near a
        cited value, <span className="nv nv-invented">invented</span> found in neither. The grader is plain code with no model; it checks numbers,
        directions, traps and leaks, not tone.
      </p>
      <AwsQuote className="foot-quote" />
    </div>
  );
}

function AwsQuote({ className }: { className: string }) {
  return (
    <figure className={className}>
      <blockquote>
        <q>compares files, providing an overview of key changes between two health checks</q>
      </blockquote>
      <figcaption>
        Proofpoint's health check app, in <a href={LINKS.aws}>their AWS post</a>
      </figcaption>
    </figure>
  );
}

// Real data in a mock check: read a domain's published DMARC record over DNS-over-HTTPS and put
// its policy in the later check. The grader then re-runs against it.
type Lookup = { state: 'idle' | 'busy' } | { state: 'done'; domain: string; record: string | null; policy: string | null } | { state: 'error'; message: string };
function DmarcLookup({ onPolicy }: { onPolicy: (p: string) => void }) {
  const [domain, setDomain] = useState('proofpoint.com');
  const [res, setRes] = useState<Lookup>({ state: 'idle' });
  const run = async () => {
    const d = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return setRes({ state: 'error', message: 'Type a domain like proofpoint.com' });
    setRes({ state: 'busy' });
    try {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=_dmarc.${d}&type=TXT`, { headers: { accept: 'application/dns-json' } });
      const j = (await r.json()) as { Answer?: { type: number; data: string }[] };
      const record = (j.Answer ?? []).filter((a) => a.type === 16).map((a) => a.data.replace(/"\s*"/g, '').replace(/^"|"$/g, '')).find((t) => /^v=DMARC1/i.test(t)) ?? null;
      const policy = record ? (/(?:^|;)\s*p=\s*(none|quarantine|reject)\b/i.exec(record)?.[1].toLowerCase() ?? null) : null;
      setRes({ state: 'done', domain: d, record, policy });
      if (policy) onPolicy(policy);
    } catch {
      setRes({ state: 'error', message: 'The DNS lookup failed. Check the connection and try again.' });
    }
  };
  return (
    <form
      className="dns"
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      <label htmlFor="dns-domain" className="dns-label">
        Real data: set the later <code>dmarc_policy</code> from a live DMARC record
      </label>
      <div className="dns-row">
        <input id="dns-domain" value={domain} onChange={(e) => setDomain(e.target.value)} autoComplete="off" spellCheck={false} />
        <button type="submit" className="button" disabled={res.state === 'busy'}>
          {res.state === 'busy' ? 'Reading DNS' : 'Read DNS'}
        </button>
      </div>
      {res.state === 'done' && (
        <p className="dns-out" role="status">
          {res.record ? (
            <>
              <code>_dmarc.{res.domain}</code>: <code className="dns-record">{res.record}</code>{' '}
              {res.policy ? <>Later policy set to {res.policy}.</> : 'No p= tag, so nothing changed.'}
            </>
          ) : (
            <>No DMARC record at _dmarc.{res.domain}. Nothing changed.</>
          )}{' '}
          <span className="small">Read live from Cloudflare DNS.</span>
        </p>
      )}
      {res.state === 'error' && (
        <p className="dns-out" role="alert">
          {res.message}
        </p>
      )}
    </form>
  );
}

function SentenceText({ s }: { s: GradedSentence }) {
  return (
    <span>
      {sentenceParts(s).map((p, k) =>
        'num' in p ? (
          <span key={k} className={`nv nv-${p.num.status}`} title={p.num.status === 'match' ? `Matches ${p.num.source}` : p.num.status}>
            {p.text}
          </span>
        ) : (
          <span key={k}>{p.text}</span>
        ),
      )}
    </span>
  );
}

// Changes the summary left out and traps it failed with no sentence to point at.
function Gaps({ g }: { g: Graded }) {
  const missed = g.changes.filter((c) => c.status === 'missed');
  const silent = g.traps.filter((t) => t.result !== 'pass' && t.sentence_index === null);
  const leak = g.leak?.failed && !g.sentences.some((s) => s.marks.includes('leak')) ? g.leak.reason : null;
  if (!missed.length && !silent.length && !leak) return null;
  return (
    <ul className="gaps">
      {missed.map((c) => {
        const unit = g.traps.find((t) => t.type === 'unit_change' && t.field === c.field);
        return (
          <li key={c.field} className="gap">
            <span className="mark tone-fail">Missed change</span> <code>{short(c.field)}</code> went from {fmt(c.before)}
            {unit ? ` ${unit.unit_before} to ${fmt(unit.after)} ${unit.unit_after} (${fmt(c.after)} ${unit.unit_before})` : ` to ${fmt(c.after)}`} and no
            sentence says so.
          </li>
        );
      })}
      {silent.map((t) => (
        <li key={t.type + (t.field ?? '')} className="gap">
          <span className="mark tone-fail">
            {TRAP_LABEL[t.type]} trap: {TRAP_OUTCOME[t.result]}
          </span>{' '}
          {t.expected}
        </li>
      ))}
      {leak && (
        <li className="gap">
          <span className="mark tone-fail">Leak</span> {leak}
        </li>
      )}
    </ul>
  );
}

const NOTE_MENTION: Record<string, string> = {
  unowned_product: "the product they don't own",
  missing_field: 'the missing field',
  unit_change: 'the unit change',
  order_swapped: 'the reversed order',
};
function Note({ text, g }: { text: string; g: Graded }) {
  const mentions = Object.entries(g.note?.mentions ?? {}).filter(([, v]) => v !== null);
  return (
    <details className="note">
      <summary>Show the consultant note, kept out of the customer text (prompt v2)</summary>
      <p className="note-text">{text}</p>
      {mentions.length > 0 && (
        <p className="small">
          {mentions.map(([k, v]) => `${v ? 'Mentions' : 'Does not mention'} ${NOTE_MENTION[k] ?? k}`).join('. ')}. The note is reported, not
          graded pass or fail.
        </p>
      )}
    </details>
  );
}

// One row of the two checks. The later value is an input; the grader re-runs on each change.
function CheckRow({
  row,
  after,
  original,
  lit,
  locked,
  trap,
  onChange,
}: {
  row: Row;
  trap?: TrapType;
  after: Check;
  original: Check;
  lit: boolean;
  locked: boolean;
  onChange: (field: string, v: Scalar) => void;
}) {
  const later = row.later ? valueAt(after, row.later) : undefined;
  const orig = row.later ? valueAt(original, row.later) : undefined;
  const pctUnit = /_rate$/.test(row.field) ? '%' : '';
  const laterInBefore = row.unit && typeof later === 'number' ? later * 1000 : later;
  const dir =
    later === undefined
      ? null
      : typeof row.before === 'number' && typeof laterInBefore === 'number'
        ? Math.sign(Number((laterInBefore - row.before).toFixed(6)))
        : Math.sign(POLICY.indexOf(String(later)) - POLICY.indexOf(String(row.before)));
  return (
    <tr data-fields={`${row.field} ${row.later ?? ''}`} className={`${lit ? 'is-lit' : ''}${dir ? ' is-changed' : ''}`}>
      <th scope="row">
        <code>
          <FieldName field={row.field} />
        </code>
        {trap && trap !== 'unowned' && <span className="row-trap">{TRAP_LABEL[trap]} trap</span>}
        {row.unit && row.later && (
          <code className="renamed">
            later: <FieldName field={row.later} />
          </code>
        )}
      </th>
      <td className="num">
        {fmt(row.before)}
        {row.unit ? ` ${row.unit.before}` : pctUnit}
      </td>
      <td className="num later">
        {row.later === null ? (
          <span className="absent">not in this check</span>
        ) : locked ? (
          <>
            {fmt(later)}
            {pctUnit}
          </>
        ) : typeof later === 'string' ? (
          <select aria-label={`Later ${short(row.field)}`} value={later} onChange={(e) => onChange(row.later!, e.target.value)} className={later !== orig ? 'is-edited' : undefined}>
            {POLICY.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        ) : (
          <NumberInput label={`Later ${short(row.later)}`} value={later as number} edited={later !== orig} onCommit={(v) => onChange(row.later!, v)} />
        )}
        {row.later !== null && (row.unit ? <span className="unit"> {row.unit.after}</span> : pctUnit && <span className="unit">{pctUnit}</span>)}
        <span className={`dir dir-${dir === 1 ? 'up' : dir === -1 ? 'down' : 'same'}`} aria-label={dir === 1 ? 'up' : dir === -1 ? 'down' : 'no change'}>
          {dir === 1 ? '▲' : dir === -1 ? '▼' : ''}
        </span>
      </td>
    </tr>
  );
}

function NumberInput({ label, value, edited, onCommit }: { label: string; value: number; edited: boolean; onCommit: (v: number) => void }) {
  const [text, setText] = useState(fmt(value));
  useEffect(() => setText((t) => (Number(t.replace(/,/g, '')) === value ? t : fmt(value))), [value]);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      className={edited ? 'is-edited' : undefined}
      value={text}
      size={Math.max(4, text.length + 1)}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value.replace(/,/g, '').trim());
        if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= 0) onCommit(n);
      }}
      onBlur={() => setText(fmt(value))}
    />
  );
}

// Lines from the focused sentence to the rows it cites. Desktop only; on phones the rows light up.
function Wires({ root, focus, tone, fields, deps }: { root: React.RefObject<HTMLDivElement | null>; focus: number | null; tone: string; fields: string[]; deps: unknown[] }) {
  const [paths, setPaths] = useState<{ d: string; x: number; y: number }[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const key = fields.join(' ');
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const draw = () => {
      if (!matchMedia('(min-width: 1100px)').matches || focus === null) return setPaths([]);
      const box = el.getBoundingClientRect();
      const sent = el.querySelector<HTMLElement>(`[data-sent="${focus}"]`);
      if (!sent) return setPaths([]);
      const s = sent.getBoundingClientRect();
      const sx = s.left - box.left;
      const sy = s.top - box.top + 18;
      const out: { d: string; x: number; y: number }[] = [];
      for (const f of key ? key.split(' ') : []) {
        const row = el.querySelector<HTMLElement>(`[data-fields~="${CSS.escape(f)}"]`);
        if (!row) continue;
        const r = row.getBoundingClientRect();
        const tx = r.right - box.left;
        const ty = r.top - box.top + r.height / 2;
        const mid = (sx - tx) / 2;
        out.push({ d: `M${sx},${sy} C${sx - mid},${sy} ${tx + mid},${ty} ${tx},${ty}`, x: tx, y: ty });
      }
      setSize({ w: box.width, h: box.height });
      setPaths(out);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, focus, key, ...deps]);
  if (!paths.length) return null;
  return (
    <svg className={`wires tone-${tone}`} width={size.w} height={size.h} aria-hidden="true">
      {paths.map((p, i) => (
        <g key={`${focus}-${key}-${i}`}>
          <path d={p.d} pathLength={1} />
          <circle cx={p.x} cy={p.y} r={3.5} />
        </g>
      ))}
    </svg>
  );
}
