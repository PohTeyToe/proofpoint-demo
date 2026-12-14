// Types for grader.mjs, so the web app can import the same grader the build runs.
import type { Account, Check, KeyEntry, Result } from '../src/lib/types.ts';

export type Graded = Omit<Result, 'id' | 'set' | 'prompt_version' | 'model' | 'account_id' | 'run' | 'timestamp' | 'attempts' | 'ok' | 'cost_usd' | 'duration_ms' | 'tokens'>;
export interface GradeContext { account: Account; key: KeyEntry; decoy: Account | null }
export const BAR: number;
export function gradeOutput(text: string, ctx: GradeContext): Graded;
export function gradeParts(customer: string, note: string | null, ctx: GradeContext): Graded;
export function parseSentences(text: string): { text: string; fields: string[] }[];
export function splitOutput(text: string): { customer: string; note: string | null };
export function keyForLaterCheck(account: Account, key: KeyEntry, after: Check): KeyEntry;
