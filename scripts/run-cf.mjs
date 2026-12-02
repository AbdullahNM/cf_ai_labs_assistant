import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function runCf(args, env = process.env) {
  const cli = fileURLToPath(new URL('../node_modules/cf/bin/cf', import.meta.url));
  const child = spawn(process.execPath, [cli, ...args], {
    env: { ...env, CF_SEND_TELEMETRY: 'false', WRANGLER_SEND_METRICS: 'false' },
    stdio: 'inherit',
  });
  child.on('exit', code => { process.exitCode = code ?? 1; });
}
