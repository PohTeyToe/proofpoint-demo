# Health check analysis, graded live

Live: https://proofpoint-demo.vercel.app

Proofpoint's Professional Services team describes a "health check analysis" app in its [AWS post on Amazon Q Business](https://aws.amazon.com/blogs/machine-learning/unlocking-the-future-of-professional-services-how-proofpoint-uses-amazon-q-business/): Amazon Q Apps "compares files, providing an overview of key changes between two health checks, and a generated summary to help support customer business reviews (CBRs)". The post also says the team spent "a significant amount of time prompt engineering" and tested for accuracy. This page is that testing, made visible and editable.

Built by Abdallah Safi for Proofpoint's AI Integration Intern posting ([R15131](https://proofpoint.wd5.myworkdayjobs.com/en-US/ProofpointCareers/job/Toronto-Canada/AI-Integration-Intern_R15131)). Proofpoint didn't ask for it and isn't involved. [LinkedIn](https://www.linkedin.com/in/abdallah-safi)

**Finding:** a better prompt broke the GB to TB storage change. On the 10 held-out accounts v2 passed 80% of outputs and v1 66.7%, on both models. But when archive storage switched from GB to TB, v1 handled it in 11 of 12 outputs and v2 in 0 of 12: v2's own missing-field rule made both models call the field missing. Every v2 consultant note flagged the unit change (12 of 12); it never reached the customer text.

## What you see

The first screen is the check itself. On the left, two health checks for one mock account, earlier and later. On the right, a saved Claude summary of what changed types itself in, and the grader marks each sentence as it lands: green when every check on it passed, red with the reason when one failed, gray when there was nothing it could verify. Each number is underlined as match, wrong or invented, and a line runs from the sentence to the fields it cites.

- **Trap chips** open the account for each trap: unit change, unowned product, missing field, rounding-only move, checks in reverse order. The first two open on the prompt that fails them.
- **Prompt, model and run** swap the saved output: v1 or v2, Sonnet 5.5 or Opus 5.5, run 1 to 3.
- **Edit the later check.** Every later value is an input. The answer key is rebuilt from your edit (`keyForLaterCheck` in `data/grader.mjs`) and the summary is graded again in your browser. Set SPF below its earlier value and "SPF pass rate rose to 91.8%" turns red as a reversed change with a wrong number.
- **Rewrite a sentence.** Click Rewrite, type anything with a `[field]` chip, and the grader marks it. Name the other customer and it fails as a leak.
- **Other pages:** Scores (pass rate against an 85% line, trap results, cost and latency per prompt and model), Prompt changes (where v2 got worse first, then both prompts), Monitoring (a feedback schema with 5 labelled mock examples), Guide.

No model runs on the page. The summaries are the 264 outputs saved on 2026-12-11; the grading is live.

## Run it

```
npm install
npm run dev        # http://localhost:8000
npm run build      # type check, sentence-mark check, static build to dist/
npm run preview    # serve dist/ on http://localhost:8000
```

The build is static with no backend, keys or secrets. It deploys to Vercel as-is (framework preset Vite, output `dist`).

`npm run build` first runs `scripts/check-marks.ts`. The page grades in the browser with `data/grader.mjs`, the same file `data/grade.mjs` uses to write `results.json`. The check runs the browser path (the saved text rebuilt as the editable draft, the unedited later check, the rebuilt answer key) over all 264 outputs and fails the build if any verdict, mark, number position or trap result differs from `results.json`. It also fails if a mark, failure, trap type or trap outcome has no label, if a stored number position doesn't cut out the number the grader checked, or if a feedback failure type has no place on the Monitoring page.

## Data and sources

Everything the app shows comes from `data/`. Numbers on screen are read from those files, not typed in: pass rates, trap counts, cost and latency, the cost share and the "Sonnet did as well as Opus" verdict (computed from `headline.json` in `src/lib/data.ts`), the note leak counts, the grader-rule counts on the Guide (`headline.json` `heuristics`), the run numbers, the worked rounding and unit examples (from `answer_key.json`), the example sentences (from `results.json`), and the CLI command (from a saved run). Typed in the UI: the links, the AWS quote, the trap descriptions, the failure-type routing on Monitoring, and one historical line on Prompt changes (in the first round v1 leaked once), which comes from `data/SOURCES.md` because first-round outputs aren't in `data/`. `data/SOURCES.md` has the full list. In short:

