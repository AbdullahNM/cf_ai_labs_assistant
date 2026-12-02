export type Message = { role: 'system' | 'user' | 'assistant'; content: string };
export type ModelEnv = {
  AI?: Pick<Ai, 'run'>;
  LLM_PROVIDER?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  LLM_API_KEY?: string;
  LLM_ZDR?: string;
  LLM_AI_GATEWAY_ID?: string;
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

type HttpModelConfig = { provider: keyof typeof defaultUrls; baseUrl: string; model: string; key: string; zdr: boolean };
type WorkersAiConfig = { provider: 'workers-ai'; model: string; ai: Pick<Ai, 'run'>; gatewayId?: string };
const MAX_OUTPUT_TOKENS = 800;
const MODEL_TIMEOUT_MS = 25_000;

export function getModelName(env: ModelEnv) {
  return env.LLM_MODEL?.trim() || (env.LLM_PROVIDER === 'workers-ai'
    ? '@cf/meta/llama-4-scout-17b-16e-instruct'
    : 'openai/gpt-oss-20b');
}

export function getModelConfig(env: ModelEnv): HttpModelConfig | WorkersAiConfig {
  const provider = env.LLM_PROVIDER ?? 'openrouter';
  if (env.LLM_ZDR !== undefined && !['true', 'false'].includes(env.LLM_ZDR)) {
    throw new ModelError('invalid_config', 'LLM_ZDR must be true or false.');
  }
  const zdr = env.LLM_ZDR !== 'false';
  const model = getModelName(env);
  if (provider === 'workers-ai') {
    if (zdr) {
      throw new ModelError('invalid_config', 'Workers AI requires LLM_ZDR=false because strict router ZDR is unavailable on this route.');
    }
    if (!/^@cf\/[\w.-]+\/[\w.-]+$/.test(model)) {
      throw new ModelError('invalid_config', 'LLM_MODEL must be a native Workers AI model ID.');
    }
    const gatewayId = env.LLM_AI_GATEWAY_ID?.trim();
    if (gatewayId === '') throw new ModelError('invalid_config', 'LLM_AI_GATEWAY_ID must be nonempty when set.');
    if (!env.AI) throw new ModelError('missing_binding', 'Configure the Workers AI binding.');
    return { provider, model, ai: env.AI, gatewayId };
  }
  if (provider !== 'openrouter' && provider !== 'fastrouter' && provider !== 'compatible') {
    throw new ModelError('invalid_config', 'LLM_PROVIDER must be mock, openrouter, fastrouter, compatible or workers-ai.');
  }
  const baseUrl = (env.LLM_BASE_URL ?? defaultUrls[provider]).replace(/\/+$/, '');
  const url = URL.parse(baseUrl);
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new ModelError('invalid_config', 'LLM_BASE_URL must be an HTTPS API base URL without credentials, query or fragment.');
  }
  if (zdr && (provider === 'compatible' || baseUrl !== defaultUrls[provider])) {
    throw new ModelError('invalid_config', 'ZDR requires the official OpenRouter or FastRouter.ai API base URL.');
  }
  const baseModel = provider === 'fastrouter' ? model.replace(/:zdr$/, '') : model;
  if (zdr && baseModel.includes(':')) {
    throw new ModelError('invalid_config', 'Choose a plain model ID without routing modifiers in ZDR mode.');
  }
  const key = env.LLM_API_KEY?.trim();
  if (!key) throw new ModelError('missing_key', 'Set the server-side LLM_API_KEY for live inference.');
  return { provider, baseUrl, model, key, zdr };
}

export function buildRequest(config: HttpModelConfig, messages: Message[]) {
  const model = config.zdr && config.provider === 'fastrouter' && !config.model.endsWith(':zdr')
    ? config.model + ':zdr'
    : config.model;
  return {
    url: config.baseUrl + '/chat/completions',
    body: {
      model, messages, max_tokens: MAX_OUTPUT_TOKENS,
      ...(config.zdr && config.provider === 'openrouter'
        ? { provider: { zdr: true, data_collection: 'deny' } }
        : {}),
    },
  };
}

function answerText(content: unknown) {
  if (typeof content !== 'string' || !content.trim()) throw new ModelError('invalid_response', 'Model returned no answer.');
  return content.trim();
}

// Documented Workers AI and AI Gateway codes for transient binding failures.
const nativeErrorStatuses = new Map([
  [3007, 408], [3008, 408], [3036, 429], [3040, 429],
  [2002, 500], [2018, 429], [7005, 503],
]);

function nativeErrorStatus(error: unknown) {
  if (!error || typeof error !== 'object') return undefined;
  const { status, statusCode, code, message } = error as {
    status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown;
  };
  for (const value of [status, statusCode]) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 400 && value <= 599) return value;
  }
  // A binding error can have a structured code or a leading "code: detail".
  const messageCode = typeof message === 'string'
    ? /^(?:(?:InferenceUpstreamError|AiGatewayError):\s*)?(\d{4}):/.exec(message)?.[1]
    : undefined;
  for (const value of [code, messageCode]) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d{4}$/.test(value))) continue;
    const documentedStatus = nativeErrorStatuses.get(Number(value));
    if (documentedStatus !== undefined) return documentedStatus;
  }
}

async function askWorkersAi(config: WorkersAiConfig, messages: Message[]) {
  const { ai, model, gatewayId } = config;
  const inputs = { messages, max_tokens: MAX_OUTPUT_TOKENS };
  const signal = AbortSignal.timeout(MODEL_TIMEOUT_MS);
  const gateway = gatewayId ? { id: gatewayId, skipCache: true, collectLog: false } : undefined;
  let payload: { response?: unknown } | null;
  try {
    payload = await ai.run(model, inputs, { signal, gateway });
  } catch (error) {
    if (signal.aborted) throw new ModelError('upstream_timeout', 'Workers AI inference failed.');
    throw new ModelError('upstream_binding_failed', 'Workers AI inference failed.', nativeErrorStatus(error));
  }
  return answerText(payload?.response);
}

export async function askModel(env: ModelEnv, messages: Message[], send: typeof fetch = fetch) {
  const config = getModelConfig(env);
  if (config.provider === 'workers-ai') return askWorkersAi(config, messages);
  const { url, body } = buildRequest(config, messages);
  const signal = AbortSignal.timeout(MODEL_TIMEOUT_MS);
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
    await response.body?.cancel().catch(() => {});
    const code = response.status >= 300 && response.status < 400 ? 'upstream_redirect' : 'upstream_http_error';
    throw new ModelError(code, 'Model request failed (HTTP ' + response.status + ').', response.status);
  }
  const payload = await response.json().catch(() => null) as {
    choices?: { finish_reason?: unknown; message?: { content?: unknown } }[];
  } | null;
  const choice = payload?.choices?.[0];
  const content = choice?.message?.content;
  if (choice?.finish_reason === 'length' && (content == null || typeof content === 'string' && !content.trim())) {
    throw new ModelError('upstream_output_limit', 'The model reached its output limit without an answer.');
  }
  return answerText(content);
}
