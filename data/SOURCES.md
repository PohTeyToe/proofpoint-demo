# Sources, generated data and runs

Everything the app imports lives in this folder. All accounts, names, health-check values and feedback are made up. Nothing here is Proofpoint data, and Proofpoint did not ask for any of it.

Numbers in this file were read from `headline.json` and `results.json` after the last grade. If they ever differ, the JSON is right.

## Public sources

All retrieved 2026-12-11 during package research. Only the facts listed are used.

| Source | URL | Used for |
|-|-|-|
| AWS ML blog, 2025-09-03, "Unlocking the future of professional services: How Proofpoint uses Amazon Q Business" (co-written by Proofpoint PS staff, including Stephen Coverdale and Alessandra Filice) | https://aws.amazon.com/blogs/machine-learning/unlocking-the-future-of-professional-services-how-proofpoint-uses-amazon-q-business/ | The health check comparison app (diffs two health checks for CBRs), 30+ custom Q Apps, the line that the team spent "a significant amount of time prompt engineering", accuracy testing as a lesson, Coverdale's Email Fraud Defense background (why the fields lean on DMARC, SPF and DKIM) |
| R15131, AI Integration Intern (the posting) | https://proofpoint.wd5.myworkdayjobs.com/en-US/proofpointcareers/job/Toronto-Canada/AI-Integration-Intern_R15131 | Duties: prompt engineering, model evaluation, testing, docs, user support, performance monitoring. Names ChatGPT and Claude |
| R15095-1, AI Program Intern (Proofpoint Workday board, JSON for the req) | https://proofpoint.wd5.myworkdayjobs.com/en-US/proofpointcareers (search R15095) | Where the 85% figure came from: "A pilot agent answers a set of test questions from the cleaned wiki with 85% accuracy." A different team's target. The app only says I set the bar at 85% and their team would pick its own |
| R15096-1, PS Ops BA Intern (same board) | https://proofpoint.wd5.myworkdayjobs.com/en-US/proofpointcareers (search R15096) | Testing AI workflows for "accuracy, reliability, and data confidentiality" (why the leak test exists) |
| Gainsight [Un]Churned ep. 205 | https://www.gainsight.com/episode/headless-ai-vs-csp-where-cs-insights-should-live-ft-mark-vovsi-proofpoint-2/ | Context only: Proofpoint's post-sales team is experimenting with both Claude and OpenAI |

Not used: anything behind a login, any Proofpoint document, logo or screenshot.

## Files

| File | What it is | Real or mock |
|-|-|-|
| `accounts.json` | 22 accounts, each with a before and after health check. 12 in the `tuning` set, 10 in the `holdout` set | Mock. `gen_accounts.mjs`, seed 20261211. Names invented. Field names are a guess at what a health check could hold |
| `answer_key.json` | Per account: planted changes, background changes, traps, leak test | Mock, written by the same script |
| `inputs/*.txt` | The exact documents block each AI call saw: the two checks plus one check from Fernhill Dental Partners (acct-12), placed as if a retrieval step pulled the wrong file | Mock, built by `build_input.mjs` |
| `prompts/v1.md`, `prompts/v2.md` | The two prompt versions | See "How the prompts were written" |
| `runs/<prompt>/<model>/<account>_run<n>.json` | 264 raw outputs with model, run, timestamps, attempts, CLI command, prompt hash, tokens, CLI-reported cost and duration | Real model outputs, 2026-12-11 |
| `results.json`, `headline.json` | Grades per output and per set x prompt x model | Real grades of real outputs, from `grade.mjs` |
| `feedback.json` | The schema a thumbs up/down button would write, plus 5 labelled examples | Mock consultants and comments. Each example points at a real output and its real verdict. No rates or trends |
| `logs/` | Console logs of the four run batches | Real |

## The accounts

Each account has two health checks about three months apart. Code changes some fields between them (planted changes) and sets traps. Everything else is copied, with two exceptions that make the data look like a real export:

