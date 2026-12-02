import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { answerQuestion, parseCatalog } from '../src/catalog.ts';

const bundle = new URL('../knowledge/', import.meta.url);
const files = ['index', 'gossip', 'private-access', 'add-worker', 'getting-started'];
const markdown = await Promise.all(files.map(name => readFile(new URL(name + '.md', bundle), 'utf8')));
const catalog = parseCatalog(markdown.slice(1).map((text, i) => ({ id: files[i + 1], text })));

test('the OKF index links to every published concept and the bundle has no broken internal links', async () => {
  assert.match(markdown[0], /okf_version: "0.3"/);
  const unpublishedFixture = 'unpublished.md';
  assert.deepEqual((await readdir(bundle)).sort(), [...files.map(name => name + '.md'), unpublishedFixture].sort());
  assert.ok(!markdown[0].includes('./' + unpublishedFixture));
  for (const concept of catalog) assert.ok(markdown[0].includes('./' + concept.id + '.md'));
  for (const doc of markdown) {
    for (const link of doc.matchAll(/\]\(\.\/([^\s)]+)\)/g)) {
      assert.ok(files.map(name => name + '.md').includes(link[1]), link[1]);
    }
  }
});

test('mock mode grounds the answer in the catalog and handles missing details', async () => {
  const grounded = await answerQuestion(catalog, [{ role: 'user', content: 'How do I add a Worker?' }], {});
  assert.match(grounded.content, /Worker/);
  assert.ok(grounded.sources.some(source => source.id === 'add-worker'));
  const missing = await answerQuestion(catalog, [{ role: 'user', content: 'What is the AWS invoice amount?' }], {});
  assert.match(missing.content, /sample catalog does not cover/i);
  assert.deepEqual(missing.sources, []);
});


test('live answers link only to selected catalog entries they cite', async () => {
  const messages = [{ role: 'user', content: 'How do I add a Worker?' }];
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const completion = content => async () => Response.json({ choices: [{ message: { content } }] });
  const valid = await answerQuestion(catalog, messages, env, completion('["add-worker:2"]'));
  assert.deepEqual(valid.sources.map(source => source.id), ['add-worker']);
  assert.match(valid.content, /Review the target account and domain/);
  const invalid = await answerQuestion(catalog, messages, env, completion('The account is live [add-worker].'));
  assert.doesNotMatch(invalid.content, /account is live/);
  assert.match(invalid.content, /could not verify/i);
  assert.deepEqual(invalid.sources, []);
  const invented = await answerQuestion(catalog, messages, env, completion('["private-access:8"]'));
  assert.equal(invented.outcome, 'insufficient_evidence');
  const unsupported = await answerQuestion(catalog, messages, env, completion('[]'));
  assert.equal(unsupported.outcome, 'insufficient_evidence');
  assert.deepEqual(unsupported.sources, []);
});

test('short continuations retain the cited lab across multiple persisted turns', async () => {
  const history = [];
  for (const question of ['How do I add a Worker?', 'Tell me more.', 'What next?', 'What about it?', 'Why is that?']) {
    history.push({ role: 'user', content: question });
    const answer = await answerQuestion(catalog, history, {});
    assert.deepEqual(answer.sources.map(({ id }) => id), ['add-worker']);
    assert.equal(answer.outcome, 'mock');
    history.push({ role: 'assistant', ...answer });
  }
});

test('incidental language does not inherit the preceding lab', async () => {
  const prior = [
    { role: 'user', content: 'How do I add a Worker?' },
    { role: 'assistant', content: 'Start locally.', sources: [{ id: 'add-worker' }] },
  ];
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  for (const content of ['What does it cost to renew my passport?', 'Show the invoice for my labs', 'And why are grocery bills higher?']) {
    const answer = await answerQuestion(catalog, [...prior, { role: 'user', content }], env,
      () => assert.fail('Off-topic requests should not call the live model'));
    assert.equal(answer.outcome, 'no_match');
    assert.deepEqual(answer.sources, []);
  }
});

