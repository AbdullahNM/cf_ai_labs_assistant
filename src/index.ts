import page from './page.html?raw';
import { DurableObject } from 'cloudflare:workers';
import { answerQuestion, parseCatalog, type Source } from './catalog.ts';
import { ModelError, type Message, type ModelEnv } from './model.ts';

type Turn = { role: 'user' | 'assistant'; content: string; sources?: Source[] };
type Env = ModelEnv & {
  SESSIONS: DurableObjectNamespace<Session>;
};

const documents = Object.entries(import.meta.glob<string>('../knowledge/*.md', { eager: true, query: '?raw', import: 'default' }))
  .map(([path, text]) => ({ id: path.split('/').at(-1)!.slice(0, -3), text }));
const catalog = parseCatalog(documents.filter(doc => doc.id !== 'index'));

const SESSION_AGE = 86_400_000;
const COOKIE = 'labs_session';
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function json(value: unknown, status = 200, extra: HeadersInit = {}) {
  const responseHeaders = new Headers({ ...headers, 'Content-Type': 'application/json' });
  new Headers(extra).forEach((value, name) => responseHeaders.set(name, value));
  return new Response(JSON.stringify(value), { status, headers: responseHeaders });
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
      model: this.env.LLM_MODEL ?? 'openai/gpt-oss-20b',
      zdr: this.env.LLM_ZDR !== 'false',
    };
    try {
      const turns = await this.history();
      const next: Turn = { role: 'user', content };
      const messages: Message[] = [...turns, next].map(({ role, content }) => ({ role, content }));
      const answer = await answerQuestion(catalog, messages, this.env);
      const assistant: Turn = { role: 'assistant', ...answer };
      await this.ctx.storage.setAlarm(Date.now() + SESSION_AGE);
      await this.ctx.storage.put('turns', [...turns, next, assistant].slice(-12));
      console.log(JSON.stringify({ level: 'info', event: 'chat_completed', ...route, duration_ms: Date.now() - started }));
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
      return { status: 502, body: { error: 'The model could not answer. Check the provider, key, model and ZDR availability.' } };
    } finally {
      this.writing = false;
    }
  }
}

async function readQuestion(request: Request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) return '';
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
    if (request.method === 'GET' && url.pathname === '/') {
      return new Response(page, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (request.method === 'GET' && url.pathname.startsWith('/knowledge/')) {
      const document = documents.find(doc => url.pathname === '/knowledge/' + doc.id + '.md');
      if (document) return new Response(document.text, { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    if (url.pathname !== '/api/chat') return json({ error: 'Not found.' }, 404);
    const cookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)labs_session=([0-9a-f-]{36})(?=;|$)/i)?.[1];
    if (request.method === 'GET') {
      return json({ turns: cookie ? await env.SESSIONS.getByName(cookie).history() : [] });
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
    if (result.status !== 200) return json(result.body, result.status);
    return json(result.body, 200, { 'Set-Cookie': COOKIE + '=' + id + '; Max-Age=86400' + cookieOptions });
  },
} satisfies ExportedHandler<Env>;
