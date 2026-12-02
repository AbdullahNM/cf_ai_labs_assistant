import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRequest, getModelConfig, askModel } from '../src/model.ts';

const messages = [{ role: 'user', content: 'Which labs exist?' }];
const key = 'test-key';

test('OpenRouter defaults to a cheap model and requests ZDR', () => {
  const request = buildRequest(getModelConfig({ LLM_API_KEY: key }), messages);
  assert.equal(request.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(request.body.model, 'openai/gpt-oss-20b');
  assert.deepEqual(request.body.provider, { zdr: true, data_collection: 'deny' });
});

test('FastRouter uses the documented ZDR model suffix and a configurable URL', () => {
  const env = {
    LLM_PROVIDER: 'fastrouter', LLM_API_KEY: key,
    LLM_MODEL: 'deepseek/deepseek-v4.1-flash:zdr', LLM_BASE_URL: 'https://api.fastrouter.ai/api/v1/'
  };
  const request = buildRequest(getModelConfig(env), messages);
  assert.equal(request.url, 'https://api.fastrouter.ai/api/v1/chat/completions');
  assert.equal(request.body.model, 'deepseek/deepseek-v4.1-flash:zdr');
  assert.equal(request.body.provider, undefined);
});

test('generic endpoints require an explicit opt-out from automatic ZDR enforcement', () => {
  const env = { LLM_PROVIDER: 'compatible', LLM_BASE_URL: 'https://router.example/v1', LLM_API_KEY: key };
  assert.throws(() => getModelConfig(env), /ZDR/);
  assert.equal(getModelConfig({ ...env, LLM_ZDR: 'false' }).baseUrl, env.LLM_BASE_URL);
  assert.throws(() => getModelConfig({ ...env, LLM_ZDR: 'typo' }), /true or false/);
});

test('a failed strict request never retries without ZDR', async () => {
  let calls = 0;
  await assert.rejects(askModel({ LLM_API_KEY: key }, messages, async (_url, init) => {
    calls++;
    assert.equal(JSON.parse(init.body).provider.zdr, true);
    assert.equal(init.redirect, 'manual');
    return new Response('private upstream details', { status: 404 });
  }), /HTTP 404/);
  assert.equal(calls, 1);
});

test('strict routing rejects model modifiers that can enable additional services', () => {
  assert.throws(() => getModelConfig({
    LLM_API_KEY: key, LLM_MODEL: 'openai/gpt-oss-20b:online',
  }), /model ID/);
  const request = buildRequest(getModelConfig({
    LLM_API_KEY: key, LLM_PROVIDER: 'fastrouter', LLM_MODEL: 'deepseek/deepseek-v4.1-flash',
  }), messages);
  assert.equal(request.body.model, 'deepseek/deepseek-v4.1-flash:zdr');
});

test('redirect responses are rejected without forwarding the secret', async () => {
  let calls = 0;
  await assert.rejects(askModel({ LLM_API_KEY: key }, messages, async (_url, init) => {
    calls++;
    assert.equal(init.redirect, 'manual');
    return Response.redirect('https://other.example/api', 307);
  }), error => error.code === 'upstream_redirect' && error.status === 307);
  assert.equal(calls, 1);
});

const native = { LLM_PROVIDER: 'workers-ai', LLM_ZDR: 'false' };
const noHttp = () => assert.fail('Workers AI must use its native binding');

test('Workers AI sends chat messages to the default native model with no API key or gateway', async () => {
  const content = await askModel({
    ...native,
    AI: { run: async (...args) => {
      assert.deepEqual(args.slice(0, 2), [
        '@cf/meta/llama-4-scout-17b-16e-instruct',
        { messages, max_tokens: 800 },
      ]);
      assert.equal(args[2]?.gateway, undefined);
      return { response: '  The catalog lists two labs.  ' };
    } },
  }, messages, noHttp);
  assert.equal(content, 'The catalog lists two labs.');
});

test('Workers AI can route a configured native model through AI Gateway without cache or log collection', async () => {
  const content = await askModel({
    ...native,
    LLM_MODEL: ' @cf/meta/llama-3.3-70b-instruct-fp8-fast ',
    LLM_AI_GATEWAY_ID: ' lab-gateway ',
    AI: { run: async (...args) => {
      assert.deepEqual(args.slice(0, 2), [
        '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        { messages, max_tokens: 800 },
      ]);
      assert.deepEqual(args[2]?.gateway, { id: 'lab-gateway', skipCache: true, collectLog: false });
      return { response: 'See the lab catalog.' };
    } },
  }, messages, noHttp);
  assert.equal(content, 'See the lab catalog.');
});

test('Workers AI requires explicit opt-out from router ZDR before calling its binding', async () => {
  const AI = { run: async () => assert.fail('strict routing must stop before inference') };
  for (const LLM_ZDR of [undefined, 'true', 'typo']) {
    await assert.rejects(
      askModel({ ...native, AI, LLM_ZDR, LLM_AI_GATEWAY_ID: 'lab-gateway' }, messages, noHttp),
      error => error.code === 'invalid_config' && /LLM_ZDR/.test(error.message),
    );
  }
});

test('Workers AI refuses a third-party gateway model ID', async () => {
  await assert.rejects(
    askModel({
      ...native,
      LLM_MODEL: 'openai/gpt-oss-20b',
      LLM_AI_GATEWAY_ID: 'lab-gateway',
      AI: { run: async () => assert.fail('third-party model must not run') },
    }, messages, noHttp),
    error => error.code === 'invalid_config' && /LLM_MODEL/.test(error.message),
  );
});

test('Workers AI reports a missing binding', async () => {
  await assert.rejects(askModel(native, messages, noHttp), { code: 'missing_binding' });
});

test('Workers AI rejects a blank configured gateway ID before inference', async () => {
  await assert.rejects(askModel({
    ...native,
    LLM_AI_GATEWAY_ID: '  ',
    AI: { run: async () => assert.fail('invalid gateway must not fall back to direct inference') },
  }, messages, noHttp), error => error.code === 'invalid_config' && /LLM_AI_GATEWAY_ID/.test(error.message));
});

test('Workers AI rejects missing or blank answer text', async () => {
  for (const result of [null, {}, { response: 42 }, { response: '  ' }]) {
    await assert.rejects(
      askModel({ ...native, AI: { run: async () => result } }, messages, noHttp),
      { code: 'invalid_response' },
    );
  }
});

test('a gateway inference failure is sanitized and does not fall back to direct inference', async () => {
  let calls = 0;
  await assert.rejects(askModel({
    ...native,
    LLM_AI_GATEWAY_ID: 'lab-gateway',
    AI: { run: async () => {
      calls++;
      throw new Error('private upstream details');
    } },
  }, messages, noHttp), error => error.code === 'upstream_binding_failed' && !error.message.includes('private'));
  assert.equal(calls, 1);
});

test('Workers AI passes an abort signal to inference and reports a timeout', async t => {
  const signal = AbortSignal.abort();
  t.mock.method(AbortSignal, 'timeout', () => signal);
  await assert.rejects(askModel({
    ...native,
    AI: { run: async (_model, _inputs, options) => {
      assert.equal(options?.signal, signal);
      options.signal.throwIfAborted();
    } },
  }, messages, noHttp), { code: 'upstream_timeout' });
});

test('rejecting an HTTP response cancels its unused body and preserves its status', async () => {
  let cancelled = false;
  const body = new ReadableStream({ cancel: () => { cancelled = true; } });
  await assert.rejects(
    askModel({ LLM_API_KEY: key }, messages, async () => new Response(body, { status: 429 })),
    error => error.code === 'upstream_http_error' && error.status === 429,
  );
  assert.equal(cancelled, true);
});
