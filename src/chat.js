const dialog = document.querySelector('#chat-dialog');
const form = document.querySelector('#chat-form');
const question = document.querySelector('#question');
const feedback = document.querySelector('#status');
const turns = document.querySelector('#turns');
const scroll = document.querySelector('#chat-scroll');

if (dialog instanceof HTMLDialogElement && form instanceof HTMLFormElement &&
    question instanceof HTMLTextAreaElement && feedback && turns) {
  const closeButton = dialog.querySelector('[data-chat-close]');
  const clearButton = dialog.querySelector('[data-clear]');
  const examples = [...dialog.querySelectorAll('[data-example]')];
  const controls = [...form.querySelectorAll('button'), ...examples];
  let opener = null;
  let historyLoaded = false;
  let historyRequest = null;
  let busy = false;

  function scrollToLatest() {
    const panel = scroll || dialog;
    panel.scrollTop = panel.scrollHeight;
  }

  function addTurn(turn) {
    const article = document.createElement('article');
    article.className = 'turn';
    article.dataset.role = turn.role;
    const label = document.createElement('strong');
    label.className = 'turn-label';
    label.textContent = turn.role === 'user' ? 'You' : 'Lab Assistant';
    const body = document.createElement('div');
    body.className = 'turn-body prose';
    // The Worker uses the restricted Markdown renderer for this HTML.
    if (turn.role === 'assistant' && typeof turn.html === 'string') body.innerHTML = turn.html;
    else body.textContent = turn.content;
    article.append(label, body);

    if (Array.isArray(turn.sources) && turn.sources.length) {
      const citations = document.createElement('div');
      citations.className = 'sources';
      const heading = document.createElement('strong');
      heading.textContent = 'Sources';
      const list = document.createElement('ul');
      for (const source of turn.sources) {
        if (!source || typeof source.title !== 'string' || typeof source.url !== 'string') continue;
        let url;
        try { url = new URL(source.url, location.origin); } catch { continue; }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = url.href;
        link.textContent = source.title;
        item.append(link);
        list.append(item);
      }
      if (list.childElementCount) {
        citations.append(heading, list);
        article.append(citations);
      }
    }
    turns.append(article);
    scrollToLatest();
  }

  const requestFailed = 'The chat service could not respond. Try again.';
  const signInRequired = 'Reload the page and sign in again to continue.';
  const validTurn = turn => typeof turn?.content === 'string' && ['user', 'assistant'].includes(turn.role);

  async function request(options) {
    const response = await fetch('/api/chat', { ...options, redirect: 'manual' })
      .catch(() => { throw new Error(requestFailed); });
    const needsSignIn = response.type === 'opaqueredirect' || response.status === 401 || response.status === 403 ||
      (response.status >= 300 && response.status < 400);
    const fallback = needsSignIn ? signInRequired : requestFailed;
    const failure = message => Object.assign(new Error(message), { needsSignIn });
    const contentType = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') throw failure(fallback);
    const result = await response.json().catch(() => null);
    if (!response.ok) throw failure(typeof result?.error === 'string' && result.error ? result.error : fallback);
    const valid = options?.method === 'POST'
      ? validTurn(result?.assistant) && result.assistant.role === 'assistant'
      : Array.isArray(result?.turns) && result.turns.every(validTurn);
    if (!valid) throw new Error(requestFailed);
    return result;
  }

  function setBusy(value) {
    busy = value;
    for (const control of controls) control.disabled = value;
  }

  async function run(action, label) {
    if (busy) return;
    setBusy(true);
    feedback.textContent = label;
    try {
      await action();
      feedback.textContent = '';
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : 'Request failed.';
    } finally {
      setBusy(false);
      if (dialog.open) scrollToLatest();
    }
  }

  async function loadHistory() {
    if (historyLoaded) return;
    if (historyRequest) return historyRequest;
    const pending = request({ signal: AbortSignal.timeout(5_000) }).then(history => {
      if (historyRequest !== pending) return;
      turns.replaceChildren();
      history.turns.forEach(addTurn);
      historyLoaded = true;
    }).finally(() => {
      if (historyRequest === pending) historyRequest = null;
    });
    historyRequest = pending;
    return pending;
  }

  function openChat(trigger, suggested = '') {
    if (!dialog.open) {
      opener = trigger instanceof HTMLElement ? trigger : null;
      dialog.showModal();
    }
    if (suggested) question.value = suggested.slice(0, question.maxLength || 1500);
    if (!busy) {
      void loadHistory().catch(error => {
        if (!busy && !historyLoaded) feedback.textContent = error.message;
      });
    }
  }

  dialog.addEventListener('close', () => {
    const restore = opener;
    opener = null;
    if (restore?.isConnected) restore.focus();
  });

  closeButton?.addEventListener('click', () => dialog.close());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const message = question.value.trim();
    if (!message) return;
    void run(async () => {
      await loadHistory().catch(error => {
        if (error.needsSignIn) throw error;
      });
      const { assistant } = await request({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      addTurn({ role: 'user', content: message });
      addTurn(assistant);
      if (question.value.trim() === message) question.value = '';
      if (dialog.open) question.focus();
    }, 'Looking up the catalog…');
  });

  clearButton?.addEventListener('click', () => {
    void run(async () => {
      await request({ method: 'DELETE' });
      historyRequest = null;
      historyLoaded = true;
      turns.replaceChildren();
      if (dialog.open) question.focus();
    }, 'Clearing the conversation…');
  });

  for (const button of examples) {
    button.addEventListener('click', () => {
      question.value = button.textContent.trim();
      question.focus();
    });
  }

  document.addEventListener('click', event => {
    if (!(event instanceof MouseEvent) || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const trigger = event.target instanceof Element ? event.target.closest('[data-chat-open]') : null;
    if (!(trigger instanceof HTMLAnchorElement) || trigger.target && trigger.target !== '_self' || trigger.hasAttribute('download')) return;
    const destination = new URL(trigger.href, location.href);
    if (destination.origin !== location.origin || destination.pathname !== '/assistant') return;
    event.preventDefault();
    openChat(trigger, new URLSearchParams(destination.search).get('ask') || '');
  });

  const legacy = document.body.hasAttribute('data-open-assistant');
  if (legacy) {
    openChat(null, new URLSearchParams(location.search).get('ask') || '');
  }
}
