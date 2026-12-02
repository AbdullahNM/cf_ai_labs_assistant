import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const script = await readFile(new URL('../src/chat.js', import.meta.url), 'utf8');
const settled = () => new Promise(resolve => setImmediate(resolve));
const turn = content => ({ role: 'assistant', content });

function openChat(fetch, timeout = AbortSignal.timeout) {
  class Element {
    children = [];
    dataset = {};
    listeners = {};
    textContent = '';
    value = '';

    append(...children) { this.children.push(...children); }
    replaceChildren() { this.children = []; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    querySelectorAll() { return []; }
    focus() {}
  }
  class Dialog extends Element {
    showModal() { this.open = true; }
    querySelector(selector) { return selector === '[data-clear]' ? clear : null; }
  }

  const clear = new Element();
  const dialog = new Dialog();
  const form = new Element();
  const question = new Element();
  const feedback = new Element();
  const turns = new Element();
  const elements = {
    '#chat-dialog': dialog, '#chat-form': form, '#question': question,
    '#status': feedback, '#turns': turns,
  };
  const document = {
    querySelector: selector => elements[selector] ?? null,
    createElement: () => new Element(),
    addEventListener() {},
    body: { hasAttribute: name => name === 'data-open-assistant' },
  };
  runInNewContext(script, {
    document, fetch, location: { search: '' }, URLSearchParams, AbortSignal: { timeout },
    HTMLElement: Element, HTMLDialogElement: Dialog, HTMLFormElement: Element, HTMLTextAreaElement: Element,
  });
  return {
    clear: () => clear.listeners.click(),
    submit: message => {
      question.value = message;
      form.listeners.submit({ preventDefault() {} });
    },
    feedback,
    rendered: () => turns.children.map(article => article.children[1].textContent),
  };
}

test('HTML and malformed API replies show safe feedback and leave chat usable', async () => {
  const replies = [
    Response.redirect('https://login.example.test', 302),
    new Response('<html>Private proxy text</html>', { status: 403, headers: { 'Content-Type': 'text/html' } }),
    new Response('<html>Private proxy text</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }),
    new Response('Private parser text', { headers: { 'Content-Type': 'application/json' } }),
    Response.json({ assistant: {} }),
    new Response(JSON.stringify({ assistant: turn('The mock answer') }), {
      headers: { 'Content-Type': 'Application/JSON ; Charset=UTF-8' },
    }),
  ];
  const chat = openChat(async (_url, options) => {
    assert.equal(options.redirect, 'manual');
    return options.method === 'POST' ? replies.shift() : Response.json({ turns: [] });
  });
  await settled();
  for (const expected of [/reload.*sign in/i, /reload.*sign in/i, /try again/i, /try again/i, /try again/i]) {
    chat.submit('Synthetic question');
    await settled();
    assert.match(chat.feedback.textContent, expected);
    assert.doesNotMatch(chat.feedback.textContent, /private|syntaxerror|unexpected token/i);
    assert.deepEqual(chat.rendered(), []);
  }
  chat.submit('Synthetic question');
  await settled();
  assert.equal(chat.feedback.textContent, '');
  assert.deepEqual(chat.rendered(), ['Synthetic question', 'The mock answer']);
});

test('a successful clear discards a history response that was already in flight', async () => {
  const history = Promise.withResolvers();
  const calls = [];
  const chat = openChat(async (_url, options) => {
    calls.push(options?.method ?? 'GET');
    if (options?.method === 'DELETE') return Response.json({ turns: [] });
    if (options?.method === 'POST') return Response.json({ assistant: turn('The new answer') });
    return history.promise;
  });
  chat.clear();
  await settled();
  assert.deepEqual(calls, ['GET', 'DELETE']);
  history.resolve(Response.json({ turns: [turn('Old conversation')] }));
  await settled();
  assert.deepEqual(chat.rendered(), []);
  chat.submit('A new question');
  await settled();
  assert.deepEqual(calls, ['GET', 'DELETE', 'POST']);
  assert.deepEqual(chat.rendered(), ['A new question', 'The new answer']);
});

test('submitting while history loads preserves chronological turn order', async () => {
  const history = Promise.withResolvers();
  const calls = [];
  const chat = openChat(async (_url, options) => {
    calls.push(options?.method ?? 'GET');
    if (options?.method === 'POST') return Response.json({ assistant: turn('The new answer') });
    return history.promise;
  });
  chat.submit('A new question');
  await settled();
  assert.deepEqual(calls, ['GET']);
  history.resolve(Response.json({ turns: [turn('The earlier answer')] }));
  await settled();
  assert.deepEqual(calls, ['GET', 'POST']);
  assert.deepEqual(chat.rendered(), ['The earlier answer', 'A new question', 'The new answer']);
});

test('submit proceeds after a history timeout and later reconciles the saved transcript', async () => {
  const timeout = new AbortController();
  const calls = [];
  const savedFirstTurn = [turn('An earlier answer'), { role: 'user', content: 'First question' }, turn('First answer')];
  let firstRead = true;
  const chat = openChat(async (_url, options) => {
    calls.push(options?.method ?? 'GET');
    if (options?.method === 'POST') {
      const { message } = JSON.parse(options.body);
      return Response.json({ assistant: turn(message === 'First question' ? 'First answer' : 'Second answer') });
    }
    if (!firstRead) return Response.json({ turns: savedFirstTurn });
    firstRead = false;
    return new Promise((_, reject) => options?.signal?.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
  }, ms => {
    assert.equal(ms, 5_000);
    return firstRead ? timeout.signal : new AbortController().signal;
  });
  chat.submit('First question');
  await settled();
  timeout.abort();
  await settled();
  assert.deepEqual(calls, ['GET', 'POST']);
  assert.deepEqual(chat.rendered(), ['First question', 'First answer']);
  assert.equal(chat.feedback.textContent, '');

  chat.submit('Second question');
  await settled();
  assert.deepEqual(calls, ['GET', 'POST', 'GET', 'POST']);
  assert.deepEqual(chat.rendered(), ['An earlier answer', 'First question', 'First answer', 'Second question', 'Second answer']);
});

test('submit stops when history reports that sign-in is required', async () => {
  const calls = [];
  const chat = openChat(async (_url, options) => {
    calls.push(options?.method ?? 'GET');
    return new Response('<html>Access response</html>', { status: 401, headers: { 'Content-Type': 'text/html' } });
  });
  chat.submit('A synthetic question');
  await settled();
  assert.deepEqual(calls, ['GET']);
  assert.match(chat.feedback.textContent, /reload.*sign in/i);
  assert.deepEqual(chat.rendered(), []);
});