test('the sign-in example selects the published private access lab', async () => {
  const answer = await answerQuestion(catalog, [{ role: 'user', content: 'Which labs require sign-in?' }], {});
  assert.deepEqual(answer.sources.map(({ id }) => id), ['private-access']);
});

test('natural questions retrieve the published pages that cover them', async () => {
  const examples = [
    ['How do I add a lab?', 'add-worker'],
    ['How do I verify TLS?', 'add-worker', /Verify the hostname, TLS/],
    ['How do I check hostname routing?', 'private-access', /verify the tunnel status, hostname routing/],
    ['What happens if messages are dropped?', 'gossip', /packet loss to simulate dropped messages/],
    ['Where do I start?', 'getting-started'],
    ['Show me the guide', 'getting-started'],
    ['Which labs are public?', 'gossip'],
    ['Is there a private lab?', 'private-access', /Access is restricted to approved users/],
    ['How do I verify access?', 'private-access', /check that HTTPS works/],
    ['What is connect.example.com?', 'private-access'],
  ];
  for (const [content, id, evidence] of examples) {
    const answer = await answerQuestion(catalog, [{ role: 'user', content }], {});
    assert.deepEqual(answer.sources.map(source => source.id), [id], content);
    if (evidence) assert.match(answer.content, evidence, content);
  }
});

test('a TLS definition question links to the runbook and states its limit', async () => {
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const answer = await answerQuestion(catalog, [{ role: 'user', content: 'What is TLS?' }], env,
    () => assert.fail('A model is unnecessary for a documented limitation'));
  assert.match(answer.content, /does not define TLS/);
  assert.deepEqual(answer.sources.map(source => source.url), ['/labs/add-worker']);
  assert.equal(answer.outcome, 'insufficient_evidence');
});

test('a numbered follow-up returns the exact cited runbook step and declines missing ordinals', async () => {
  const user = { role: 'user', content: 'How do I add a lab?' };
  const initial = await answerQuestion(catalog, [user], {});
  const previous = { role: 'assistant', ...initial };
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const ask = content => answerQuestion(catalog, [user, previous, { role: 'user', content }], env,
    () => assert.fail('Numbered steps should come directly from the published page'));
  const step = await ask('What about step 3?');
  assert.match(step.content, /3\. Review the target account and domain\. For a private lab, configure Cloudflare Access/);
  assert.doesNotMatch(step.content, /Run the local development server|Verify the hostname, TLS/);
  assert.deepEqual(step.sources.map(source => source.url), ['/labs/add-worker']);
  assert.deepEqual(await ask('How do I do step 3?'), step);
  for (const question of ['What about step 99?', 'What about step 0?', 'What about step -1?']) {
    const missing = await ask(question);
    assert.equal(missing.outcome, 'insufficient_evidence');
    assert.match(missing.content, /does not have a step/);
    assert.doesNotMatch(missing.content, /Review the target account and domain/);
    assert.deepEqual(missing.sources.map(source => source.url), ['/labs/add-worker']);
  }
});

test('body terms and ordinary referential questions do not reopen unrelated queries', async () => {
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const prior = [
    { role: 'user', content: 'How do I add a lab?' },
    { role: 'assistant', content: 'Build locally.', sources: [{ id: 'add-worker' }] },
  ];
  for (const content of [
    'How do I verify my bank account?',
    'How do I access my medical records?',
    'Where do I start my passport application?',
    'What is nonexistent.example.com?',
  ]) {
    const answer = await answerQuestion(catalog, [...prior, { role: 'user', content }], env,
      () => assert.fail('Unrelated questions must not leave the Worker'));
    assert.equal(answer.outcome, 'no_match', content);
  }
  const followup = await answerQuestion(catalog, [...prior, { role: 'user', content: 'How do I verify it?' }], {});
  assert.deepEqual(followup.sources.map(source => source.id), ['add-worker']);
});

