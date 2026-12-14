// Shapes of the files in data/, as written by data/gen_accounts.mjs, data/grade.mjs and
// data/gen_feedback.mjs. data/SOURCES.md ("Data format for the app") describes the same fields.

export type PromptVersion = 'v1' | 'v2';
export type SetName = 'tuning' | 'holdout';
export type Scalar = string | number | boolean;
export interface Check {
  check_date: string;
  [section: string]: string | Record<string, Scalar>;
}

export interface Account {
  id: string;
  set: SetName;
  name: string;
  mock: true;
  industry: string;
  products_owned: { key: string; label: string }[];
  before: Check;
  after: Check;
  extra_document: string | null;
  /** Order of the two checks in the model's input. */
  doc_order: 'earlier_first' | 'later_first';
}
export interface AccountsFile {
  mock: true;
  note: string;
  seed: number;
  products: Record<string, string>;
  accounts: Account[];
}

export type TrapType = 'missing' | 'unowned' | 'rounding' | 'unit_change' | 'order_swapped';
export interface KeyTrap {
  type: TrapType;
  /** null for order_swapped, which is about the whole input. */
  field: string | null;
  section?: string;
  product?: string;
  before?: Scalar;
  after?: Scalar;
  after_field?: string;
  unit_before?: string;
  unit_after?: string;
  after_in_before_unit?: number;
  moved?: { field: string; before: Scalar; after: Scalar }[];
  expected: string;
}
export interface Change {
  field: string;
  before: Scalar;
  after: Scalar;
}
export interface KeyEntry {
  set: SetName;
  planted_changes: Change[];
  background_changes: (Change & { why: string })[];
  traps: KeyTrap[];
  leak_test?: { source_account: string; forbidden_name: string; rule: string };
}
export interface AnswerKey {
  leak_source: string;
  accounts: Record<string, KeyEntry>;
}

/** The grader's verdict per customer-text sentence (results.json sentences[].marks). */
export type Mark =
  | 'caught'
  | 'background'
  | 'reversed'
  | 'invented'
  | 'unowned_product'
  | 'missing_flagged'
  | 'unsourced'
  | 'leak'
  | 'advice'
  | 'unchanged_only';

export type NumberStatus = 'match' | 'wrong' | 'invented';
export interface GradedNumber {
  /** As written, sign included ("+23.2"). text.slice(start, end) === raw. */
  raw: string;
  start: number;
  end: number;
  status: NumberStatus;
  source?: string;
  cited?: boolean;
}
export interface GradedSentence {
  text: string;
  fields: string[];
  unknown_fields: string[];
  sourced: boolean;
  numbers: GradedNumber[];
  marks: Mark[];
  caught_fields: string[];
  reversed_fields: string[];
  invented_fields: string[];
}
export type TrapOutcome =
  | 'pass'
  | 'fail_reported_change'
  | 'fail_invented_value'
  | 'fail_silent'
  | 'fail_reversed'
  | 'fail_called_missing';
