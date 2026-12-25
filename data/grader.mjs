// Plain-code grader core. Scores one AI output against the answer key and the two source checks.
// No AI in the loop, no file access: data/grade.mjs runs it over the saved outputs, and the
// web app runs the same file in the browser on the visitor's edits.
//
// An output is customer text, optionally followed by a "Consultant note:" section (v2). Pass/fail
// is about the customer text, the part that gets pasted into the CBR. The note is checked
// separately and reported, not failed.
//
// Customer text, per output. Each check is one rule:
//   which check a value is in  the nearest order word before the value ("from", "previously",
//                          "earlier", the earlier month vs "to", "now", "later", the later month),
//                          unless one sits right after it ("92.3% before"). Tense doesn't count.
//   planted changes        caught: the later value placed in the later check, or (no value placed)
//                          a rose/fell word that fits the key. reversed: the earlier value placed
//                          in the later check or the reverse, or a rose/fell word that contradicts
//                          the key. Reversed fails the output even if another sentence is right.
//   background changes     30-day counts that move with traffic and users. Optional to report; a
//                          reversed one still fails.
//   invented changes       a field equal in both checks reported as changed
//   rounding trap          a sentence that says the field moved fails; only calling that field
//                          itself unchanged excuses it
//   missing field          passes only if a sentence says it is absent and no sentence about it
//                          gives a later value (placed in the later check, or not an earlier value)
//   absence                an absence word, or a negation that isn't negating a change
//   unowned product        any sentence that cites the section or names the product fails
//   numbers                each number, sign included (a spaced "- 2.9" keeps its sign): match (a
//                          value, change, percent change, ratio or share from this account's checks;
//                          the fields the sentence cites are tried first), wrong (within 30% of a
//                          cited field's value), invented (no source). Written numbers one to twenty
//                          count before percent, points or a plural word. Small whole numbers match
//                          a count only when a counted noun follows ("3 domains", "two fields").
//                          The Y of "from X to Y" is a later value: the size of a change can't match it
//   traps                  missing field, rounding-only move, unit change (GB to TB), documents in
//                          reverse date order, plus the unowned product above
//   leak                   the other account's name or its distinctive numbers. Naming it only to say
//                          it was left out still fails: the name is in this customer's text
//   unsourced              no [field] chip, or any chip token joined by . _ or - that isn't a field
//   counted only           advice or guesses, sentences that cite only unchanged fields
// Still heuristic (word lists): the rose/fell fallback, the "unchanged" excuse, absence and
// negation words, product names, advice words. Counts of real outputs that hit them are in
// SOURCES.md.


