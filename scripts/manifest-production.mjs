// Production is deployed without the development-only `locum-check` web trigger (security, and
// «Runs on Atlassian»: forge eligibility rejects apps with a webtrigger module).
// Usage, in PowerShell from the repository root:
//   node scripts/manifest-production.mjs strip ; forge deploy -e production ; node scripts/manifest-production.mjs restore
// `strip` keeps the original as manifest.dev.yml.bak; `restore` puts it back. `strip` refuses if a backup exists.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = path.join(root, 'manifest.yml');
const backup = path.join(root, 'manifest.dev.yml.bak');
const mode = process.argv[2];

if (mode === 'strip') {
  if (existsSync(backup)) throw new Error('manifest.dev.yml.bak exists: run restore first');
  const text = readFileSync(manifest, 'utf8');
  // Remove the webtrigger module block and the check function entry.
  let out = text.replace(/\n {2}webtrigger:\n(?: {4}.*\n| {6}.*\n| {8}.*\n)+/, '\n');
  out = out.replace(/\n {4}- key: check\n {6}handler: backend\/index\.onCheck\n/, '\n');
  if (out.includes('locum-check') || out.includes('onCheck')) throw new Error('could not strip the check web trigger; manifest layout changed');
  renameSync(manifest, backup);
  writeFileSync(manifest, out);
  console.log('manifest.yml stripped of locum-check (original in manifest.dev.yml.bak)');
} else if (mode === 'restore') {
  if (!existsSync(backup)) throw new Error('no manifest.dev.yml.bak to restore');
  renameSync(backup, manifest);
  console.log('manifest.yml restored');
} else {
  console.log('usage: node scripts/manifest-production.mjs strip|restore');
  process.exit(2);
}
