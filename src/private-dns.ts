import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose';

export type PrivateDnsEnv = {
  LABS_CUSTOM_DOMAIN?: string;
  LABS_MCP_PORTAL_URL?: string;
  LABS_MCP_ZONE_ID?: string;
  LABS_MCP_ACCESS_ISSUER?: string;
  LABS_MCP_ACCESS_AUD?: string;
  LABS_MCP_OWNER_EMAIL?: string;
  LABS_MCP_CLIENT_ID?: string;
  LABS_MCP_CLIENT_SECRET?: string;
};

type Config = {
  siteOrigin: string;
  portal: URL;
  zoneId: string;
  issuer: string;
  audience: string;
  owner: string;
  clientId: string;
  clientSecret: string;
};

export type DnsRecord = { name: string; type: string; proxied: boolean | null };
type PrivateDnsResult = { status: 200; records?: DnsRecord[] } | { status: 403 | 404 | 405 | 502 };

const TOOL = 'labs-dns_dns_records_list';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const PAGE_SIZE = 25;
const MAX_REPLY_BYTES = 256_000;

export function getPrivateDnsConfig(env: PrivateDnsEnv): Config | null {
  const {
    LABS_CUSTOM_DOMAIN: site,
    LABS_MCP_PORTAL_URL: portalUrl,
    LABS_MCP_ZONE_ID: zoneId,
    LABS_MCP_ACCESS_ISSUER: issuer,
    LABS_MCP_ACCESS_AUD: audience,
    LABS_MCP_OWNER_EMAIL: owner,
    LABS_MCP_CLIENT_ID: clientId,
    LABS_MCP_CLIENT_SECRET: clientSecret,
  } = env;
  if (!site || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(site) || !portalUrl ||
      !zoneId || !/^[a-f0-9]{32}$/i.test(zoneId) ||
      !issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) ||
      !audience || !/^[a-f0-9]{64}$/i.test(audience) ||
      !owner || !/^[^@\s]+@[^@\s]+$/.test(owner) ||
      !clientId || !clientSecret || !/^[!-~]+$/.test(clientId) || !/^[!-~]+$/.test(clientSecret)) return null;
  try {
    const siteOrigin = new URL('https://' + site).origin;
    const portal = new URL(portalUrl);
    if (portal.protocol !== 'https:' || portal.port || portal.origin === siteOrigin ||
        portal.pathname !== '/mcp' || portal.href !== portal.origin + '/mcp') return null;
    return { siteOrigin, portal, zoneId, issuer, audience, owner: owner.toLowerCase(), clientId, clientSecret };
  } catch {
    return null;
  }
}

const accessKeySets = new WeakMap<typeof fetch, Map<string, ReturnType<typeof createRemoteJWKSet>>>();

function accessKeys(issuer: string, fetcher: typeof fetch) {
  let issuers = accessKeySets.get(fetcher);
  if (!issuers) {
    issuers = new Map();
    accessKeySets.set(fetcher, issuers);
  }
  let keys = issuers.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer), {
      timeoutDuration: 3_000,
      [customFetch]: (url, options) => fetcher(url, { ...options, redirect: 'manual' }),
    });
    issuers.set(issuer, keys);
  }
  return keys;
}

export async function isPrivateDnsOwner(request: Request, config: Config | null, fetcher = fetch) {
  if (!config || new URL(request.url).origin !== config.siteOrigin) return false;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 16_384) return false;
  try {
    const { payload } = await jwtVerify(token, accessKeys(config.issuer, fetcher), {
      algorithms: ['RS256'],
      issuer: config.issuer,
      audience: config.audience,
      requiredClaims: ['exp', 'nbf', 'sub'],
    });
    return payload.type === 'app' && typeof payload.sub === 'string' && payload.sub.length > 0 &&
      typeof payload.email === 'string' && payload.email.toLowerCase() === config.owner;
  } catch {
    return false;
  }
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function rpcResult(message: Record<string, unknown>, id: number) {
  const result = object(message.result);
  if (message.jsonrpc !== '2.0' || message.id !== id || 'error' in message || !result) {
    throw new Error('Invalid MCP response');
  }
  return result;
}