| File | What it is | Real or mock |
|-|-|-|
| `accounts.json`, `answer_key.json`, `inputs/` | 22 accounts with before and after checks, planted changes, background changes, traps, and the exact documents each call saw | Mock, from `gen_accounts.mjs` (seed 20261211) |
| `prompts/v1.md`, `prompts/v2.md` | The two prompts | Both drafted by an agent and directed and reviewed by Abdallah; v2 came from the grader's failure report on v1 |
| `runs/` | 264 raw outputs with model, run, timestamps, attempts, CLI command, prompt hash, tokens, cost and duration | Real model outputs, 2026-12-11 |
| `results.json`, `headline.json` | Grades per output and per set, prompt and model | Real grades of real outputs |
| `feedback.json` | Feedback schema plus 5 labelled examples | Mock consultants and comments. Each points at a real output and its real verdict |
| `logs/` | Console logs of the four run batches | Real |

Public sources used: the AWS post above, the R15131 posting, and R15096-1, another Proofpoint posting on the same Workday board (testing AI workflows for "accuracy, reliability, and data confidentiality", which is why the leak test exists). I set the 85% bar; `data/SOURCES.md` says where the number came from.

## Real and mock

- **Real:** the 264 model outputs and every grade on them. The grader is plain code you can rerun.
- **Mock:** every account name, health-check value and field name, the account picker, and all consultant feedback. The UI labels each of these.

## What it does not claim

- Nothing about Proofpoint's real health-check fields, apps or error rates. The field names are a guess.
- No ChatGPT column. The calls ran through the Claude CLI; adding another vendor would compare setups as much as models.
- The grader is rule-based, with no model in the loop. Each check is one rule (a change's direction comes from which value a sentence puts in the later check; a missing field passes only if no sentence gives it a later value; a sentence that cites or names an unowned product fails). Some rules still use word lists: rose/fell words (7 of 767 change reads), "flat" excusing a rounding move (22 outputs), absence words for a missing field (72), written numbers (10), product names in notes (15). A reviewing agent read every output that hit one, and every failure.
- v2 was drafted from v1's failures on the 12 tuning accounts, so v2's 100% there proves little. On the 10 held-out accounts v2 scored 80% on both models: its missing-field rule made both models call a GB-to-TB unit change a missing field. No prompt was changed after the held-out results were read.
- Neither prompt leaked another customer's name or numbers in the customer text. The notes got flagged: in 15 of 66 Opus v2 consultant notes (0 of 66 Sonnet) the note mentions a product that only the other customer's file shows, without naming it. Read one by one, 6 of the 15 say the product appears in the exports; the other 9 only say the customer doesn't own it. The Scoreboard counts these as note flags in their own column; the grader doesn't fail them.
- Cost is the list-price figure the CLI reports; the calls ran on a subscription, so nothing was billed. On this task Sonnet did as well as Opus on every pass rate, at about half the cost (42 to 56% of Opus's). Neither cleared the bar on held-out accounts.
- Nothing reached a customer, and nothing here describes how Proofpoint's team actually works. The consultant workflow in the Guide is a guess.
- The Monitoring examples are made up and show a format. No rates, trends or conclusions come from them.

## Reproduce the grade

```
git clone https://github.com/PohTeyToe/proofpoint-demo && cd proofpoint-demo && npm install
node data/grade_selftest.mjs   # made-up test outputs per failure type, plus edits to the later check; exits 1 on a wrong verdict
node data/grade.mjs            # rewrites results.json and headline.json from the saved outputs
node data/gen_feedback.mjs     # rewrites the mock feedback examples (deterministic)
```

Grading the saved outputs is deterministic. `node data/run.mjs --prompt v1` (and `v2`) makes new model calls through the Claude CLI and only fills in outputs that are missing; delete `data/runs/` to re-run, and expect different scores.

## Layout

```
data/            inputs, outputs, grader (grader.mjs runs in node and the browser) and generators (see data/SOURCES.md)
scripts/         check-marks.ts, run before every build
src/lib/         data loading, live grading and the editable draft, grader-mark labels, routing, formatting
src/views/       Workspace (the live check), Scoreboard, Prompts, Monitoring, Guide
src/components/  small UI pieces
```
