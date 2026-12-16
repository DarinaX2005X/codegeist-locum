// Use Forge's supported CLI and its current feature flags, including app.rovo.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const options = {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  stdio: 'inherit',
  windowsHide: true,
};
const lint = ['-NoProfile', '-NonInteractive', '-Command',
  "$ErrorActionPreference='Stop'; forge lint; exit $LASTEXITCODE"];
let run;
if (process.platform === 'win32') {
  run = spawnSync('pwsh.exe', lint, options);
  if (run.error?.code === 'ENOENT') run = spawnSync('powershell.exe', lint, options);
} else {
  run = spawnSync('forge', ['lint'], options);
}
if (run.error) console.error('Could not start the Forge CLI. Install @forge/cli and check your PATH.');
process.exitCode = run.status ?? 1;
