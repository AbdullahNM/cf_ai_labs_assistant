import assert from 'node:assert/strict';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { getPrivateDnsConfig, handlePrivateDns, isPrivateDnsOwner } from '../src/private-dns.ts';

const base = 'https://assistant.example.test';
const route = base + '/private/dns';
const portal = 'https://portal.example.test/mcp';
const issuer = 'https://sample-team.cloudflareaccess.com';
const owner = 'owner@example.test';
const audience = 'a'.repeat(64);
const zoneId = 'a'.repeat(32);
const env = {
  LABS_CUSTOM_DOMAIN: new URL(base).hostname,
  LABS_MCP_PORTAL_URL: portal,
  LABS_MCP_ZONE_ID: zoneId,
  LABS_MCP_ACCESS_ISSUER: issuer,
  LABS_MCP_ACCESS_AUD: audience,
  LABS_MCP_OWNER_EMAIL: owner,
  LABS_MCP_CLIENT_ID: 'synthetic-client-id',
  LABS_MCP_CLIENT_SECRET: 'synthetic-client-secret',
};
const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
const jwk = { ...await exportJWK(publicKey), kid: 'sample-key', alg: 'RS256', use: 'sig' };

const sign = (claims = {}, key = privateKey) => new SignJWT({
  type: 'app', email: owner, iss: issuer, aud: [audience], sub: 'sample-owner-id',
  nbf: Math.floor(Date.now() / 1000) - 120, exp: Math.floor(Date.now() / 1000) + 120, ...claims,
}).setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).sign(key);
const ownerAssertion = await sign();

function request({ method = 'POST', url = route, origin = base, token = ownerAssertion } = {}) {
  return new Request(url, { method, headers: {
    ...(origin ? { Origin: origin } : {}),
    ...(token ? { 'Cf-Access-Jwt-Assertion': token } : {}),
  } });
}

const envelope = { success: true, result: [
  { name: 'first.example.test', type: 'A', proxied: true, content: '192.0.2.8', comment: 'internal comment' },
  { name: '_sample.example.test', type: 'TXT', proxied: false, content: 'private example text' },
] };
const expected = [
  { name: 'first.example.test', type: 'A', proxied: true },
  { name: '_sample.example.test', type: 'TXT', proxied: false },
];

function mockPortal(toolResult, mode = 'json') {
  const calls = [];
  function reply(id, result, headers) {
    const message = { jsonrpc: '2.0', id, result };
    if (mode === 'sse') {
      return new Response(': keepalive\r\n\r\nevent: message\r\ndata: ' + JSON.stringify(message) + '\r\n\r\n', {
        headers: { ...headers, 'Content-Type': 'text/event-stream' },
      });
    }
    return Response.json(message, { headers });
  }
  return { calls, async fetch(input, options) {
    const url = String(input);
    if (url === issuer + '/cdn-cgi/access/certs') {
      assert.equal(options.redirect, 'manual');
      return Response.json({ keys: [jwk] });
    }
    assert.equal(url, portal);
    assert.equal(options.redirect, 'manual');
    const headers = new Headers(options.headers);
    assert.equal(headers.get('CF-Access-Client-Id'), env.LABS_MCP_CLIENT_ID);
    assert.equal(headers.get('CF-Access-Client-Secret'), env.LABS_MCP_CLIENT_SECRET);
    assert.equal(headers.get('Cf-Access-Jwt-Assertion'), null);
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push(body ?? { method: options.method });
    if (body?.method === 'initialize') {
      assert.equal(body.params.protocolVersion, '2025-11-25');
      return reply(body.id, { protocolVersion: '2025-11-25', capabilities: { tools: {} } }, { 'Mcp-Session-Id': 'sample-session' });
    }
    assert.equal(headers.get('Mcp-Session-Id'), 'sample-session');
    assert.equal(headers.get('MCP-Protocol-Version'), '2025-11-25');
    if (body?.method === 'notifications/initialized' || options.method === 'DELETE') {
      return new Response(null, { status: 202 });
    }
    return toolResult instanceof Response ? toolResult : reply(body.id, toolResult);
  } };
}

