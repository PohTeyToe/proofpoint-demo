// An output as the visitor edits it. No Vite or DOM imports: scripts/check-marks.ts uses it too.
import { parseSentences, splitOutput } from '../../data/grader.mjs';

/** Customer-text sentences with their [field] chips, and the consultant note kept apart. */
export interface Draft {
  sentences: { text: string; fields: string[] }[];
  note: string | null;
}
export function draftOf(output: string): Draft {
  const { customer, note } = splitOutput(output);
  return { sentences: parseSentences(customer), note };
}
/** One sentence as editable text, chips included. parseSentences reads it back. */
export const sentenceSource = (s: { text: string; fields: string[] }) => (s.fields.length ? `${s.text} [${s.fields.join(', ')}]` : s.text);
/**
 * The customer text the grader reads, one sentence per line. scripts/check-marks.ts proves this
 * grades every saved output exactly as the original text did.
 */
export const customerOf = (d: Draft) => d.sentences.map(sentenceSource).join('\n');
/** Re-split after an edit, so the draft's sentences are exactly the ones the grader will see. */
export const normalized = (d: Draft): Draft => ({ ...d, sentences: parseSentences(customerOf(d)) });