async function readRpc(response: Response, id: number) {
  const type = response.headers.get('Content-Type')?.split(';')[0]?.trim();
  if (!response.ok || !response.body || (type !== 'application/json' && type !== 'text/event-stream')) {
    await response.body?.cancel();
    throw new Error('Invalid MCP transport response');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '';
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > MAX_REPLY_BYTES) throw new Error('MCP response exceeds size limit');
      buffer += decoder.decode(chunk.value, { stream: true });
      if (type === 'text/event-stream') {
        let separator = /\r?\n\r?\n/.exec(buffer);
        while (separator) {
          const data = buffer.slice(0, separator.index).split(/\r?\n/)
            .filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n');
          buffer = buffer.slice(separator.index + separator[0].length);
          if (data) {
            const message = object(JSON.parse(data));
            if (message?.id === id) return rpcResult(message, id);
          }
          separator = /\r?\n\r?\n/.exec(buffer);
        }
      }
    }
    if (type === 'application/json') return rpcResult(object(JSON.parse(buffer + decoder.decode())) ?? {}, id);
    throw new Error('Missing MCP response');
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function recordsFrom(result: Record<string, unknown>): DnsRecord[] {
  if (result.isError === true) throw new Error('DNS tool refused request');
  const part = Array.isArray(result.content) && result.content.length === 1 ? object(result.content[0]) : undefined;
  const envelope = object(result.structuredContent ??
    (part?.type === 'text' && typeof part.text === 'string' ? JSON.parse(part.text) : undefined));
  if (envelope?.success !== true || !Array.isArray(envelope.result) || envelope.result.length > PAGE_SIZE) {
    throw new Error('Invalid DNS response');
  }
  return envelope.result.map(value => {
    const entry = object(value);
    if (typeof entry?.name !== 'string' || !/^[a-z0-9_.*-]{1,253}$/i.test(entry.name) ||
        typeof entry.type !== 'string' || !/^[A-Z0-9]{1,16}$/.test(entry.type)) {
      throw new Error('Invalid DNS record');
    }
    return { name: entry.name, type: entry.type, proxied: typeof entry.proxied === 'boolean' ? entry.proxied : null };
  });
}

async function readPortal(config: Config, fetcher: typeof fetch) {
  const signal = AbortSignal.timeout(8_000);
  const headers = new Headers({
    'Accept': 'application/json, text/event-stream',
    'Content-Type': 'application/json',
    'CF-Access-Client-Id': config.clientId,
    'CF-Access-Client-Secret': config.clientSecret,
  });
  const post = (method: string, params?: object, id?: number) => fetcher(config.portal, {
    method: 'POST', headers, signal, redirect: 'manual',
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  try {
    const response = await post('initialize', {
      protocolVersion: PROTOCOLS[0], capabilities: {}, clientInfo: { name: 'labs-assistant', version: '1.0.0' },
    }, 1);
    const initialized = await readRpc(response, 1);
    const version = initialized.protocolVersion;
    if (typeof version !== 'string' || !PROTOCOLS.includes(version) || !object(object(initialized.capabilities)?.tools)) {
      throw new Error('Unsupported MCP server');
    }
    headers.set('MCP-Protocol-Version', version);
    const session = response.headers.get('Mcp-Session-Id');
    if (session !== null) {
      if (!/^[!-~]{1,512}$/.test(session)) throw new Error('Invalid MCP session');
      headers.set('Mcp-Session-Id', session);
    }
    const notified = await post('notifications/initialized');
    await notified.body?.cancel();
    if (notified.status !== 202) throw new Error('MCP initialization refused');
    return recordsFrom(await readRpc(await post('tools/call', {
      name: TOOL,
      arguments: { path: { zone_id: config.zoneId }, query: { page: 1, per_page: PAGE_SIZE } },
    }, 2), 2));
  } finally {
    if (headers.has('Mcp-Session-Id') && !signal.aborted) {
      try {
        // DELETE ends only the MCP transport session. The portal may return 405.
        const response = await fetcher(config.portal, { method: 'DELETE', headers, redirect: 'manual', signal: AbortSignal.timeout(1_000) });
        await response.body?.cancel();
      } catch {
        // The session is never reused, even when the portal cannot close it.
      }
    }
  }
}

export async function handlePrivateDns(request: Request, env: PrivateDnsEnv, fetcher = fetch): Promise<PrivateDnsResult> {
  const config = getPrivateDnsConfig(env);
  if (!config || new URL(request.url).origin !== config.siteOrigin) return { status: 404 };
  if (request.method !== 'GET' && request.method !== 'POST') return { status: 405 };
  if (request.method === 'POST' && request.headers.get('Origin') !== config.siteOrigin) return { status: 403 };
  if (!await isPrivateDnsOwner(request, config, fetcher)) return { status: 403 };
  if (request.method === 'GET') return { status: 200 };
  try {
    return { status: 200, records: await readPortal(config, fetcher) };
  } catch {
    return { status: 502 };
  }
}
