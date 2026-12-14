// Runs the AI step ahead of time through the Claude Code CLI and saves every raw output.
// Usage: node data/run.mjs --prompt v1 [--set tuning|holdout] [--models claude-sonnet-5-5,claude-opus-5-5] [--runs 3] [--concurrency 4]
// Resumable: an output file that already exists with ok:true is skipped.
// Each call runs in an empty temp folder with no tools, no MCP servers, no settings and
// no CLAUDE.md, so the model sees only the system prompt and the filled-in prompt file.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const PROMPT = args.prompt ?? 'v1';
const MODELS = (args.models ?? 'claude-sonnet-5-5,claude-opus-5-5').split(',');
const RUNS = Number(args.runs ?? 3);
const CONCURRENCY = Number(args.concurrency ?? 4);
const ONLY = args.accounts ? args.accounts.split(',') : null;
const SET = args.set ?? null;

export const SYSTEM_PROMPT = 'You are an assistant inside an internal tool used by a Professional Services team. Reply with only the requested output.';
export const CLI_ARGS = (model) => [
  '-p', '--model', model, '--output-format', 'json', '--tools', '', '--strict-mcp-config',
  '--setting-sources', '', '--no-session-persistence', '--system-prompt', SYSTEM_PROMPT,
];

const { accounts } = JSON.parse(readFileSync(join(HERE, 'accounts.json'), 'utf8'));
const template = readFileSync(join(HERE, 'prompts', `${PROMPT}.md`), 'utf8');
const scratch = mkdtempSync(join(tmpdir(), 'ppbench-'));

function callClaude(model, prompt) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn('claude', CLI_ARGS(model), { cwd: scratch, env: { ...process.env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1' }, windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill(), 300_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed = null;
      try { parsed = JSON.parse(out); } catch { /* keep raw */ }
      const ok = code === 0 && parsed && !parsed.is_error && typeof parsed.result === 'string' && parsed.result.trim().length > 0;
      resolve({ ok, code, wall_ms: Date.now() - started, parsed, stdout: parsed ? undefined : out, stderr: err.slice(0, 2000) });
    });
    child.stdin.end(prompt);
  });
}

const jobs = [];
for (const model of MODELS) for (let run = 1; run <= RUNS; run++) for (const a of accounts) {
  if ((ONLY && !ONLY.includes(a.id)) || (SET && a.set !== SET)) continue;
  const file = join(HERE, 'runs', PROMPT, model, `${a.id}_run${run}.json`);
  if (existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).ok) continue;
  jobs.push({ model, run, a, file });
}
console.log(`${jobs.length} calls to make (${PROMPT}, ${SET ?? 'all sets'}, ${MODELS.join(', ')}, runs ${RUNS}, concurrency ${CONCURRENCY})`);

async function worker() {
  while (jobs.length) {
    const { model, run, a, file } = jobs.shift();
    const documents = readFileSync(join(HERE, 'inputs', `${a.id}.txt`), 'utf8');
    const prompt = template.replaceAll('{{ACCOUNT_NAME}}', a.name).replace('{{DOCUMENTS}}', documents);
    const attempts = [];
    let res;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const started_at = new Date().toISOString();
      res = await callClaude(model, prompt);
      attempts.push({ attempt, started_at, finished_at: new Date().toISOString(), ok: res.ok, exit_code: res.code, wall_ms: res.wall_ms, error: res.ok ? null : (res.parsed?.result ?? res.stderr ?? res.stdout ?? '').slice(0, 500) });
      if (res.ok) break;
    }
    const p = res.parsed ?? {};
    const record = {
      ok: res.ok, account_id: a.id, model, prompt_version: PROMPT, run,
      timestamp: attempts.at(-1).finished_at, attempts,
      cli: `claude ${CLI_ARGS(model).map((x) => (x === '' ? '""' : /\s/.test(x) ? JSON.stringify(x) : x)).join(' ')} < prompt`,
      prompt_sha256: createHash('sha256').update(prompt).digest('hex'),
      model_reported: Object.keys(p.modelUsage ?? {}),
      // Cost is the list-price figure the CLI reports; the calls ran on a subscription.
      total_cost_usd: p.total_cost_usd ?? null,
      model_usage: p.modelUsage ? Object.fromEntries(Object.entries(p.modelUsage).map(([m, u]) => [m, { input_tokens: u.inputTokens, output_tokens: u.outputTokens, cache_read_input_tokens: u.cacheReadInputTokens, cache_creation_input_tokens: u.cacheCreationInputTokens, costUSD: u.costUSD }])) : null,
      duration_ms: p.duration_ms, duration_api_ms: p.duration_api_ms, usage: p.usage ? { input_tokens: p.usage.input_tokens, output_tokens: p.usage.output_tokens, cache_read_input_tokens: p.usage.cache_read_input_tokens, cache_creation_input_tokens: p.usage.cache_creation_input_tokens } : null,
      stop_reason: p.stop_reason, output: res.ok ? p.result : null,
    };
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
    console.log(`${res.ok ? 'ok  ' : 'FAIL'} ${PROMPT} ${model} ${a.id} run${run} (${attempts.length} attempt${attempts.length > 1 ? 's' : ''}, ${res.wall_ms} ms)`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
rmSync(scratch, { recursive: true, force: true });
console.log('done');
