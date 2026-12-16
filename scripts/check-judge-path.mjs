// Read-only smoke test for the Forge development install. Run with npm run check:judge.
// The ignored .locum-check.json must specify url, token and a user account ID in as.
// The same account must appear in the development variable LOCUM_CHECK_AS.
// Never include the token or the web trigger URL in logs or a submission.
import { readFileSync } from 'node:fs';

let cfg;
try {
  cfg = JSON.parse(readFileSync(new URL('../.locum-check.json', import.meta.url), 'utf8'));
  if (!['url','token','as'].every(k => typeof cfg[k] === 'string' && cfg[k].trim()) ||
      new URL(cfg.url).protocol !== 'https:') throw new Error();
} catch {
  console.error('Configure .locum-check.json with the development HTTPS url, token and as.');
  process.exit(2);
}

const probes = {
  ping: data => data.accountType === 'atlassian' && data.identityMatched === true,
  desk: data => data.selfFirst === true && data.directory >= 1 && data.missingNames === 0 &&
    [data.candidates, data.topics, data.withCover, data.history].every(v => Number.isInteger(v) && v >= 0) &&
    data.withCover <= data.topics && typeof data.fallback === 'boolean',
};

for (const [step, check] of Object.entries(probes)) {
  const u = new URL(cfg.url);
  u.searchParams.set('step', step);
  u.searchParams.set('as', cfg.as);
  const started = Date.now();
  try {
    const res = await fetch(u, { headers: { 'x-locum-check': cfg.token }, redirect: 'error', signal: AbortSignal.timeout(70000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.step !== step || data.status !== 'ok' || !check(data)) throw new Error('unexpected response');
    const summary = step === 'ping' ? 'verified identity' :
      [data.directory+' people',data.withCover+'/'+data.topics+' topics covered', data.history+' activity records',
       'Teamwork Graph '+data.teamworkGraph, 'Confluence '+data.confluence, 'fallback '+data.fallback].join(', ');
    console.log('PASS', step, Date.now() - started, 'ms', summary);
  } catch (e) {
    const reason = /^HTTP \d+$/.test(e.message) ? e.message : 'Check the deployed version and development logs.';
    console.error('FAIL', step, reason);
    process.exitCode = 1;
    break;
  }
}
