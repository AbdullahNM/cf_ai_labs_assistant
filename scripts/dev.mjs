import { parseArgs } from 'node:util';
import { runCf } from './run-cf.mjs';

const { values } = parseArgs({
  options: {
    provider: { type: 'string' }, model: { type: 'string' },
    'base-url': { type: 'string' }, zdr: { type: 'string' }, port: { type: 'string' },
    'ai-gateway-id': { type: 'string' },
  },
});

const env = { ...process.env };
for (const [flag, name] of Object.entries({
  provider: 'LLM_PROVIDER', model: 'LLM_MODEL', 'base-url': 'LLM_BASE_URL', zdr: 'LLM_ZDR',
  'ai-gateway-id': 'LLM_AI_GATEWAY_ID',
})) {
  if (values[flag] !== undefined) env[name] = values[flag];
}

runCf(['dev', '--', '--port', values.port ?? '8787', '--host', '127.0.0.1', '--strictPort'], env);