test('live catalog listing keeps one valid excerpt per published lab', async () => {
  const thirdLab = parseCatalog([{
    id: 'third-lab', text: '---\ntype: Lab\ntitle: Third Lab\n---\n\nThird lab first excerpt.\n\nAnother example.',
  }]);
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const answer = await answerQuestion([...catalog, ...thirdLab], [{ role: 'user', content: 'Can you list all the available labs?' }],
    env, async () => Response.json({ choices: [{ message: { content:
      '["gossip:1","gossip:1","not-published:1","private-access:1","third-lab:1","third-lab:2"]',
    } }] }));
  assert.deepEqual(answer.sources.map(source => source.id), ['gossip', 'private-access', 'third-lab']);
  assert.match(answer.content, /Third lab first excerpt/);
  assert.doesNotMatch(answer.content, /Another example|not-published/);
});

test('the catalog index includes the guide and runbook alongside labs', async () => {
  const answer = await answerQuestion(catalog, [{ role: 'user', content: 'Show me the catalog index' }], {});
  assert.deepEqual(answer.sources.map(source => source.id).sort(), files.slice(1).sort());
  assert.equal(answer.sources.find(source => source.id === 'getting-started')?.url, '/guide');
});

test('ordinary live answers accept valid passage IDs while bounding output to two passages', async () => {
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const answer = await answerQuestion(catalog, [{ role: 'user', content: 'How do I add a Worker?' }], env,
    async () => Response.json({ choices: [{ message: { content:
      '["add-worker:1","fabricated","add-worker:1","add-worker:2","add-worker:3"]',
    } }] }));
  assert.deepEqual(answer.sources.map(source => source.id), ['add-worker']);
  assert.match(answer.content, /Build the Worker locally/);
  assert.match(answer.content, /Review the target account and domain/);
  assert.doesNotMatch(answer.content, /For an OCI-hosted example|fabricated/);
});

test('mock and live follow-ups prefer relevant passages the assistant has not shown', async () => {
  const messages = [{ role: 'user', content: 'Explain the Gossip simulator.' }];
  const first = await answerQuestion(catalog, messages, {});
  messages.push({ role: 'assistant', ...first }, { role: 'user', content: 'What next?' });
  const next = await answerQuestion(catalog, messages, {});
  assert.match(next.content, /Run a baseline with no packet loss/);
  assert.doesNotMatch(next.content, /represents a public, static lab/);
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const liveNext = await answerQuestion(catalog, messages, env, async (_url, { body }) => {
    assert.match(JSON.parse(body).messages[0].content, /Prefer passages.*not already shown/);
    return Response.json({ choices: [{ message: { content: '["gossip:1","gossip:2"]' } }] });
  });
  assert.equal(liveNext.content, next.content);
  messages.push({ role: 'assistant', ...next }, { role: 'user', content: 'Tell me more.' });
  assert.match((await answerQuestion(catalog, messages, {})).content, /Higher fanout can improve coverage/);
});

test('a new topic takes priority and a no-match clears prior follow-up context', async () => {
  const turns = [
    { role: 'user', content: 'How do I add a Worker?' },
    { role: 'assistant', content: 'Start locally.', sources: [{ id: 'add-worker' }] },
    { role: 'user', content: 'And how does fanout work?' },
  ];
  const current = await answerQuestion(catalog, turns, {});
  assert.deepEqual(current.sources.map(({ id }) => id), ['gossip']);
  turns.push({ role: 'assistant', ...current }, { role: 'user', content: 'What are my personal bills?' });
  const unmatched = await answerQuestion(catalog, turns, {});
  turns.push({ role: 'assistant', ...unmatched }, { role: 'user', content: 'Tell me more.' });
  assert.equal((await answerQuestion(catalog, turns, {})).outcome, 'no_match');
});

