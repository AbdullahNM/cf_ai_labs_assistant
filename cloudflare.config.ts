import { bindings, defineConfig, exports as workerExports } from 'cf/config';

const dnsPortal = process.env.LABS_MCP_PORTAL_URL;
const text = (value: string | undefined) => value ? bindings.text(value) : undefined;
const provider = process.env.LLM_PROVIDER ?? 'mock';
const native = provider === 'workers-ai';
const gatewayId = process.env.LLM_AI_GATEWAY_ID;

export default defineConfig({
  worker: {
    name: 'cf-ai-labs-assistant',
    entrypoint: './src/index.ts',
    compatibilityDate: '2026-12-02',
    workersDev: false,
    previewUrls: false,
    domains: process.env.LABS_CUSTOM_DOMAIN ? [process.env.LABS_CUSTOM_DOMAIN] : [],
    exports: { Session: workerExports.durableObject({ storage: 'sqlite' }) },
    env: {
      LABS_CUSTOM_DOMAIN: dnsPortal ? text(process.env.LABS_CUSTOM_DOMAIN) : undefined,
      LABS_MCP_PORTAL_URL: text(dnsPortal),
      LABS_MCP_ZONE_ID: dnsPortal ? text(process.env.LABS_MCP_ZONE_ID) : undefined,
      LABS_MCP_ACCESS_ISSUER: dnsPortal ? text(process.env.LABS_MCP_ACCESS_ISSUER) : undefined,
      LABS_MCP_ACCESS_AUD: dnsPortal ? text(process.env.LABS_MCP_ACCESS_AUD) : undefined,
      LABS_MCP_OWNER_EMAIL: dnsPortal ? text(process.env.LABS_MCP_OWNER_EMAIL) : undefined,
      LABS_MCP_CLIENT_ID: dnsPortal ? bindings.secret() : undefined,
      LABS_MCP_CLIENT_SECRET: dnsPortal ? bindings.secret() : undefined,
      SESSIONS: bindings.durableObject({ worker: 'cf-ai-labs-assistant', exportName: 'Session' }),
      AI: native ? bindings.ai({ dev: { remote: true } }) : undefined,
      LLM_API_KEY: provider !== 'mock' && !native ? bindings.secret() : undefined,
      LLM_PROVIDER: bindings.text(provider),
      LLM_MODEL: process.env.LLM_MODEL ? bindings.text(process.env.LLM_MODEL) : undefined,
      LLM_BASE_URL: process.env.LLM_BASE_URL ? bindings.text(process.env.LLM_BASE_URL) : undefined,
      LLM_ZDR: bindings.text(process.env.LLM_ZDR ?? 'true'),
      LLM_AI_GATEWAY_ID: native && gatewayId !== undefined ? bindings.text(gatewayId) : undefined,
    },
  },
});
