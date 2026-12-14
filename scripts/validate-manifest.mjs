// Offline manifest check with the Forge CLI's own @forge/manifest validators (no login needed).
// Usage: node scripts/validate-manifest.mjs   (exit 1 on any error)
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
const require = createRequire(import.meta.url);
const m = require(path.join(globalRoot, '@forge/cli/node_modules/@forge/manifest'));

process.chdir(root);
const file = path.join(root, 'manifest.yml');
const results = [];
const full = await m.validate(false, file);
results.push(['schema+full', full]);
for (const name of ['ProductTriggerValidationProcessor', 'AgentProductContextValidationProcessor']) {
  if (m[name]) results.push([name, await new m[name]({}).process(file)]);
}
let failed = false;
for (const [name, r] of results) {
  const errors = (r.errors || []).filter((e) => e.level !== 'warning');
  if (!r.success || errors.length) failed = true;
  console.log(`${name}: ${r.success ? 'ok' : 'FAILED'}`);
  for (const e of r.errors || []) console.log(`  ${e.level} line ${e.line}: ${e.message}`);
}
process.exit(failed ? 1 : 0);
