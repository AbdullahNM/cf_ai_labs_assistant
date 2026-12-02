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