test('disabled, invalid, wrong host and cross-origin configurations fail closed', async () => {
  const noNetwork = () => assert.fail('Network access was attempted');
  assert.equal(getPrivateDnsConfig({ ...env, LABS_MCP_CLIENT_SECRET: undefined }), null);
  assert.equal(getPrivateDnsConfig({ ...env, LABS_MCP_PORTAL_URL: portal + '?optimize_context=search_and_execute' }), null);
  assert.equal(getPrivateDnsConfig({ ...env, LABS_MCP_PORTAL_URL: 'http://portal.example.test/mcp' }), null);
  assert.equal((await handlePrivateDns(request(), {}, noNetwork)).status, 404);
  assert.equal((await handlePrivateDns(request({ url: 'https://preview.example.test/private/dns' }), env, noNetwork)).status, 404);
  assert.equal((await handlePrivateDns(request({ origin: 'https://elsewhere.example.test' }), env, noNetwork)).status, 403);
  assert.equal((await handlePrivateDns(request({ method: 'PUT' }), env, noNetwork)).status, 405);
});

test('only the expected signed Access assertion authorizes the owner', async () => {
  const portalMock = mockPortal(null);
  const config = getPrivateDnsConfig(env);
  assert.equal(await isPrivateDnsOwner(request(), config, portalMock.fetch), true);
  const otherKey = await generateKeyPair('RS256');
  for (const token of [
    null, 'forged', await sign({ iss: 'https://wrong.cloudflareaccess.com' }),
    await sign({ aud: ['other-app'] }), await sign({ exp: 1 }),
    await sign({ nbf: Math.floor(Date.now() / 1000) + 120 }),
    await sign({ email: 'other@example.test' }), await sign({ email: undefined, sub: '' }),
    await sign({ type: 'org' }),
    await sign({}, otherKey.privateKey),
  ]) {
    assert.equal((await handlePrivateDns(request({ token }), env, portalMock.fetch)).status, 403);
  }
  assert.deepEqual(portalMock.calls, []);
});

test('GET requires owner and renders a prompt without contacting the portal', async () => {
  const portalMock = mockPortal(null);
  assert.deepEqual(await handlePrivateDns(request({ method: 'GET' }), env, portalMock.fetch), { status: 200 });
  assert.deepEqual(portalMock.calls, []);
});

for (const [mode, toolResult] of [
  ['json', { content: [{ type: 'text', text: JSON.stringify(envelope) }] }],
  ['sse', { structuredContent: envelope, content: [] }],
]) {
  test('pins DNS reads and narrows the result from ' + mode, async () => {
    const portalMock = mockPortal(toolResult, mode);
    const result = await handlePrivateDns(request({
      url: route + '?zone=ignored&tool=execute',
    }), env, portalMock.fetch);
    assert.deepEqual(result, { status: 200, records: expected });
    assert.deepEqual(portalMock.calls.map(call => call.method), [
      'initialize', 'notifications/initialized', 'tools/call', 'DELETE',
    ]);
    assert.deepEqual(portalMock.calls[2].params, {
      name: 'labs-dns_dns_records_list', arguments: { path: { zone_id: zoneId }, query: { page: 1, per_page: 25 } },
    });
  });
}

test('gives a generic failure for refused, malformed or oversized responses', async () => {
  for (const toolResult of [
    { isError: true, content: [{ type: 'text', text: 'private error data' }] },
    { structuredContent: { ...envelope, success: false } },
    { content: [{ type: 'text', text: '{"success": true, "result": false}' }] },
    { structuredContent: { success: true, result: Array(26).fill(envelope.result[0]) } },
    { content: [{ type: 'text', text: 'x'.repeat(256_001) }] },
    new Response('private error data', { status: 403 }),
    Response.redirect('https://unexpected.example.test/mcp'),
  ]) {
    const portalMock = mockPortal(toolResult);
    assert.deepEqual(await handlePrivateDns(request(), env, portalMock.fetch), { status: 502 });
  }
});
