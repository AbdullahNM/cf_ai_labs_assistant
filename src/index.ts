import addWorker from '../knowledge/add-worker.md?raw';
import gettingStarted from '../knowledge/getting-started.md?raw';
import gossip from '../knowledge/gossip.md?raw';
import privateAccess from '../knowledge/private-access.md?raw';
import css from './site.css?raw';
import flowCss from './flow.css?raw';
import flowScript from './flow.js?raw';
import chatScript from './chat.js?raw';
import tourScript from './tour.js?raw';
import siteScript from './site.js?raw';
import { getPrivateDnsConfig, handlePrivateDns, isPrivateDnsOwner, type PrivateDnsEnv } from './private-dns.ts';
import { accessPathHref } from './flow.ts';
import { accessPathPage, assistantPage, catalogPage, documentPage, privateDnsPage, tourPage } from './site.ts';
import { conceptPath, renderMarkdown } from './markup.ts';
import { DurableObject } from 'cloudflare:workers';
import { answerQuestion, parseCatalog, readCatalog, type Source } from './catalog.ts';
import { getModelName, ModelError, type ModelEnv } from './model.ts';

type Turn = { role: 'user' | 'assistant'; content: string; sources?: Source[] };
type Env = ModelEnv & PrivateDnsEnv & {
  SESSIONS: DurableObjectNamespace<Session>;
};

// Publication is opt-in. Pages, retrieval and model context all use this list.
const catalog = parseCatalog([
  { id: 'add-worker', text: addWorker },
  { id: 'getting-started', text: gettingStarted },
  { id: 'gossip', text: gossip },
  { id: 'private-access', text: privateAccess },
]);

const SESSION_AGE = 86_400_000;
const COOKIE = 'labs_session';
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function json(value: unknown, status = 200, extra: HeadersInit = {}) {
  const responseHeaders = new Headers({ ...headers, 'Content-Type': 'application/json' });
  new Headers(extra).forEach((value, name) => responseHeaders.set(name, value));
  return new Response(JSON.stringify(value), { status, headers: responseHeaders });
}

function presentTurn(turn: Turn) {
  if (turn.role === 'user') return turn;
  return {
    ...turn,
    html: renderMarkdown(turn.content, true),
    sources: turn.sources?.flatMap(({ id }) => {
      const entry = readCatalog(catalog, id);
      return entry ? [{ id, title: entry.title, url: conceptPath(id) }] : [];
    }),
  };
}

function html(content: string, status = 200) {
  return new Response(content, { status, headers: {
    ...headers,
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'Referrer-Policy': 'same-origin',
  } });
}

export class Session extends DurableObject<Env> {
  private writing = false;

  async history() {
    return await this.ctx.storage.get<Turn[]>('turns') ?? [];
  }

  async clear() {
    if (this.writing) return false;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    return true;
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }

  async chat(content: string) {
    if (this.writing) return { status: 409, body: { error: 'An answer is already in progress.' } };
    this.writing = true;
    const started = Date.now();
    const route = {
      provider: this.env.LLM_PROVIDER ?? 'mock',
      model: getModelName(this.env),
      zdr: this.env.LLM_ZDR !== 'false',
    };
    try {
      const turns = await this.history();
      const next: Turn = { role: 'user', content };
      const answer = await answerQuestion(catalog, [...turns, next], this.env);
      const assistant: Turn = { role: 'assistant', content: answer.content, sources: answer.sources };
      await this.ctx.storage.setAlarm(Date.now() + SESSION_AGE);
      await this.ctx.storage.put('turns', [...turns, next, assistant].slice(-12));
      console.log(JSON.stringify({
        level: 'info',
        event: answer.outcome === 'no_match' ? 'chat_no_match' : 'chat_completed',
        ...route,
        outcome: answer.outcome,
        duration_ms: Date.now() - started,
        code: answer.upstreamCode,
        upstream_status: answer.upstreamStatus,
      }));
      return { status: 200, body: { assistant } };
    } catch (error) {
      console.log(JSON.stringify({
        level: 'error',
        event: 'chat_failed',
        ...route,
        duration_ms: Date.now() - started,
        code: error instanceof ModelError ? error.code : 'unexpected_error',
        upstream_status: error instanceof ModelError ? error.status : undefined,
      }));
      const message = route.provider === 'workers-ai'
        ? 'Workers AI could not answer. Check the binding, model, gateway and privacy settings.'
        : 'The model could not answer. Check the provider, key, model and ZDR availability.';
      return { status: 502, body: { error: message } };
    } finally {
      this.writing = false;
    }
  }
}