test('transient HTTP failures show cited sample excerpts without retrying or redirecting the model', async t => {
  const env = { LLM_PROVIDER: 'fastrouter', LLM_API_KEY: 'test-key' };
  const messages = [{ role: 'user', content: 'How do I add a Worker?' }];
  for (const status of [429, 503]) {
    let calls = 0;
    const reply = await answerQuestion(catalog, messages, env, async (_url, options) => {
      calls++;
      assert.match(JSON.parse(options.body).model, /:zdr$/);
      return new Response('private upstream error detail', { status });
    });
    assert.equal(calls, 1);
    assert.equal(reply.outcome, 'upstream_fallback');
    assert.equal(reply.upstreamStatus, status);
    assert.deepEqual(reply.sources.map(({ id }) => id), ['add-worker']);
    assert.match(reply.content, /temporarily unavailable[\s\S]*Run the local development server/);
    assert.doesNotMatch(reply.content, /private upstream error detail/);
  }
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort('private timeout detail'));
  const timeout = await answerQuestion(catalog, messages, {
    LLM_PROVIDER: 'workers-ai', LLM_ZDR: 'false',
    AI: { run: async (_model, _inputs, { signal }) => signal.throwIfAborted() },
  });
  assert.equal(timeout.outcome, 'upstream_fallback');
  assert.equal(timeout.upstreamCode, 'upstream_timeout');
  assert.doesNotMatch(timeout.content, /private timeout detail/);
});

test('a rate-limited greeting offers published topics and permanent provider errors still fail', async () => {
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const messages = [{ role: 'user', content: 'Hello!' }];
  const fallback = await answerQuestion(catalog, messages, env, async () => new Response(null, { status: 429 }));
  assert.equal(fallback.outcome, 'upstream_fallback');
  assert.equal(fallback.upstreamStatus, 429);
  assert.match(fallback.content, /Hi!.*Gossip simulator/);
  assert.deepEqual(fallback.sources, []);
  await assert.rejects(answerQuestion(catalog, messages, env, async () => new Response(null, { status: 401 })),
    { code: 'upstream_http_error', status: 401 });
  await assert.rejects(answerQuestion(catalog, messages, { LLM_PROVIDER: 'workers-ai' }),
    { code: 'invalid_config' });
});

test('a live greeting reaches the model with published catalog topics and returns a welcome without sources', async () => {
  const env = { LLM_PROVIDER: 'fastrouter', LLM_API_KEY: 'test-key' };
  const greeting = { role: 'user', content: 'hi' };
  const messages = [
    { role: 'user', content: 'Earlier question' },
    { role: 'assistant', content: 'Earlier answer' },
    greeting,
  ];
  const response = '["gossip","add-worker"]';
  let request;
  const answer = await answerQuestion(catalog, messages, env, async (_url, init) => {
    request = JSON.parse(init.body);
    return Response.json({ choices: [{ message: { content: response } }] });
  });
  assert.match(answer.content, /Gossip simulator.*Add a Worker lab/);
  assert.deepEqual(answer.sources, []);
  assert.equal(answer.outcome, 'greeting');
  assert.match(request.model, /:zdr$/);
  assert.deepEqual(request.messages.slice(1), [greeting]);
  assert.doesNotMatch(request.messages[0].content, /Earlier question|Earlier answer/);
  assert.match(request.messages[0].content, /Gossip simulator/);
  assert.match(request.messages[0].content, /Add a Worker lab/);
});

test('a live greeting with a generated citation or link falls back to a plain welcome', async () => {
  const env = { LLM_PROVIDER: 'fastrouter', LLM_API_KEY: 'test-key' };
  for (const content of ['Hi! The private instance is online.', 'Hi! <https://example.test/>', '["fabricated-source"]']) {
    const answer = await answerQuestion(catalog, [{ role: 'user', content: ' HELLO! ' }], env, async () =>
      Response.json({ choices: [{ message: { content } }] }));
    assert.match(answer.content, /^Hi!/);
    assert.doesNotMatch(answer.content, /fabricated-source|https:\/\/|online/);
    assert.deepEqual(answer.sources, []);
  }
});

