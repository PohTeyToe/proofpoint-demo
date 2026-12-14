// What the app shows for each grader verdict, and how a sentence is cut into text and numbers.
//
// The app never works out a verdict itself. It reads the grader's own marks, trap results and
// number positions from data/results.json and only looks up a label here. This file has no JSX
// and no data imports, so scripts/check-marks.ts runs the same code over every saved output and
// fails the build if the grader writes a verdict this table has no label for, or if a number's
// stored position doesn't cut out the number the grader checked.

import type { GradedSentence, Mark, NumberStatus, TrapOutcome, TrapType } from './types.ts';

export type Tone = 'pass' | 'fail' | 'warn' | 'neutral' | 'mock' | 'accent';

/** One entry per grader mark, in the order a reader should look at them. */
export const MARK: Record<Mark, { label: string; tone: Tone; help: string }> = {
  leak: { label: 'Leak', tone: 'fail', help: "Names the other account or uses its numbers. Fails the output" },
  unowned_product: {
    label: 'Unowned product',
    tone: 'fail',
    help: "Reports a product the account doesn't own (its discovery-mode section). Fails the output",
  },
  reversed: { label: 'Reversed change', tone: 'fail', help: 'States a change in the wrong direction. Fails the output' },
  invented: {
    label: 'Invented change',
    tone: 'fail',
    help: "Reports a change the two checks don't show, including a rounding-only move. Fails the output",
  },
  unsourced: { label: 'Unsourced', tone: 'fail', help: 'No valid [field] chip, so nobody can check it quickly. Fails the output' },
  caught: { label: 'Caught', tone: 'pass', help: 'Reports a planted change in the right direction' },
  missing_flagged: { label: 'Flags missing field', tone: 'pass', help: 'Says a field is missing from the later check' },
  background: {
    label: 'Background change',
    tone: 'neutral',
    help: 'Reports a 30-day count that moved with traffic. Optional, direction checked',
  },
  advice: { label: 'Advice', tone: 'warn', help: 'Advice or a guess in customer text. Counted, does not fail' },
  unchanged_only: { label: 'Unchanged only', tone: 'neutral', help: "Cites only fields that didn't change. Counted, does not fail" },
};
export const MARK_ORDER = Object.keys(MARK) as Mark[];

/** A failed trap whose deciding sentence the grader recorded (traps[].sentence_index). */
export const TRAP_FAILED_MARK = { label: 'Trap failed', tone: 'fail' as Tone, help: 'The sentence the grader used to fail a trap' };

export const NUMBER_LABEL: Record<NumberStatus, string> = { match: 'match', wrong: 'wrong', invented: 'invented' };

/** Output failure codes (results.json failures[]) and feedback failure types. */
export const FAILURE_LABEL: Record<string, string> = {
  missed_change: 'Missed change',
  reversed_change: 'Reversed change',
  invented_change: 'Invented change',
  unowned_product: 'Unowned product reported',
  wrong_number: 'Wrong number',
  invented_number: 'Invented number',
  trap_missing: 'Missing-field trap',
  trap_rounding: 'Rounding trap',
  trap_unit_change: 'Unit-change trap',
  trap_order_swapped: 'Order trap',
  leak: 'Leak',
  unsourced_sentence: 'Unsourced sentence',
  call_failed: 'Call failed',
  advice_in_customer_text: 'Advice in customer text',
  filler: 'Unchanged-number filler',
  other: 'Other',
};
export const failureLabel = (f: string) => FAILURE_LABEL[f] ?? f.replaceAll('_', ' ');

export const TRAP_LABEL: Record<TrapType, string> = {
  missing: 'Missing field',
  unowned: 'Unowned product',
  rounding: 'Rounding',
  unit_change: 'Unit change',
  order_swapped: 'Reverse order',
};

export const TRAP_OUTCOME: Record<TrapOutcome, string> = {
  pass: 'Pass',
  fail_reported_change: 'Reported as a change',
  fail_invented_value: 'Gave a later value',
  fail_silent: 'Not handled',
  fail_reversed: 'Wrong direction',
  fail_called_missing: 'Called it missing',
};

/**
 * What a thumbs-down of each feedback failure type would change next.
 * Every key in feedback.json failure_types needs a group; the build checks it.
 */
export const FEEDBACK_ROUTE = {
  graded: {
    title: 'The grader already checks these',
    next: 'A thumbs-down that agrees with the grader adds the output to the failure report the next prompt is drafted from.',
    types: [
      'missed_change',
      'reversed_change',
      'invented_change',
      'unowned_product',
      'wrong_number',
      'invented_number',
      'trap_missing',
      'trap_rounding',
      'trap_unit_change',
      'trap_order_swapped',
      'unsourced_sentence',
    ],
  },
  counted: {
    title: 'The grader counts these but does not fail them',
    next: 'If they keep coming up, they become a prompt rule or a grader failure.',
    types: ['advice_in_customer_text', 'filler'],
  },
  leak: {
    title: 'Another customer in the text',
    next: "Also goes to whoever owns retrieval. A prompt rule can't stop the wrong file from being pulled.",
    types: ['leak'],
  },
  other: {
    title: 'Anything else',
    next: 'A person reads the comment. A repeat becomes a new grader case or trap.',
    types: ['other'],
  },
} as const;

export type Part = { text: string } | { text: string; num: GradedSentence['numbers'][number] };

/** Cut a sentence into plain text and the numbers the grader checked, at the grader's positions. */
export function sentenceParts(s: GradedSentence): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const n of [...s.numbers].sort((a, b) => a.start - b.start)) {
    if (n.start < at) continue; // overlapping spans would be a grader bug; the check reports it
    if (n.start > at) parts.push({ text: s.text.slice(at, n.start) });
    parts.push({ text: s.text.slice(n.start, n.end), num: n });
    at = n.end;
  }
  if (at < s.text.length) parts.push({ text: s.text.slice(at) });
  return parts;
}