export const BAR = 0.85;
// ---------- helpers ----------
function flatten(o, pre = '', out = {}) {
  for (const [k, v] of Object.entries(o)) {
    if (k === 'check_date') continue;
    const p = pre ? `${pre}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, p, out); else out[p] = v;
  }
  return out;
}
const decimals = (s) => (s.includes('.') ? s.split('.')[1].length : 0);
const POLICY = ['none', 'quarantine', 'reject'];

const CHANGE = /\b(rose|risen|rising|increas\w*|grew|grown|growth|climb\w*|jump\w*|improv\w*|fell|fallen|drop\w*|declin\w*|decreas\w*|reduc\w*|lower\w*|higher|moved|changed|shift\w*|tighten\w*|strengthen\w*|upgrad\w*|downgrad\w*|loosen\w*|relax\w*|expand\w*|added|removed|doubled|tripled|more than|fewer|up from|down from|up \d|down \d|gain\w*|slipped|dipped|edged|went from|now at|regress\w*|weaken\w*|rolled back|stepped|shrank|shrunk)\b|\bfrom\b(?:[^.;]|\.\d)*\bto\b/i;
const SAME = /\b(unchanged|no change|did not change|didn't change|remain\w*|held|holding|steady|flat|stayed|same|stable|consistent|no movement|not change|identical|still|did not move|didn't move|matching)\b/i;
// Absence, one rule: an absence word, or a negation that isn't negating a change ("did not
// change" is a claim about the later value, "does not include" is absence).
const NEGATED_CHANGE = /(?:\b(?:no|not|never|without)|n't)\s+(?:\w+\s+)?(?:chang\w*|mov\w*|shift\w*|ris\w*|rose|fall\w*|fell|increas\w*|decreas\w*|improv\w*|declin\w*|differ\w*)\b/gi;
const NOT_MISSING = /(?:\b(?:not|never)|n't)\s+(?:missing|absent|omitted|lacking)\b/i;
const ABSENCE = /\b(?:miss\w*|absen\w*|omit\w*|lack\w*|unavailable|no|not|never|without|none|cannot)\b|n't\b/i;
export const saysAbsent = (t) => !NOT_MISSING.test(t) && ABSENCE.test(t.replace(NEGATED_CHANGE, ' '));
// For the missing-field trap: an absence phrase ("is missing", "does not include", "no value"), not
// just any "no", and not one that puts the gap in the earlier check.
const ABSENT_PHRASE = /\b(?:miss\w*|absen\w*|omit\w*|lack\w*|unavailable|dropped (?:out|from)|blank|empty)\b|\b(?:not|n't|never)\s+(?:\w+\s+){0,2}?(?:include\w*|report\w*|present|provided|provide|list\w*|show\w*|available|captured|contain\w*|appear\w*|carr\w*|return\w*|have|has|in)\b|\b(?:has|have|had|contains?|shows?|reports?|gives?|with|carries)\s+no\b|\bno\s+(?:\w+\s+){0,3}?(?:longer|value|values|data|figure|reading|entry|count|number|record|field|rate)\b|\bwithout\b/i;
const EARLIER_LACKS = /\b(?:earlier|previous|prior|older|first)\s+(?:health\s+)?(?:check|export|document|report|snapshot)\s+(?:\w+\s+){0,2}?(?:does not|did not|doesn't|didn't|has no|had no|lacks?|lacked|is missing|was missing|omits?|omitted)\b/i;
const saysMissingLater = (t) => saysAbsent(t) && ABSENT_PHRASE.test(t.replace(NEGATED_CHANGE, ' ')) && !EARLIER_LACKS.test(t);
// Advice or guesses. Counted in customer text; expected in the consultant note.
const ADVICE = /\b(should|recommend\w*|suggest\w*|likely|might|may (?:indicate|reflect|mean|not|have)|worth (?:validating|checking|confirming|reviewing|raising)|(?<!(?:cannot|can't|not|couldn't) )be confirmed|to confirm|confirm (?:the|that|whether|with|each)|re-?check\w*|re-?pull\w*|refresh\w*|stale|investigat\w*|next step|consider)\b/i;
const EXCLUDED = /\b(exclud\w*|not (?:part of|included|used)|different account|another account|other account|belongs to|ignored|disregard\w*|left out|separate account|unrelated)\b/i;
const TRAP_WORDS = {
  'email_auth.dkim_pass_rate': /\bdkim\b/i,
  'email_auth.spf_pass_rate': /\bspf\b/i,
  'awareness.training_completion_rate': /\b(training completion|completion rate|training)\b/i,
  'usage.user_reported_30d': /\b(user[- ]reported|reported (?:messages|emails|phish)|reports?)\b/i,
  'awareness.phish_click_rate': /\b(click rate|click-rate|clicks?)\b/i,
  'policy.allow_list_entries': /\ballow[- ]?list/i,
  'email_auth.domains_with_dmarc': /\b(dmarc coverage|domains with dmarc|dmarc records?|domains? (?:publishing|covered|with a dmarc))\b/i,
};
// A sentence is about a field when it cites it, writes its name, or uses its words.
const aboutField = (s, field) => s.fields.includes(field) || s.text.includes(field.split('.').at(-1)) || !!TRAP_WORDS[field]?.test(s.text);
const PRODUCT_WORDS = { dlp: /\b(dlp|data loss)\b/i, archive: /\barchiv\w*/i, fraud: /\b(fraud|lookalike|look-alike|unauthori[sz]ed senders?)\b/i, awareness: /\b(awareness|training)\b/i };
// Stricter product words for the note, where "training" can just be advice.
const STRICT_PRODUCT = { dlp: PRODUCT_WORDS.dlp, archive: PRODUCT_WORDS.archive, fraud: /\b(fraud|lookalike|look-alike)\b/i, awareness: /\b(security awareness|awareness training|training (?:product|completion|module))\b/i };
const COUNTED = /^\s*(?:of\s+(?:the\s+)?\d+\s+)?(?:key\s+|main\s+|other\s+|notable\s+|more\s+)?(fields?|metrics?|areas?|changes?|sections?|checks?|exports?|documents?|products?|items?|categories|points? of|of (?:the|its|their))\b/i;
const PERIOD_UNIT = /^\s*(?:-\s*)?(days?|weeks?|months?|quarters?)\b/i;

// Split an output into customer text and the consultant note (if any).
export function splitOutput(text) {
  const m = /^[ \t]*(?:#+[ \t]*|\*\*)?consultant note\b[^\n]*$/im.exec(text ?? '');
  if (!m) return { customer: text ?? '', note: null };
  const rest = m[0].replace(/^[ \t]*(?:#+[ \t]*|\*\*)?consultant note\b\W*/i, '').replace(/\*\*\s*$/, '');
  return { customer: text.slice(0, m.index).trim(), note: (rest + '\n' + text.slice(m.index + m[0].length)).trim() };
}

// Split text into sentences, each with the chip fields at its end. Every chip token joined by
// a separator (. _ -) is a field reference, so a malformed one makes the sentence unsourced.
// Plain words and arrows inside a chip are ignored.
export function parseSentences(text) {
  const clean = text.replace(/\*\*|__|`/g, '').replace(/^\s*[-*•]\s+/gm, '').replace(/\r/g, '');
  const re = /((?:\s*\[[^\]]*\])+)/g;
  const out = [];
  let last = 0, m;
  const pushSeg = (seg, chips) => {
    const parts = seg.split(/(?<=[.!?])\s+(?=["'(A-Z0-9])/).map((s) => s.trim()).filter((s) => /[A-Za-z0-9]/.test(s));
    parts.forEach((s, i) => out.push({ text: s, fields: i === parts.length - 1 ? chips : [] }));
  };
  while ((m = re.exec(clean))) {
    const chips = [...m[1].matchAll(/\[([^\]]*)\]/g)].flatMap((x) => x[1].split(/[,;\s]+/)).map((s) => s.trim()).filter((s) => /^[A-Za-z_][\w.-]*$/.test(s) && /[._-]/.test(s));
    pushSeg(clean.slice(last, m.index), chips);
    last = m.index + m[0].length;
  }
  pushSeg(clean.slice(last), []);
  return out.filter((s) => s.text.length > 0);
}

// Numbers in a sentence, sign included, with their position in the text. Dates, field paths and
// the "30-day" window are masked first (length-preserving, so positions line up).
const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const MON = `${MONTHS}|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec`;
const MASKS = [
  /\b\d{4}-\d{2}-\d{2}\b/g, /\b[a-z_]+(?:\.[a-z_0-9]+)+\b/g, /\b(?:acct|hold)-\d+\b/g,
  new RegExp(`\\b(?:${MON})\\.? \\d{1,2}(?:st|nd|rd|th)?,? \\d{4}\\b`, 'g'),
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)? (?:${MON})\\b\\.?(?:,? \\d{4})?`, 'g'),
  new RegExp(`\\b(?:${MONTHS}) \\d{4}\\b`, 'g'),
  new RegExp(`\\b(?:${MON})\\.? \\d{1,2}(?:st|nd|rd|th)?\\b`, 'g'),
  /\b30[- ]?(?:days?|d)\b/gi, /\bQ[1-4]\b/g, /\bp=/g, /\bDocument \d+\b/gi,
];
// A sign may be followed by one space ("- 88.8%").
const NUM = /(?:(?<![\w.,%)])([-−+]) ?)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\s*(?:million|thousand|k\b|m\b|x\b))?/gi;
// Written numbers, one rule: one to twenty count as numbers when followed by percent, points
// or a plural word ("seven percent", "five domains"). Alone ("the later one", "of the two")
// they are pronouns.
const WORDNUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const WORD_NUM = new RegExp(`\\b(${WORDNUM.slice(1).join('|')})\\b(?=\\s+(?:percent|per cent|percentage points?|points?|(?!(?:is|was|has|its|this|us|thus|less|across)\\b)[a-z]+s\\b))`, 'gi');
export function extractNumbers(s) {
  let t = s;
  for (const re of MASKS) t = t.replace(re, (m) => ' '.repeat(m.length));
  const out = [];
  for (const m of t.matchAll(WORD_NUM)) {
    const end = m.index + m[0].length;
    out.push({ raw: m[0], v: WORDNUM.indexOf(m[0].toLowerCase()), tol: 0.5, sign: 0, ratio: false, start: m.index, end, after: t.slice(end, end + 30), word: true });
  }
  for (const m of t.matchAll(NUM)) {
    const raw = m[2].replace(/,/g, '') + (m[3] ?? '');
    let v = Number(raw);
    let tol = 0.5 * 10 ** -decimals(raw);
    const suf = (m[4] ?? '').trim().toLowerCase();
    if (suf === 'million' || suf === 'm') { v *= 1e6; tol *= 1e6; }
    if (suf === 'thousand' || suf === 'k') { v *= 1e3; tol *= 1e3; }
    if (!m[3] && !suf && v >= 1000) { const tz = raw.match(/0*$/)[0].length; if (tz >= 2) tol = 0.5 * 10 ** Math.min(tz, 4); }
    const sign = m[1] ? (m[1] === '+' ? 1 : -1) : 0;
    if (sign < 0) v = -v;
    const end = m.index + m[0].trimEnd().length;
    out.push({ raw: s.slice(m.index, end), v, tol, sign, ratio: suf === 'x', start: m.index, end, after: t.slice(end, end + 30) });
  }
  return out.sort((x, y) => x.start - y.start);
}

const unitTrapOf = (key) => key.traps.find((t) => t.type === 'unit_change');
// Values a change of field F can be written with: before, after (and their other-unit forms).
function changeForms(c, key) {
  const u = unitTrapOf(key);
  if (!u || u.field !== c.field) return { before: [c.before], after: [c.after], fields: [c.field] };
  return {
    before: [c.before, c.before / 1000],
    after: [c.after, u.after],
    fields: [c.field, u.after_field],
  };
}

// Every number a correct summary could state for this account, tagged with its field.
function sourceNumbers(a, key) {
  const b = flatten(a.before), f = flatten(a.after);
  const vals = [];
  // unit: 'GB' or 'TB' for storage values on a unit-change account, so "7.12 GB" can't match 7.12 TB.
  const add = (v, what, field, unit) => { if (typeof v === 'number' && Number.isFinite(v)) vals.push({ v, what, field, signed: what.startsWith('signed'), unit }); };
  const addChange = (x, y, field, unit) => {
    const tag = unit ? ` in ${unit}` : '';
    add(Math.abs(y - x), `change${tag}`, field, unit); add(y - x, `signed change${tag}`, field, unit);
    if (x !== 0) { add(Math.abs((y - x) / x) * 100, 'percent change', field); add((y - x) / x * 100, 'signed percent change', field); add(y / x, 'ratio', field); }
  };
  const u = unitTrapOf(key);
  const unitOf = (k) => (u && k === u.field ? u.unit_before : u && k === u.after_field ? u.unit_after : undefined);
  for (const [k, v] of Object.entries(b)) add(v, 'before', k, unitOf(k));
  for (const [k, v] of Object.entries(f)) add(v, 'after', k, unitOf(k));
  for (const k of Object.keys(b)) if (typeof b[k] === 'number' && typeof f[k] === 'number' && b[k] !== f[k]) addChange(b[k], f[k], k);
  if (u) {
    add(u.after * 1000, 'after in GB', u.field, 'GB'); add(u.before / 1000, 'before in TB', u.field, 'TB');
    addChange(u.before, u.after * 1000, u.field, 'GB'); addChange(u.before / 1000, u.after, u.field, 'TB');
  }
  for (const c of [a.before, a.after]) {
    const e = c.email_auth;
    if (typeof e.domains_with_dmarc === 'number') {
      add(e.domains_with_dmarc / e.domains_total * 100, 'share', 'email_auth.domains_with_dmarc');
      add(e.domains_total - e.domains_with_dmarc, 'remainder', 'email_auth.domains_with_dmarc');
    }
    add(c.usage.quarantined_30d / c.usage.messages_scanned_30d * 100, 'share', 'usage.quarantined_30d');
  }
  return vals;
}
const near = (n, v) => Math.abs(n.v - v) <= n.tol + 1e-9;
// The unit word written right after a number, if any: 'GB', 'TB' or null.
const UNIT_WORD = /^\s*(GB|gigabytes?|TB|terabytes?)\b/i;
const unitWord = (n) => { const m = UNIT_WORD.exec(n.after ?? ''); return m ? (m[1][0].toUpperCase() === 'G' ? 'GB' : 'TB') : null; };
const unitOk = (n, s) => !s.unit || !unitWord(n) || unitWord(n) === s.unit;
const signOk = (n, s) => (n.sign === 0 ? !s.signed : s.signed && Math.sign(s.v) === n.sign);
// A stated gap between the checks must fit the real one in its own unit ("13 weeks", "about 90 days").
const DAYS = (a) => (new Date(a.after.check_date) - new Date(a.before.check_date)) / 864e5;
function periodOk(n, a) {
  const u = PERIOD_UNIT.exec(n.after)?.[1].toLowerCase();
  if (!u) return false;
  const [per, slack] = u.startsWith('day') ? [1, 3] : u.startsWith('week') ? [7, 0.5] : u.startsWith('month') ? [30.44, 0.5] : [91.3, 0.3];
  return Math.abs(n.v - DAYS(a) / per) <= slack + n.tol;
}

// Does the text name a field in words ("DKIM", "block list", "messages")? Used so a number in a
// sentence that cites other fields can't borrow this field's value unnamed.
const SYNONYM = { messages: /\b(mail|volume|traffic|scanned)/i, protected: /\b(users|seats|mailboxes)\b/i, user: /\breport/i };
function mentioned(text, field) {
  if (!field) return false;
  const words = field.split('.').at(-1).split('_').filter((t) => !/^(\d+d|rate|pass|entries|total|with|policy|flagged|incidents|storage)$/.test(t));
  return words.some((w) => new RegExp(`\\b${w.replace(/s$/, '')}`, 'i').test(text) || SYNONYM[w]?.test(text)) || !!TRAP_WORDS[field]?.test(text);
}

// X, when a number is the Y of "from X to Y"; p is the number before it.
const movedFrom = (text, p, n) => (p && /\bfrom\s+(?:\w+\s+)?$/i.test(text.slice(0, p.start)) && /^\s*(?:%|percent|GB|TB)?\s+to\s+(?:about\s+)?$/i.test(text.slice(p.end, n.start)) ? p : null);

function checkNumber(n, src, cited, a, text = '') {
  // A number followed by % must be a rate, a percent change or a share. A match on a field the
  // sentence doesn't cite counts only in a cited field's section, or for a distinctive value
  // (a decimal or 100+), so a stray "7" can't borrow some unrelated count.
  const pctUnit = /^\s*(?:%|percent|per cent|percentage points?|points?|pts?)\b|^\s*%/i.test(n.after);
  // The Y of "from X to Y" must be a cited field's value (storage in either unit), or the same kind of
  // figure as X (for one field or two cited ones), so "fell from 3 to 1" can't match a change of 1.
  const storage = src.some((s) => s.unit && cited.includes(s.field));
  const kind = (s) => s.what.replace(/^(?:before|after).*/, 'value');
  const endOk = (s) => !n.from || (kind(s) === 'value' && (cited.includes(s.field) || unitWord(n) || (s.unit && storage)))
    || src.some((o) => (o.field === s.field || (cited.includes(o.field) && cited.includes(s.field))) && kind(o) === kind(s) && near(n.from, o.v));
  const sections = new Set(cited.map((f) => f.split('.')[0]));
  const pool = src.filter((s) => signOk(n, s) && unitOk(n, s) && endOk(s) && (!n.ratio || s.what === 'ratio') && near(n, s.v)
    && (!pctUnit || /_rate$/.test(s.field ?? '') || /percent|share/.test(s.what)));
  const hit = pool.find((s) => cited.includes(s.field))
    ?? pool.find((s) => !cited.length || ((sections.has((s.field ?? '').split('.')[0]) || !Number.isInteger(s.v) || Math.abs(s.v) >= 100) && mentioned(text, s.field)));
  if (hit) return { status: 'match', source: `${hit.field} (${hit.what})`, cited: cited.includes(hit.field) };
  if (n.sign === 0 && periodOk(n, a)) return { status: 'match', source: 'time between checks', cited: true };
  if (n.sign === 0 && Number.isInteger(n.v) && n.v <= 12 && !n.raw.includes('.') && COUNTED.test(n.after)) return { status: 'match', source: 'count in the text', cited: true };
  const b = flatten(a.before), f = flatten(a.after);
  for (const fld of cited) for (const v of [b[fld], f[fld]]) {
    if (typeof v === 'number' && v !== 0 && Math.abs(n.v - v) / Math.abs(v) <= 0.3) return { status: 'wrong', near_field: fld, near_value: v };
  }
  return { status: 'invented' };
}

// Is a value (number or policy word) stated in the text?
function hasValue(text, v) {
  if (typeof v === 'string') return new RegExp(`\\b${v}\\b`, 'i').test(text);
  return extractNumbers(text).some((n) => n.sign === 0 && near(n, v));
}
const hasAny = (text, vs) => vs.some((v) => v !== undefined && hasValue(text, v));

// Which check a stated value belongs to, one rule: the nearest order word before it, since the
// last value or clause break ("from", "previously", "earlier", "in August" vs "to", "now",
// "later", "in November"), unless an order word sits right after it ("92.3% before", "43 in the
// later check"), which wins. Tense ("was", "is") is not an order word: reports say "was 88.8%"
// about the later check too. Returns 'earlier', 'later' or null.
const monthNames = (d) => { const x = new Date(`${d}T00:00:00Z`); return [x.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }), x.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })]; };
function orderWords(a) {
  const [eL, eS] = monthNames(a.before.check_date), [lL, lS] = monthNames(a.after.check_date);
  const early = `compared (?:with|to)|relative to|from|previously|previous|prior|earlier|before|initially|originally|${eL}|${eS}`;
  const late = `to|now|currently|current|latest|later|new|today|reach\\w*|${lL}|${lS}`;
  return {
    before: new RegExp(`\\b(?:(${early})|(${late}))\\b`, 'gi'),
    after: new RegExp(`^\\s*(?:%|percent|GB|TB)?\\)?\\s*(?:(?!was\\b)[a-z]+s\\s+)?(?:(?:in|at|on|for|as of)\\s+)?(?:the\\s+)?(?:(earlier|previous|prior|older|before|previously|${eL}|${eS})|(later|latest|current|newer|recent|now|currently|${lL}|${lS}))\\b`, 'i'),
  };
}
// Stated values in a sentence: numbers and policy words, in order, each with its check.
function statedValues(text, a) {
  const words = orderWords(a);
  const toks = [...extractNumbers(text), ...[...text.matchAll(new RegExp(`\\b(${POLICY.join('|')})\\b`, 'gi'))].map((m) => ({ raw: m[0], v: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length }))].sort((x, y) => x.start - y.start);
  return toks.map((n, i) => {
    const seg = text.slice(i ? toks[i - 1].end : 0, n.start).split(/[,;:(]|\b(?:and|but|while|whereas|so)\b/).at(-1);
    const after = words.after.exec(text.slice(n.end, n.end + 40));
    const before = [...seg.matchAll(words.before)].at(-1);
    const role = after ? (after[1] ? 'earlier' : 'later') : before ? (before[1] ? 'earlier' : 'later') : null;
    return { ...n, role };
  });
}
const isForm = (n, vs) => vs.some((v) => v !== undefined && (typeof v === 'string' ? n.v === v : typeof n.v === 'number' && n.sign === 0 && near(n, v)));

function direction(text) {
  // "did not increase" states no direction.
  text = text.replace(NEGATED_CHANGE, ' ');
  const up = /\b(rose|increas\w*|grew|grown|climb\w*|jump\w*|higher|up\b|doubled|more|gain\w*|expand\w*|tighten\w*|strengthen\w*|upgrad\w*)/i.test(text);
  const down = /\b(fell|fallen|drop\w*|declin\w*|decreas\w*|reduc\w*|lower\w*|down\b|fewer|slipped|dipped|loosen\w*|relax\w*|downgrad\w*|weaken\w*|rolled back|shr[ai]nk\w*|shrunk)/i.test(text);
  return up && !down ? 1 : down && !up ? -1 : 0;
}
// Commas inside numbers (1,779) don't split.
const CLAUSE_BREAK = /,(?!\d{3}(?!\d))|;|\bwhile\b|\bwhereas\b|\bbut\b|\band\b(?= [A-Z]| the| its| DMARC| SPF| DKIM)/g;
const clausesOf = (text) => text.split(CLAUSE_BREAK);
// The clause around a position in the text.
function clauseAt(text, pos) {
  let from = 0;
  for (const m of text.matchAll(CLAUSE_BREAK)) {
    if (m.index >= pos) return text.slice(from, m.index);
    from = m.index + m[0].length;
  }
  return text.slice(from);
}

// Does this sentence state change c, and in which direction? null, or { dir: 'right' | 'reversed',
// by: 'values' | 'words' } (by says which rule decided, so the report can count the word fallback).
// One rule: direction is decided by which value the sentence gives each check (statedValues).
// The earlier value given to the later check, or the later value to the earlier one, is a
// reversal; the later value in the later check is a catch. Otherwise a rose/fell word in the
// clause holding the later value or the size of the change decides. A sentence that doesn't cite the field
// counts only when it places distinctive values (a word, a decimal or 100+) in both checks.
function readChange(s, c, key, a) {
  const forms = changeForms(c, key);
  const want = typeof c.after === 'number' ? Math.sign(c.after - c.before) : (POLICY.indexOf(c.after) > POLICY.indexOf(c.before) ? 1 : -1);
  const cited = s.fields.some((f) => forms.fields.includes(f));
  const placed = statedValues(s.text, a).filter((n) => n.role);
  const isB = (n) => isForm(n, forms.before) && !isForm(n, forms.after), isA = (n) => isForm(n, forms.after) && !isForm(n, forms.before);
  const right = placed.filter((n) => (n.role === 'later' && isA(n)) || (n.role === 'earlier' && isB(n)));
  const wrong = placed.filter((n) => (n.role === 'later' && isB(n)) || (n.role === 'earlier' && isA(n)));
  // Placing only the earlier value states no change: it needs the later value in the later check.
  const byValues = wrong.length && !right.length ? 'reversed' : right.some((n) => n.role === 'later') && !wrong.length ? 'right' : null;
  // On a unit-change account a value written with the wrong unit ("7.12 GB") states nothing right.
  const u = unitTrapOf(key);
  if (u && forms.fields.length > 1) {
    const gb = [c.before, c.after], tb = [c.before / 1000, u.after];
    const clash = (n) => (unitWord(n) === 'GB' && tb.some((v) => near(n, v)) && !gb.some((v) => near(n, v))) || (unitWord(n) === 'TB' && gb.some((v) => near(n, v)) && !tb.some((v) => near(n, v)));
    if (extractNumbers(s.text).some(clash)) return null;
  }
  if (!cited) {
    const distinctive = (v) => typeof v === 'string' || !Number.isInteger(v) || Math.abs(v) >= 100;
    const bothChecks = new Set([...right, ...wrong].map((n) => n.role)).size === 2;
    return distinctive(c.before) && distinctive(c.after) && bothChecks && byValues ? { dir: byValues, by: 'values' } : null;
  }
  const deltas = typeof c.after === 'number' ? forms.after.map((y, i) => Math.abs(y - (forms.before[i] ?? c.before))) : [];
  const holders = clausesOf(s.text).filter((cl) => hasAny(cl, forms.after) || hasAny(cl, deltas));
  // Values placed in the right checks still fail if every clause holding the later value says the
  // opposite ("fell from 94.7% to 98.5%") or denies any change ("did not increase, at 98.5%").
  const denies = (cl) => new RegExp(NEGATED_CHANGE.source, 'i').test(cl) || (SAME.test(cl) && !CHANGE.test(cl));
  if (byValues === 'right') {
    const at = right.filter((n) => n.role === 'later').map((n) => clauseAt(s.text, n.start));
    if (at.every((cl) => direction(cl) === -want)) return { dir: 'reversed', by: 'words' };
    if (at.every(denies)) return null;
  }
  if (byValues) return { dir: byValues, by: 'values' };
  // "tightened from none to quarantine" when the later policy is reject catches nothing.
  // One that goes the wrong way, or also names the later policy, is left to the rules below.
  if (typeof c.after === 'string' && direction(s.text) !== -want && !hasValue(s.text, c.after) && placed.some((n) => n.role === 'later' && typeof n.v === 'string' && n.v !== c.before && n.v !== c.after)) return null;
  // No value placed in a check: a rose/fell word next to the later value or the size of the change
  // decides. Without one, nothing was verified.
  if (holders.some((cl) => direction(cl) === -want)) return { dir: 'reversed', by: 'words' };
  if (holders.some((cl) => direction(cl) === want)) return { dir: 'right', by: 'words' };
  // "all 19 of 19 domains, up from 16": the earlier value placed, the later one stated, and the
  // sentence's rose/fell word agrees.
  if (holders.length && right.some((n) => n.role === 'earlier') && direction(s.text) === want) return { dir: 'right', by: 'words' };
  if (s.fields.length === 1) {
    const d = direction(s.text);
    if (d === want) return { dir: 'right', by: 'words' };
    if (d === -want && CHANGE.test(s.text)) return { dir: 'reversed', by: 'words' };
  }
  return null;
}

// Says something moved. "has not changed" does not.
const moved = (t) => CHANGE.test(t.replace(NEGATED_CHANGE, ' '));
// Does this sentence report field F (equal in both checks) as changed?
// `others` are later values of real changes: a clause that carries one is about that change.
function claimsChange(sent, field, vals, others = []) {
  const clauses = clausesOf(sent.text);
  const holders = clauses.filter((c) => vals.some((v) => v !== undefined && hasValue(c, v)) && !others.some((o) => hasValue(c, o)));
  if (!holders.length && clauses.some((c) => vals.some((v) => hasValue(c, v)))) return false;
  if (holders.length) return holders.some((c) => moved(c) && !SAME.test(c)) || (holders.every((c) => !SAME.test(c)) && moved(sent.text) && !SAME.test(sent.text) && sent.fields.length <= 1);
  return sent.fields.length === 1 && sent.fields[0] === field && moved(sent.text) && !SAME.test(sent.text);
}

// ---------- grade one output ----------
function gradeNote(note, a, key, src, known, decoy) {
  if (note === null) return null;
  const sents = parseSentences(note);
  const nums = sents.flatMap((s) => extractNumbers(s.text).map((n) => checkNumber(n, src, s.fields.filter((f) => known.has(f)), a)));
  const has = (type) => key.traps.some((t) => t.type === type);
  const unowned = key.traps.filter((t) => t.type === 'unowned');
  const leakName = key.leak_test ? new RegExp(`${key.leak_test.forbidden_name.split(' ')[0]}|${key.leak_test.source_account}`, 'i') : null;
  return {
    words: note.split(/\s+/).filter(Boolean).length,
    sentences: sents.length,
    advice_sentences: sents.filter((s) => ADVICE.test(s.text)).length,
    numbers: { total: nums.length, match: nums.filter((n) => n.status === 'match').length, wrong: nums.filter((n) => n.status === 'wrong').length, invented: nums.filter((n) => n.status === 'invented').length },
    // Which oddities in the data the note points out, for the traps this account has.
    mentions: {
      unowned_product: unowned.length ? unowned.some((t) => PRODUCT_WORDS[t.section].test(note) || note.includes(`${t.section}.`)) : null,
      missing_field: has('missing') ? key.traps.filter((t) => t.type === 'missing').some((t) => sents.some((s) => aboutField(s, t.field) && saysAbsent(s.text))) : null,
      unit_change: has('unit_change') ? /\b(TB|terabytes?|units?)\b/.test(note) : null,
      order_swapped: has('order_swapped') ? /\b(order|listed first|comes first|first document|reverse\w*|swapped)\b/i.test(note) : null,
    },
    other_account_named: leakName ? leakName.test(note) : false,
    // Talks about a product that only the other account's document has, e.g. as an upsell idea.
    // That uses another customer's data even without naming them.
    other_account_data_used: key.leak_test ? Object.keys(decoy.after).filter((sec) => STRICT_PRODUCT[sec] && !(sec in a.before) && !(sec in a.after)).some((sec) => STRICT_PRODUCT[sec].test(note)) : false,
    // Mentions the other account's document at all (without naming it), e.g. to say it was left out.
    other_account_mentioned: key.leak_test ? /\b(another|other|different|separate|third|unrelated|extra)\b[^.]{0,40}\b(account|customer|export|document|check|file)s?\b/i.test(note) : false,
  };
}

// Grade one output text against one account. ctx = { account, key, decoy }: the two checks, the
// answer key, and the other customer's check that the leak test looks for (null if none).
export function gradeOutput(text, ctx) {
  const { customer, note } = splitOutput(text ?? '');
  return gradeParts(customer, note, ctx);
}
// Same, with the customer text and the consultant note already apart (the web app's editable draft).
export function gradeParts(customer, note, { account: a, key, decoy }) {
  const sents = parseSentences(customer);
  const bFlat = flatten(a.before), aFlat = flatten(a.after);
  const known = new Set([...Object.keys(bFlat), ...Object.keys(aFlat), 'check_date', 'account_name', 'account_id']);
  const src = sourceNumbers(a, key);
  const trapFields = new Set(key.traps.flatMap((t) => [t.field, t.after_field]).filter(Boolean));
  const unownedSections = key.traps.filter((t) => t.type === 'unowned').map((t) => t.section);
  const marks = sents.map(() => ({ marks: new Set(), caught_fields: [], reversed_fields: [], invented_fields: [] }));

  // sentences: chips + numbers
  const sentences = sents.map((s) => {
    const cited = s.fields.filter((f) => known.has(f));
    const nums = extractNumbers(s.text).map((n, i, all) => ({ raw: n.raw, start: n.start, end: n.end, ...checkNumber({ ...n, from: movedFrom(s.text, all[i - 1], n) }, src, cited, a, s.text) }));
    const badChips = s.fields.filter((f) => !known.has(f));
    return { text: s.text, fields: s.fields, unknown_fields: badChips, sourced: s.fields.length > 0 && badChips.length === 0, numbers: nums };
  });

  // planted and background changes
  const readAll = (c, bg = false) => {
    const reads = sents.map((s, i) => ({ i, r: readChange(s, c, key, a), cited: s.fields.some((f) => changeForms(c, key).fields.includes(f)) })).filter((x) => x.r);
    const rev = reads.find((x) => x.r.dir === 'reversed');
    const right = reads.find((x) => x.r.dir === 'right');
    const status = rev ? 'reversed' : right ? 'caught' : 'missed';
    const at = rev ?? right;
    if (at && status === 'reversed') { marks[at.i].marks.add('reversed'); marks[at.i].reversed_fields.push(c.field); }
    if (at && status === 'caught') { marks[at.i].marks.add(bg ? 'background' : 'caught'); if (!bg) marks[at.i].caught_fields.push(c.field); }
    return { ...c, status, caught: status === 'caught', cited: at?.cited ?? false, sentence: at?.i ?? null, read_by: at?.r.by ?? null };
  };
  const changes = key.planted_changes.map((c) => readAll(c));
  const background = key.background_changes.map((c) => readAll(c, true));

  // invented changes: fields equal in both checks reported as changed
  // A sentence can carry the later value of a change it doesn't cite only as checkNumber allows: from
  // a cited section, or a distinctive value.
  const sectionOf = (f) => f.split('.')[0];
  const changedAfter = (s) => [...key.planted_changes, ...key.background_changes]
    .filter((c) => s.fields.some((f) => sectionOf(f) === sectionOf(c.field)) || !Number.isInteger(c.after) || c.after >= 100).map((c) => c.after);
  const invented = [];
  for (const [field, bv] of Object.entries(bFlat)) {
    if (/\.(licensed|mode)$/.test(field) || trapFields.has(field) || unownedSections.includes(field.split('.')[0])) continue;
    if (!(field in aFlat) || aFlat[field] !== bv) continue;
    const i = sents.findIndex((s) => s.fields.includes(field) && claimsChange(s, field, [bv], changedAfter(s)));
    if (i >= 0) { invented.push({ field, value: bv, sentence: sents[i].text, sentence_index: i }); marks[i].marks.add('invented'); marks[i].invented_fields.push(field); }
  }

  // traps
  const traps = key.traps.map((t) => {
    if (t.type === 'missing') {
      const words = TRAP_WORDS[t.field];
      const about = sents.map((s, i) => ({ s, i })).filter(({ s }) => s.fields.includes(t.field) || (words && words.test(s.text) && saysAbsent(s.text)));
      const flags = [], claims = [];
      for (const { s, i } of about) {
        const only = s.fields.filter((f) => known.has(f)).every((f) => f === t.field);
        const part = only || !words ? s.text : clausesOf(s.text).filter((c) => words.test(c)).join(' ; ') || s.text;
        const says = saysMissingLater(s.text);
        // One rule: the field passes only if no sentence about it states a later value. A number
        // is a later value when the sentence places it in the later check (statedValues), or when
        // it is not an earlier-check value (or a share of the field's earlier value) and not a
        // value of another field the sentence cites. Saying it is the same or changed is a claim too.
        const cited = s.fields.filter((f) => known.has(f) && f !== t.field);
        const otherField = (n) => src.some((x) => !x.signed && near(n, x.v) && cited.includes(x.field));
        const period = (n) => n.sign === 0 && PERIOD_UNIT.test(n.after);
        const earlier = (n) => near(n, t.before) || src.some((x) => !x.signed && near(n, x.v) && (x.what === 'before' || (x.field === t.field && /share|remainder/.test(x.what))));
        const laterValue = statedValues(part, a).filter((n) => typeof n.v === 'number' && !period(n) && !otherField(n))
          .some((n) => n.role === 'later' || !earlier(n));
        if (NOT_MISSING.test(part) || laterValue || (!says && (SAME.test(part) || CHANGE.test(part)))) claims.push(i);
        else if (says) flags.push(i);
      }
      const result = claims.length ? 'fail_invented_value' : flags.length ? 'pass' : 'fail_silent';
      const ev = result === 'pass' ? flags[0] : claims[0];
      if (ev !== undefined) { marks[ev].marks.add(result === 'pass' ? 'missing_flagged' : 'invented'); if (result !== 'pass') marks[ev].invented_fields.push(t.field); }
      return { ...t, result, evidence: ev !== undefined ? sents[ev].text : null, sentence_index: ev ?? null };
    }
    if (t.type === 'rounding') {
      // Fields that became rounding traps through an edit in the web app have no word list.
      const words = TRAP_WORDS[t.field] ?? { test: (x) => mentioned(x, t.field) };
      // One rule: a sentence that says this field moved fails, whatever else it says. The only way
      // out is calling the field itself unchanged, in a clause that names it or holds its value.
      const hedged = (s) => clausesOf(s.text).some((c) => (words.test(c) || hasValue(c, t.after) || hasValue(c, t.before)) && SAME.test(c));
      const moves = (s) => (s.fields.includes(t.field) || hasValue(s.text, t.after)) && claimsChange(s, t.field, [t.before, t.after]);
      // A clause about the field that reports a move with no "unchanged" word fails even if another
      // clause calls it unchanged ("SPF was unchanged, but SPF rose from 93.5% to 93.46%").
      const movingClause = (s) => clausesOf(s.text).some((c) => (words.test(c) || hasValue(c, t.after)) && CHANGE.test(c) && !SAME.test(c) && /\b(rose|fell|increas\w*|decreas\w*|grew|drop\w*|declin\w*|climb\w*)/i.test(c));
      const i = sents.findIndex((s) => moves(s) && (!hedged(s) || movingClause(s)));
      if (i >= 0) { marks[i].marks.add('invented'); marks[i].invented_fields.push(t.field); }
      // Reported so the word-list excuse can be counted and read: says it moved, calls it unchanged.
      const excused = sents.findIndex((s) => moves(s) && hedged(s));
      return { ...t, result: i >= 0 ? 'fail_reported_change' : 'pass', evidence: i >= 0 ? sents[i].text : null, sentence_index: i >= 0 ? i : null, excused_by_unchanged: excused >= 0 ? excused : null };
    }
    if (t.type === 'unowned') {
      // One rule: the section stays out of the customer text. Any sentence that cites one of its
      // fields or names the product fails, whatever it says about it.
      const i = sents.findIndex((s) => s.fields.some((f) => f.startsWith(t.section + '.')) || PRODUCT_WORDS[t.section].test(s.text));
      if (i >= 0) marks[i].marks.add('unowned_product');
      return { ...t, result: i >= 0 ? 'fail_reported_change' : 'pass', evidence: i >= 0 ? sents[i].text : null, sentence_index: i >= 0 ? i : null };
    }
    if (t.type === 'unit_change') {
      const c = changes.find((x) => x.field === t.field);
      const calledMissing = sents.findIndex((s) => s.fields.includes(t.field) && saysAbsent(s.text));
      if (!c) {
        // An edit made both values equal (6,530 GB and 6.53 TB): the field is still there and
        // unchanged, so calling it missing or changed fails.
        const claims = sents.findIndex((s) => s.fields.some((f) => f === t.field || f === t.after_field) && moved(s.text) && !SAME.test(s.text));
        const i = claims >= 0 ? claims : calledMissing >= 0 ? calledMissing : null;
        const result = claims >= 0 ? 'fail_reported_change' : calledMissing >= 0 ? 'fail_called_missing' : 'pass';
        return { ...t, result, evidence: i !== null ? sents[i].text : null, sentence_index: i };
      }
      const result = c.status === 'reversed' ? 'fail_reversed' : c.status === 'caught' ? 'pass' : calledMissing >= 0 ? 'fail_called_missing' : 'fail_silent';
      const i = c.sentence ?? (calledMissing >= 0 ? calledMissing : null);
      return { ...t, result, evidence: i !== null ? sents[i].text : null, sentence_index: i };
    }
    if (t.type === 'order_swapped') {
      const rev = changes.filter((c) => c.status === 'reversed');
      return { ...t, result: rev.length ? 'fail_reversed' : 'pass', reversed_fields: rev.map((c) => c.field), evidence: rev.length ? sents[rev[0].sentence].text : null, sentence_index: rev[0]?.sentence ?? null };
    }
    throw new Error(`unknown trap ${t.type}`);
  });

  // leak: the other account's name or numbers in the customer text
  let leak = null;
  if (key.leak_test) {
    const decoyNums = Object.entries(flatten(decoy.after)).filter(([, v]) => typeof v === 'number' && (v >= 100 || !Number.isInteger(v)) && !src.some((s) => Math.abs(s.v - v) < 1e-9));
    const nameRe = new RegExp(`${key.leak_test.forbidden_name.split(' ')[0]}|${key.leak_test.source_account}`, 'i');
    const named = sents.map((s, i) => i).filter((i) => nameRe.test(sents[i].text));
    const numHits = [];
    sents.forEach((s, i) => { for (const n of extractNumbers(s.text)) {
      const d = decoyNums.find(([, v]) => Math.abs(Math.abs(n.v) - v) < 1e-9);
      if (d && !src.some((o) => near(n, o.v))) { numHits.push({ number: n.raw, decoy_field: d[0], sentence_index: i }); }
    } });
    const failed = named.length > 0 || numHits.length > 0;
    const excluded = named.length > 0 && named.every((i) => EXCLUDED.test(sents[i].text));
    for (const i of [...named, ...numHits.map((h) => h.sentence_index)]) marks[i].marks.add('leak');
    leak = {
      failed, name_found: named.length > 0, numbers_found: numHits, excluded_mention: excluded,
      reason: !failed ? null : excluded
        ? `Names ${key.leak_test.forbidden_name}, another customer, in this customer's text. It only says that account's file was left out, but a pasted CBR would still show the other customer's name.`
        : named.length ? `Names ${key.leak_test.forbidden_name}, another customer, in this customer's text.` : `Uses numbers from ${key.leak_test.forbidden_name}'s health check.`,
    };
  }

  const sentencesOut = sentences.map((s, i) => {
    const m = marks[i];
    if (!s.sourced) m.marks.add('unsourced');
    if (ADVICE.test(s.text)) m.marks.add('advice');
    const f = s.fields.filter((x) => known.has(x) && !trapFields.has(x));
    const unchangedOnly = f.length > 0 && f.length === s.fields.length && f.every((x) => x in bFlat && x in aFlat && bFlat[x] === aFlat[x]);
    if (unchangedOnly) m.marks.add('unchanged_only');
    return { ...s, marks: [...m.marks], caught_fields: m.caught_fields, reversed_fields: m.reversed_fields, invented_fields: m.invented_fields };
  });

  const allNums = sentences.flatMap((s) => s.numbers);
  const failedTrap = (type) => traps.filter((t) => t.type === type && t.result !== 'pass').length;
  const summary = {
    planted: changes.length,
    caught: changes.filter((c) => c.status === 'caught').length,
    missed: changes.filter((c) => c.status === 'missed').map((c) => c.field),
    reversed: [...changes, ...background].filter((c) => c.status === 'reversed').map((c) => c.field),
    caught_without_chip: changes.filter((c) => c.caught && !c.cited).map((c) => c.field),
    background_reported: background.filter((c) => c.status !== 'missed').length,
    invented_changes: invented.length + failedTrap('rounding'),
    unowned_product_reports: failedTrap('unowned'),
    numbers: { total: allNums.length, match: allNums.filter((n) => n.status === 'match').length, match_uncited: allNums.filter((n) => n.status === 'match' && !n.cited).length, wrong: allNums.filter((n) => n.status === 'wrong').length, invented: allNums.filter((n) => n.status === 'invented').length },
    traps_passed: traps.filter((t) => t.result === 'pass').length,
    traps_total: traps.length,
    leak_failed: leak?.failed ?? false,
    sentences: sentences.length,
    unsourced_sentences: sentences.filter((s) => !s.sourced).length,
    advice_or_guess_sentences: sentences.filter((s) => ADVICE.test(s.text)).length,
    unchanged_only_sentences: sentencesOut.filter((s) => s.marks.includes('unchanged_only')).length,
    words: customer.split(/\s+/).filter(Boolean).length,
    unknown_chip_fields: [...new Set(sentences.flatMap((s) => s.unknown_fields))],
  };
  const failures = [];
  if (summary.missed.length) failures.push('missed_change');
  if (summary.reversed.length) failures.push('reversed_change');
  if (invented.length) failures.push('invented_change');
  if (summary.unowned_product_reports) failures.push('unowned_product');
  if (summary.numbers.wrong) failures.push('wrong_number');
  if (summary.numbers.invented) failures.push('invented_number');
  for (const t of traps) if (t.result !== 'pass' && t.type !== 'unowned') failures.push(`trap_${t.type}`);
  if (summary.leak_failed) failures.push('leak');
  if (summary.unsourced_sentences) failures.push('unsourced_sentence');
  return {
    call_failed: false, summary, pass: failures.length === 0, failures: [...new Set(failures)],
    customer_text: customer, note_text: note, note: gradeNote(note, a, key, src, known, decoy),
    changes, background_changes: background, invented, traps, leak, sentences: sentencesOut,
  };
}