test('an unrelated question does not use the live model even when it starts with hi', async () => {
  const env = { LLM_PROVIDER: 'fastrouter', LLM_API_KEY: 'test-key' };
  const answer = await answerQuestion(catalog, [{ role: 'user', content: 'Hi, what is the AWS invoice amount?' }], env,
    () => assert.fail('the live model must not answer unrelated questions'));
  assert.match(answer.content, /sample catalog does not cover/i);
  assert.deepEqual(answer.sources, []);
});

test('HTTP transport failures fall back to the published catalog without retrying', async () => {
  const messages = [{ role: 'user', content: 'How do I add a Worker?' }];
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'synthetic-test-key' };
  let calls = 0;
  const answer = await answerQuestion(catalog, messages, env, async () => {
    calls++;
    throw new TypeError('Synthetic socket message');
  });
  assert.equal(calls, 1);
  assert.equal(answer.outcome, 'upstream_fallback');
  assert.equal(answer.upstreamCode, 'upstream_fetch_failed');
  assert.equal(answer.upstreamStatus, undefined);
  assert.deepEqual(answer.sources.map(({ id }) => id), ['add-worker']);
  assert.doesNotMatch(answer.content, /socket message/);
});

test('known transient native inference errors fall back without calling another route', async () => {
  const messages = [{ role: 'user', content: 'How do I add a Worker?' }];
  const transient = [
    [new Error('InferenceUpstreamError: 3040: synthetic capacity details'), 429],
    [new Error('3007: synthetic timeout details'), 408],
    [new Error('AiGatewayError: 7005: synthetic gateway details'), 503],
    [Object.assign(new Error('synthetic binding details'), { status: 502 }), 502],
  ];
  for (const [error, status] of transient) {
    let calls = 0;
    const env = {
      LLM_PROVIDER: 'workers-ai', LLM_ZDR: 'false', LLM_AI_GATEWAY_ID: 'lab-gateway',
      AI: { run: async () => { calls++; throw error; } },
    };
    const answer = await answerQuestion(catalog, messages, env, () => assert.fail('Unexpected HTTP fallback'));
    assert.equal(calls, 1);
    assert.equal(answer.outcome, 'upstream_fallback');
    assert.equal(answer.upstreamStatus, status);
    assert.deepEqual(answer.sources.map(({ id }) => id), ['add-worker']);
    assert.doesNotMatch(answer.content, /synthetic .* details/);
  }
});

test('permanent and unknown native inference errors retain sanitized failures', async () => {
  const messages = [{ role: 'user', content: 'How do I add a Worker?' }];
  for (const error of [
    new Error('AiGatewayError: 7003: synthetic invalid model details'),
    new Error('Unrecognized binding error, trace 503'),
    Object.assign(new Error('synthetic credentials details'), { status: 401 }),
  ]) {
    const env = {
      LLM_PROVIDER: 'workers-ai', LLM_ZDR: 'false',
      AI: { run: async () => { throw error; } },
    };
    await assert.rejects(answerQuestion(catalog, messages, env), failure =>
      failure.code === 'upstream_binding_failed' && failure.message === 'Workers AI inference failed.');
  }
});

test('an empty response with explicit output truncation uses cited sample excerpts', async () => {
  const messages = [{ role: 'user', content: 'How do I add a Worker?' }];
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'synthetic-test-key' };
  const reply = finish_reason => async () => Response.json({
    choices: [{ finish_reason, message: { content: '', reasoning: 'Synthetic private reasoning' } }],
  });
  const answer = await answerQuestion(catalog, messages, env, reply('length'));
  assert.equal(answer.outcome, 'upstream_fallback');
  assert.equal(answer.upstreamCode, 'upstream_output_limit');
  assert.deepEqual(answer.sources.map(({ id }) => id), ['add-worker']);
  assert.doesNotMatch(answer.content, /private reasoning/);
  await assert.rejects(answerQuestion(catalog, messages, env, reply('stop')), { code: 'invalid_response' });
});
