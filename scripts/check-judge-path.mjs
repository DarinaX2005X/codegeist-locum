// The judge-path check: «does Locum pass» as a command.
//   npm run check:judge                 all steps against the development install
//   npm run check:judge -- --keep       skip the final sample removal
//   npm run check:judge -- --expect-fail   for a LOCUM_FAULT run: exit 0 only if some step fails
// Needs .locum-check.json in the repository root (gitignored): { "url": "<locum-check web trigger URL>",
// "token": "<LOCUM_CHECK_TOKEN>", "as": "<accountId of the person the check acts as>" }.
// The token travels in the `x-locum-check` header; `as` must be listed in LOCUM_CHECK_AS. The trigger answers
// only in the development environment and is stripped from the production manifest.
// Set it up once (PowerShell): forge variables set -e development --encrypt LOCUM_CHECK_TOKEN <token>;
// forge variables set -e development LOCUM_CHECK_AS <accountId[,accountId]>; forge deploy -e development;
// forge webtrigger create -f locum-check -s <site> -p Jira -e development (PowerShell).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
let cfg;
try {
  cfg = JSON.parse(readFileSync(path.join(root, '.locum-check.json'), 'utf8'));
} catch {
  console.error('Missing .locum-check.json (url, token, as). See the header of this script.');
  process.exit(2);
}

const STEPS = ['ping', 'health', 'sample', 'mark-out', 'mention', 'hand-off', 'return', ...(args.has('--keep') ? [] : ['remove'])];

async function run(step, extra = {}) {
  const u = new URL(cfg.url);
  u.searchParams.set('step', step);
  u.searchParams.set('as', cfg.as);
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, String(v));
  const started = Date.now();
  const res = await fetch(u, { headers: { 'x-locum-check': cfg.token }, signal: AbortSignal.timeout(70000) });
  if (!res.ok) return { status: 'failed', message: `HTTP ${res.status} ${(await res.text()).slice(0, 200)}`, ms: Date.now() - started };
  const body = await res.json().catch(() => ({ status: 'failed', message: `HTTP ${res.status}` }));
  return { ...body, ms: Date.now() - started };
}

let failed = 0;
let pending = 0;
for (const step of STEPS) {
  let r = await run(step);
  // The sample is generated on a queue: poll until ready (up to ~5 minutes).
  for (let i = 0; step === 'sample' && r.status === 'ok' && r.waiting && i < 30; i++) {
    await new Promise((x) => setTimeout(x, 10000));
    r = await run(step);
  }
  const state = String(r.status === "ok" && r.pending ? "pending" : r.status);
  if (state === 'failed') failed++;
  if (state === 'pending') pending++;
  const { status, step: _s, ms, ...rest } = r;
  console.log(`${state.padEnd(8)} ${step.padEnd(9)} ${String(ms).padStart(6)} ms  ${JSON.stringify(rest)}`);
  if (state === 'failed' && ['ping', 'sample'].includes(step)) break;
}
console.log(`\n${failed ? 'FAILED' : 'PASSED'}: ${failed} failed, ${pending} pending of ${STEPS.length} steps.`);
if (args.has('--expect-fail')) process.exit(failed ? 0 : 1);
process.exit(failed ? 1 : 0);