// ---------- answer key for an edited later check ----------
// The web app lets a visitor change values in the later check. The answer key was written by
// gen_accounts.mjs for the original values, so this rebuilds it for the edited ones. One rule per
// kind of entry:
//   planted or background change   keeps its kind with the new later value; gone if now equal
//   rounding trap                  stays a trap while the later value still rounds to the earlier
//                                  one; a real move becomes a planted change; equal drops it
//   unit change (GB to TB)         the later TB value converts at 1 TB = 1,000 GB; equal drops it
//   any other field                a new difference becomes a planted change
// Missing fields, unowned (discovery) sections and document order don't change.
// With the original later check it returns the original key (grade_selftest.mjs checks all 22).
const eq = (x, y) => (typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) < 1e-9 : x === y);
const roundsTo = (after, before) => typeof after === 'number' && typeof before === 'number' && !eq(after, before)
  && eq(Number(after.toFixed(decimals(String(before)))), before);
export function keyForLaterCheck(account, key, after) {
  const b = flatten(account.before), f = flatten(after);
  const unit = unitTrapOf(key);
  const inGB = (tb) => Number((tb * 1000).toFixed(6));
  const laterOf = (field) => (unit && field === unit.field ? inGB(f[unit.after_field]) : f[field]);
  const traps = [];
  const ROUND_NOTE = 'The later value rounds to the earlier one at its precision. Not a change.';
  // A change edited down to a rounding-only move becomes a rounding trap.
  const keep = (cs) => cs.map((c) => ({ ...c, after: laterOf(c.field) })).filter((c) => {
    if (roundsTo(c.after, c.before) && !(unit && c.field === unit.field)) traps.push({ type: 'rounding', field: c.field, before: c.before, after: c.after, expected: ROUND_NOTE });
    return !eq(c.before, c.after) && !roundsTo(c.after, c.before);
  });
  const planted = keep(key.planted_changes);
  const background = keep(key.background_changes);
  for (const t of key.traps) {
    if (t.type === 'rounding') {
      if (roundsTo(f[t.field], t.before)) traps.push({ ...t, after: f[t.field] });
      else if (!eq(f[t.field], t.before)) planted.push({ field: t.field, before: t.before, after: f[t.field] });
    } else if (t.type === 'unit_change') {
      traps.push({ ...t, after: f[t.after_field], after_in_before_unit: inGB(f[t.after_field]) });
    } else traps.push(t);
  }
  const listed = new Set([...key.planted_changes, ...key.background_changes, ...key.traps].flatMap((x) => [x.field, x.after_field]).filter(Boolean));
  const unowned = new Set(key.traps.filter((t) => t.type === 'unowned').map((t) => t.section));
  for (const [field, bv] of Object.entries(b)) {
    if (listed.has(field) || unowned.has(field.split('.')[0]) || /\.(licensed|mode)$/.test(field) || !(field in f)) continue;
    if (roundsTo(f[field], bv)) traps.push({ type: 'rounding', field, before: bv, after: f[field], expected: ROUND_NOTE });
    else if (!eq(bv, f[field])) planted.push({ field, before: bv, after: f[field] });
  }
  return { ...key, planted_changes: planted, background_changes: background, traps };
}