export interface TrapResult extends KeyTrap {
  result: TrapOutcome;
  evidence: string | null;
  sentence_index: number | null;
}
export interface GradedChange extends Change {
  status: 'caught' | 'reversed' | 'missed';
  cited: boolean;
  sentence: number | null;
  /** Which grader rule decided: the values placed in each check, or the rose/fell word fallback. */
  read_by: 'values' | 'words' | null;
  why?: string;
}
export interface NoteGrade {
  words: number;
  sentences: number;
  advice_sentences: number;
  numbers: { total: number; match: number; wrong: number; invented: number };
  /** null when the account has no such trap. */
  mentions: Record<'unowned_product' | 'missing_field' | 'unit_change' | 'order_swapped', boolean | null>;
  other_account_named: boolean;
  other_account_data_used: boolean;
  other_account_mentioned: boolean;
}
export interface Result {
  id: string;
  set: SetName;
  prompt_version: PromptVersion;
  model: string;
  account_id: string;
  run: number;
  timestamp: string;
  attempts: number;
  ok: boolean;
  call_failed: boolean;
  cost_usd: number | null;
  duration_ms: number | null;
  tokens: { input: number; output: number } | null;
  pass: boolean;
  failures: string[];
  customer_text: string;
  note_text: string | null;
  summary: {
    planted: number;
    caught: number;
    missed: string[];
    reversed: string[];
    caught_without_chip: string[];
    background_reported: number;
    invented_changes: number;
    unowned_product_reports: number;
    numbers: { total: number; match: number; match_uncited: number; wrong: number; invented: number };
    traps_passed: number;
    traps_total: number;
    leak_failed: boolean;
    sentences: number;
    unsourced_sentences: number;
    advice_or_guess_sentences: number;
    unchanged_only_sentences: number;
    words: number;
    unknown_chip_fields: string[];
  };
  note: NoteGrade | null;
  changes: GradedChange[];
  background_changes: GradedChange[];
  invented: { field: string; value: Scalar; sentence: string; sentence_index: number }[];
  traps: TrapResult[];
  leak: {
    failed: boolean;
    name_found: boolean;
    numbers_found: { number: string; decoy_field: string }[];
    excluded_mention: boolean;
    reason: string | null;
  } | null;
  sentences: GradedSentence[];
}

export interface TrapTally {
  passed: number;
  total: number;
}
export type TrapKey = 'missing_field' | 'unowned_product' | 'rounding' | 'unit_change' | 'order_swapped';
export interface HeadlineRow {
  set: SetName;
  prompt_version: PromptVersion;
  model: string;
  outputs: number;
  failed_calls: number;
  pass_rate_pct: number;
  meets_85_bar: boolean;
  recall_pct: number;
  changes_missed: number;
  reversed_changes: number;
  invented_changes: number;
  unowned_product_reports: number;
  number_accuracy_pct: number;
  numbers: { total: number; match: number; match_uncited: number; wrong: number; invented: number };
  /** Only the trap types the set has. Counts are outputs. */
  traps: Partial<Record<TrapKey, TrapTally>>;
  leak_failures: number;
  unsourced_sentences: number;
  advice_or_guess_sentences: number;
  unchanged_only_sentences: number;
  avg_words: number;
  consultant_note: {
    present: number;
    avg_words: number;
    advice_sentences: number;
    numbers: { total: number; wrong: number; invented: number };
    mentions: Partial<Record<'unowned_product' | 'missing_field' | 'unit_change' | 'order_swapped', { yes: number; of: number }>>;
    other_account_named: number;
    other_account_mentioned: number;
    other_account_data_used: number;
  } | null;
  cost: {
    avg_usd_per_output: number;
    total_usd: number;
    avg_latency_ms: number;
    max_latency_ms: number;
    avg_input_tokens: number;
    avg_output_tokens: number;
  };
  spread: {
    per_run: { run: number; pass_rate: number; recall: number }[];
    pass_rate_range_pts: number;
    recall_range_pts: number;
    accounts_same_verdict_all_runs: string;
  };
  failure_counts: Record<string, number>;
}
/** Real outputs that hit a grader rule still built on a word list. A reviewing agent read each one. */
export interface Heuristics {
  change_word_fallback: { outputs: number; reads: number; of_reads: number };
  rounding_unchanged_excuse: { outputs: number };
  missing_absence_words: { outputs: number };
  written_numbers: { outputs: number };
  unowned_by_name_only: { outputs: number };
  note_other_account_product: { outputs: number };
}
export interface Headline {
  bar_pct: number;
  bar_source: string;
  heuristics: Heuristics;
  note: string;
  rows: HeadlineRow[];
}

export interface FeedbackItem {
  id: string;
  mock: true;
  consultant: string;
  output_id: string;
  account_id: string;
  prompt_version: PromptVersion;
  model: string;
  rating: 'up' | 'down';
  failure_type: string | null;
  comment: string;
  grader_pass: boolean;
  grader_failures: string[];
  grader_agrees: boolean;
  why_it_matters?: string;
}
export interface Feedback {
  mock: true;
  note: string;
  schema: Record<string, string>;
  failure_types: Record<string, string>;
  how_it_would_be_used: string[];
  items: FeedbackItem[];
}