async function readQuestion(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json' || !request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 8_192) {
      await reader.cancel();
      return '';
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  try {
    const value = JSON.parse(text + decoder.decode())?.message;
    return typeof value === 'string' && value.length <= 1_500 ? value.trim() : '';
  } catch {
    return '';
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/private/dns') {
      const result = await handlePrivateDns(request, env);
      if (result.status === 200) return html(privateDnsPage(result.records));
      if (result.status === 502) return html(privateDnsPage(undefined, true), 502);
      if (result.status === 403) return json({ error: 'Owner access required.' }, 403);
      if (result.status === 405) return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET, POST' });
      return json({ error: 'Not found.' }, 404);
    }
    if (request.method === 'GET') {
      if (['/', '/labs', '/assistant', '/tour'].includes(url.pathname)) {
        const showPrivateDns = await isPrivateDnsOwner(request, getPrivateDnsConfig(env));
        if (url.pathname === '/assistant') return html(assistantPage(showPrivateDns));
        if (url.pathname === '/tour') return html(tourPage(showPrivateDns));
        return html(catalogPage(catalog, showPrivateDns));
      }
      if (url.pathname === accessPathHref) {
        const concept = readCatalog(catalog, 'private-access');
        if (concept) {
          const showPrivateDns = await isPrivateDnsOwner(request, getPrivateDnsConfig(env));
          return html(accessPathPage(concept, url.searchParams.get('node'), showPrivateDns));
        }
      }
      if (url.pathname === '/site.css') return new Response(css + '\n' + flowCss, { headers: { ...headers, 'Content-Type': 'text/css; charset=utf-8' } });
      if (url.pathname === '/flow.js') return new Response(flowScript, { headers: { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' } });
      if (url.pathname === '/chat.js') return new Response(chatScript, { headers: { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' } });
      if (url.pathname === '/tour.js') return new Response(tourScript, { headers: { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' } });
      if (url.pathname === '/site.js') return new Response(siteScript, { headers: { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' } });
      const docId = url.pathname === '/guide' ? 'getting-started' : /^\/labs\/([a-z0-9-]+)$/.exec(url.pathname)?.[1];
      if (docId) {
        const concept = readCatalog(catalog, docId);
        if (concept) return html(documentPage(concept, await isPrivateDnsOwner(request, getPrivateDnsConfig(env))));
      }
    }
    if (url.pathname !== '/api/chat') return json({ error: 'Not found.' }, 404);
    const cookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)labs_session=([0-9a-f-]{36})(?=;|$)/i)?.[1];
    if (request.method === 'GET') {
      const turns = cookie ? await env.SESSIONS.getByName(cookie).history() : [];
      return json({ turns: turns.map(presentTurn) });
    }
    if (!['POST', 'DELETE'].includes(request.method)) return json({ error: 'Method not allowed.' }, 405);
    if (request.headers.get('Origin') !== url.origin) return json({ error: 'Origin not allowed.' }, 403);
    const cookieOptions = '; Path=/; HttpOnly; SameSite=Strict' + (url.protocol === 'https:' ? '; Secure' : '');
    if (request.method === 'DELETE') {
      if (cookie && !await env.SESSIONS.getByName(cookie).clear()) return json({ error: 'An answer is already in progress.' }, 409);
      return json({ turns: [] }, 200, { 'Set-Cookie': COOKIE + '=; Max-Age=0' + cookieOptions });
    }
    const content = await readQuestion(request);
    if (!content) return json({ error: 'Enter a question up to 1,500 characters.' }, 400);
    const id = cookie ?? crypto.randomUUID();
    const result = await env.SESSIONS.getByName(id).chat(content);
    if (!result.body.assistant) return json(result.body, result.status);
    return json({ assistant: presentTurn(result.body.assistant) }, 200, { 'Set-Cookie': COOKIE + '=' + id + '; Max-Age=86400' + cookieOptions });
  },
} satisfies ExportedHandler<Env>;
