import { bindings, defineConfig, exports as workerExports } from 'cf/config';

const provider = process.env.LLM_PROVIDER ?? 'mock';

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
      SESSIONS: bindings.durableObject({ worker: 'cf-ai-labs-assistant', exportName: 'Session' }),
      LLM_API_KEY: provider !== 'mock' ? bindings.secret() : undefined,
      LLM_PROVIDER: bindings.text(provider),
      LLM_MODEL: process.env.LLM_MODEL ? bindings.text(process.env.LLM_MODEL) : undefined,
      LLM_BASE_URL: process.env.LLM_BASE_URL ? bindings.text(process.env.LLM_BASE_URL) : undefined,
      LLM_ZDR: bindings.text(process.env.LLM_ZDR ?? 'true'),
    },
  },
});
