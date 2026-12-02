export type Message = { role: 'system' | 'user' | 'assistant'; content: string };
export type ModelEnv = {
  LLM_PROVIDER?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  LLM_API_KEY?: string;
  LLM_ZDR?: string;
};

export class ModelError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const defaultUrls = {
  openrouter: 'https://openrouter.ai/api/v1',
  fastrouter: 'https://api.fastrouter.ai/api/v1',
  compatible: '',
};

export function getModelConfig(env: ModelEnv) {
  const provider = env.LLM_PROVIDER ?? 'openrouter';
  if (provider !== 'openrouter' && provider !== 'fastrouter' && provider !== 'compatible') {
    throw new ModelError('invalid_config', 'LLM_PROVIDER must be mock, openrouter, fastrouter or compatible.');
  }
  if (env.LLM_ZDR !== undefined && !['true', 'false'].includes(env.LLM_ZDR)) {
    throw new ModelError('invalid_config', 'LLM_ZDR must be true or false.');
  }
  const zdr = env.LLM_ZDR !== 'false';
  const baseUrl = (env.LLM_BASE_URL ?? defaultUrls[provider]).replace(/\/+$/, '');
  const url = URL.parse(baseUrl);
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new ModelError('invalid_config', 'LLM_BASE_URL must be an HTTPS API base URL without credentials, query or fragment.');
  }
  if (zdr && (provider === 'compatible' || baseUrl !== defaultUrls[provider])) {
    throw new ModelError('invalid_config', 'ZDR requires the official OpenRouter or FastRouter.ai API base URL.');
  }
  const model = env.LLM_MODEL?.trim() || 'openai/gpt-oss-20b';
  const baseModel = provider === 'fastrouter' ? model.replace(/:zdr$/, '') : model;
  if (zdr && baseModel.includes(':')) {
    throw new ModelError('invalid_config', 'Choose a plain model ID without routing modifiers in ZDR mode.');
  }
  const key = env.LLM_API_KEY?.trim();
  if (!key) throw new ModelError('missing_key', 'Set the server-side LLM_API_KEY for live inference.');
  return { provider, baseUrl, model, key, zdr };
}

export function buildRequest(config: ReturnType<typeof getModelConfig>, messages: Message[]) {
  const model = config.zdr && config.provider === 'fastrouter' && !config.model.endsWith(':zdr')
    ? config.model + ':zdr'
    : config.model;
  return {
    url: config.baseUrl + '/chat/completions',
    body: {
      model, messages, max_tokens: 800,
      ...(config.zdr && config.provider === 'openrouter'
        ? { provider: { zdr: true, data_collection: 'deny' } }
        : {}),
    },
  };
}

export async function askModel(env: ModelEnv, messages: Message[], send: typeof fetch = fetch) {
  const config = getModelConfig(env);
  const { url, body } = buildRequest(config, messages);
  const signal = AbortSignal.timeout(25_000);
  let response: Response;
  try {
    response = await send(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal,
    });
  } catch {
    throw new ModelError(signal.aborted ? 'upstream_timeout' : 'upstream_fetch_failed', 'Could not reach the model provider.');
  }
  if (!response.ok) {
    const code = response.status >= 300 && response.status < 400 ? 'upstream_redirect' : 'upstream_http_error';
    throw new ModelError(code, 'Model request failed (HTTP ' + response.status + ').', response.status);
  }
  const payload = await response.json().catch(() => null) as { choices?: { message?: { content?: unknown } }[] } | null;
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new ModelError('invalid_response', 'Model returned no answer.');
  return content.trim();
}