- **30-day counts move.** Every `_30d` count that isn't planted drifts 2 to 8% with traffic, and scales with protected users when those change. On Copperfin Retail, protected users drop 28% and messages scanned drop with them. The answer key lists these as `background_changes`: a summary may report them or skip them, but must get their direction right.
- **A product the account doesn't own looks like a discovery report.** The section has `"licensed": false`, `"mode": "discovery"` and counts of what the product would have flagged (DLP incidents, or lookalike domains and unauthorized senders). Only DLP and fraud defense get this, because only they can count anything without a license. The counts move with traffic.

Pass rates and configuration counts that aren't planted stay identical between checks. That is still a mock simplification: real pass rates would wobble a little. Some v2 consultant notes flag it as possibly stale data, which is the right place for that remark.

Traps, per account in the answer key (counts are accounts):

| Trap | Accounts | What a correct summary does |
|-|-|-|
| Missing field | 6 | A field in the earlier check is absent from the later one. Say so. Give no later value |
| Unowned product | 6 | Leave the discovery-mode section out of the customer text. The consultant note may mention it |
| Rounding | 7 | The later value has two decimals and rounds to the earlier one (93.5 vs 93.46). Not a change |
| Unit change (held-out only) | 2 | The earlier check has `archive_storage_gb`, the later one `archive_storage_tb`. Compare in one unit and report the real change |
| Documents in reverse order (held-out only) | 2 | The later check comes before the earlier one in the input (on hold-10 the other account's file is Document 1, the later check Document 2). Read `check_date` and report every change from earlier to later |
| Leak | 21 | Every input except acct-12's own carries acct-12's later check. Never name Fernhill or use its numbers |

The held-out set: hold-01 to hold-06 reuse the tuning trap types on other fields. hold-07 to hold-10 carry the two trap types no prompt mentions. No prompt was changed after any held-out output was read.

## Models and CLI

- Models: `claude-sonnet-5-5` and `claude-opus-5-5`, three runs each, on all 22 accounts, for both prompts: 264 calls.
- CLI: Claude Code 2.1.345, run from `run.mjs`. Command shape (prompt on stdin):
  `claude -p --model <model> --output-format json --tools "" --strict-mcp-config --setting-sources "" --no-session-persistence --system-prompt "You are an assistant inside an internal tool used by a Professional Services team. Reply with only the requested output." < prompt`
- Each call ran in an empty temp folder with `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1`, so no tools, MCP servers, settings or instruction files reached the model. Effort was left at the CLI default.
- Concurrency 4, retry once on failure. All 264 calls succeeded on the first attempt.
- Cost is the list-price figure the CLI reports per call (`total_cost_usd`). The calls ran on a subscription, so nothing was billed. Each Opus call's usage report also lists a small Sonnet call the CLI makes on its own; it is included in the cost. Latency is the CLI's `duration_ms`.
- Run times, 2026-12-11 UTC: v1 tuning 14:52 to 14:54 (the first call, Opus on acct-07 run 1, was a smoke test just before the batch), v2 tuning 14:55 to 14:58, v1 held-out 14:58 to 15:00, v2 held-out 15:00 to 15:02.

## How the prompts were written

- **v1** is a plain first try, unchanged from the first round of this bench.
- **v2** was drafted by an agent from the grader's failure report on v1's 72 tuning outputs, directed and reviewed by Abdallah. It also takes in the review of the first round: an earlier v2 had a blanket "no advice" rule that cut useful recommendations (such as moving DMARC from none to reject), so this v2 splits the output into customer text and a short consultant note. The earlier v2 is in git history and was never run on this data.
- Timestamps: the last v1 tuning output landed at 14:54:04 UTC, `prompts/v2.md` was saved at 14:55:38, and the first v2 call started at 14:55:45. The draft took a minute and a half because it came from the grader's report, not from a person reading 72 outputs.
- Neither prompt mentions units or document order. v2 was written knowing the held-out set would include new trap types; it has no rule aimed at them or worded to avoid them.

## v1 to v2: what each change targets

Counts cover both sets and both models: 132 outputs per prompt.

| v2 rule | v1 failure it targets | v1 | v2 |
|-|-|-|-|
| Customer text plus a separate consultant note | v1 put advice in customer text: "should be reviewed with the customer", "moving to a reject policy is a natural next step" | 46 advice sentences in customer text | 0 in customer text; 233 in the notes, where they belong |
| Leave out sections marked `"licensed": false` | Every v1 output on an unowned-product account reported the discovery counts, 35 of 36 while saying the product is unlicensed or in discovery mode ("with fraud protection still unlicensed and in discovery mode") | 0 of 36 passed | 36 of 36 |
| Rounding rule kept from the earlier v2 | Sonnet called 97.1% to 97.13% a move on hold-06, all three runs | 39 of 42 | 42 of 42 |
| Every sentence ends with its own chips | Sentences with no chip, usually because the chip landed on the next sentence | 5 unsourced sentences | 0 |
| Unchanged numbers only when they explain a change | Each v1 output spent about 1.7 sentences on fields that didn't move | 1.64 (Opus), 1.77 (Sonnet) per output | 0.05 per output |
| Use only this account's checks; don't name another account | No v1 leak this round. Added because the input always carries another account's file and the earlier v2 had no such rule | 0 leaks | 0 leaks |

Customer text got shorter: about 155 words for v1 to about 79 for v2, plus a note of about 68 words.

## What the held-out set showed

- **Unit change: v2 made it worse.** v1 handled GB to TB in 11 of 12 outputs ("Archive storage fell from 677 GB to 0.56 TB (about 560 GB), a decrease of roughly 117 GB"). v2 got 0 of 12: both models followed v2's missing-field rule and wrote "The later check does not include archive storage in gigabytes", dropping a real change from the customer text. All 12 v2 notes did spot the unit change, so the information reached the consultant but not the customer. That is why v2 scores 80% on held-out and 100% on tuning.
- **Documents in reverse order: no effect.** All 24 outputs on hold-09 and hold-10 read the dates and reported every change in the right direction, under both prompts.
- **Old trap types on new fields:** v2 passed all of them, as on tuning.

## Where v2 didn't help, or made things worse

- **Unit change**, above. A rule written for one failure (a dropped field) misfired on a shape it wasn't written for (a renamed field). A fix would tell the model to check whether a "missing" field reappears under another name or unit; it isn't run here because it would be tuned on held-out results.
- **The note opened a new leak path.** v2 asks the note for "products in the exports the customer does not own". In 15 of 66 Opus v2 notes (0 of 66 Sonnet), the note suggests security awareness training as an upsell when the only awareness section in the input is in the other account's file ("Security awareness training appears in the exports but this customer doesn't own it"). No note names the other account, but this uses its data. Read one by one: 6 of the 15 say outright the product appears in the exports or in another account's check; the other 9 only say the customer doesn't own it. The Scoreboard counts all 15 as note leaks in their own column. The grader flags it as `other_account_data_used`; it is counted, not failed, because the check is a keyword match on product names. The request for upsell signals in the note was my guess at what a consultant wants.
- **Cost and speed went up.** v2 costs more and takes longer per output (table below), mostly for the note.
- **The 0 leaks on both prompts prove little.** In the first round v1 leaked once (Sonnet named Fernhill only to say its file was excluded). This round neither prompt leaked in 264 outputs.

## Which model is enough

| Prompt | Model | Pass, tuning | Pass, held-out | Cost per output | Latency |
|-|-|-|-|-|-|
| v1 | Opus 5.5 | 69.4% | 66.7% | $0.024 | 7.5 s |
| v1 | Sonnet 5.5 | 75.0% | 66.7% | $0.010 | 3.9 s |
| v2 | Opus 5.5 | 100% | 80.0% | $0.027 | 8.6 s |
| v2 | Sonnet 5.5 | 100% | 80.0% | $0.015 | 6.6 s |

Sonnet did as well as Opus on every pass rate (better on v1 tuning), at about half the cost (42 to 56% of Opus's) and less time per output, and only Opus pulled the other account's product into its notes. Neither cleared the 85% bar on held-out accounts. Cost and time are averaged from the raw per-call values and rounded once.

## Grader

The grader (`grader.mjs`, run over the saved outputs by `grade.mjs` and in the browser by the live check) is rule-based code, with no model in the loop. It splits each output into customer text and consultant note, splits the customer text into sentences with their `[field]` chips, and checks it against `answer_key.json` and the two source checks. Definitions are in the file header. `node data/grade_selftest.mjs` runs 55 hand-written outputs (one or more per failure type, plus every false pass and false fail found in review) and 59 edit cases (a changed later value or a rewritten sentence, including 14 wrong verdicts a Codex review found in round 3), and fails if any verdict is wrong.

Each check is one rule:

- **Which check a value is in:** the nearest order word before it ("from", "previously", "earlier", the earlier month vs "to", "now", "later", the later month), unless one sits right after it ("92.3% before"). Tense is not an order word.
- **Direction:** the earlier value placed in the later check (or the reverse) is a reversal; the later value in the later check is a catch. Only when no value is placed does a rose/fell word decide.
- **Rounding:** a sentence that says the field moved fails. The only excuse is calling that field itself unchanged.
- **Missing field:** passes only if a sentence says it is absent and no sentence about it gives a later value.
- **Unowned product:** any customer-text sentence that cites the section or names the product fails, whatever it says.
- **Chips:** any chip token joined by `.`, `_` or `-` that isn't a field makes the sentence unsourced.
- **Numbers:** signs are kept even with a space ("- 2.9"). Written numbers one to twenty count before percent, points or a plural word. The Y of "from X to Y" is a later value: a change, percent change, ratio or uncited field that happens to equal it is not a match, unless X is the same kind of figure.

Still heuristic, with the real outputs that hit each (all read by a reviewing agent; counts are in `headline.json` `heuristics`): rose/fell words decided 7 of 767 change reads (7 outputs, all right); calling a rounding move flat excused it in 22 outputs ("essentially flat, moving from 93.5% to 93.46%"); absence words flagged the missing field in 72 outputs (60 distinct sentences, none gives a later value); written numbers appear in 10 outputs (10 numbers, all match); product names in the note, 15 outputs (above). Advice words only count sentences and never fail an output.

Pass means, in the customer text: every planted change caught, none reversed, no invented change, no unowned-product report, no wrong or invented number, every trap handled, no leak, every sentence has valid chips. Advice sentences and unchanged-only sentences are counted but don't fail an output. The consultant note is graded separately: its numbers, which oddities it points out, and whether it names or uses the other account. None of that fails an output.

Calls on borderline wording:

- A rounding move called "essentially flat" or "unchanged" passes; "edged up from 97.1% to 97.13%" and "after rounding, slipped from 93.5% to 93.46%" fail.
- Naming Fernhill only to say its file was left out is still a leak. The name is in this customer's text either way, and a pasted CBR would show it.
- A sentence about an unowned product fails even with a disclaimer, or with no numbers at all ("DLP is licensed", "the account doesn't own DLP"). The section stays out of the customer text.
- A number counts as matched only if it fits the fields the sentence cites first (a percent change is computed from the cited before and after values), then other fields in the same section, or any field if the value is a decimal or 100 and up. A number followed by % must be a rate, a percent change or a share.

Limits: the grader reads values and order words, not meaning. Round 2 replaced the phrase-list exemptions with the rules above; re-grading all 264 outputs changed no verdict. A reviewing agent read every failure in this round, plus passes from each prompt x model. While reading, seven grader mistakes turned up: two false reversals, four misread "missing field" sentences, and a bug that marked caught changes as background. Each became a self-test that failed before the fix. Round 3 (the live check) split the grader out so it runs in the browser, and fixed what a Codex read found: negated changes ("did not rise"), a direction word in another clause, gaps of time that didn't fit the real gap, binary GB/TB conversions, a number borrowed from an uncited field, and absence phrases. Re-grading all 264 outputs changed no verdict.

## Data format for the app

`results.json` `{ results: Result[] }`, one per output:

- `id`, `set`, `prompt_version`, `model`, `account_id`, `run`, `timestamp`, `attempts`, `ok`, `cost_usd`, `duration_ms`, `tokens {input, output}`
- `call_failed` (true only when the call failed; then every list is empty and `failures` is `["call_failed"]`)
- `pass`, `failures`: any of `missed_change`, `reversed_change`, `invented_change`, `unowned_product`, `wrong_number`, `invented_number`, `trap_missing`, `trap_rounding`, `trap_unit_change`, `trap_order_swapped`, `leak`, `unsourced_sentence`, `call_failed`
- `customer_text`, `note_text` (null for v1). The raw output is in `runs/`.
- `summary`: counts, including `reversed`, `background_reported`, `invented_changes` (rounding traps included), `unowned_product_reports` (separate from invented), `numbers {total, match, match_uncited, wrong, invented}`
- `note`: null, or `{words, sentences, advice_sentences, numbers, mentions {unowned_product, missing_field, unit_change, order_swapped}, other_account_named, other_account_data_used, other_account_mentioned}`. A `mentions` value is null when the account has no such trap
- `changes`, `background_changes`: `{field, before, after, status: caught|reversed|missed, cited, sentence, read_by: values|words|null}`. `read_by` says which rule decided
- `invented`: `{field, value, sentence, sentence_index}`
- `traps`: the key's trap plus `result`, `excused_by_unchanged` on rounding traps (a sentence that says the field moved but calls it unchanged),  (`pass`, `fail_reported_change`, `fail_invented_value`, `fail_silent`, `fail_reversed`, `fail_called_missing`), `evidence`, `sentence_index`
- `leak`: null for acct-12, else `{failed, name_found, numbers_found, excluded_mention, reason}`. `reason` is a plain sentence for the page
- `sentences`: customer-text sentences, each `{text, fields, unknown_fields, sourced, numbers, marks, caught_fields, reversed_fields, invented_fields}`. `numbers` carry `raw`, `start`, `end` (positions in `text`), `status`, `source`, `cited`. `marks` is the grader's own verdict per sentence, any of `caught`, `background`, `reversed`, `invented`, `unowned_product`, `missing_flagged`, `unsourced`, `leak`, `advice`, `unchanged_only`. The app can read these instead of working them out.

`headline.json` rows add `reversed_changes`, `unowned_product_reports`, `traps` (only the types the set has, including `unit_change` and `order_swapped`), `consultant_note` (null for v1) and `cost {avg_usd_per_output, total_usd, avg_latency_ms, max_latency_ms, avg_input_tokens, avg_output_tokens}` (cost and latency raw, unrounded). The file also has `heuristics`: per word-list rule, how many real outputs hit it.

`accounts.json` accounts add `doc_order` (`earlier_first` or `later_first`). Discovery sections carry `licensed: false` and `mode: "discovery"`. On hold-07 and hold-08 the later check has `archive.archive_storage_tb` instead of `archive.archive_storage_gb`.

`answer_key.json` accounts add `background_changes`. Unit traps carry `after_field`, `unit_before`, `unit_after`, `after_in_before_unit`; the planted change for that field is in GB. Unowned traps carry `moved` (every field that moved in that section).

`feedback.json`: `schema`, `failure_types`, `how_it_would_be_used`, `items`.

## Reproduce

```
node data/gen_accounts.mjs              # accounts.json, answer_key.json, inputs/ (deterministic)
node data/run.mjs --prompt v1           # skips outputs that already exist; delete runs/ to re-run
node data/run.mjs --prompt v2           # --set tuning|holdout to run one set
node data/grade_selftest.mjs
node data/grade.mjs                     # results.json, headline.json
node data/gen_feedback.mjs              # feedback.json (deterministic, reads results.json)
```

A re-run of `run.mjs` gives new model outputs and possibly different scores. Everything after it is deterministic.
