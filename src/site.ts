import shell from './page.html?raw';
import type { Concept } from './catalog.ts';
import { conceptPath, escapeHtml, renderMarkdown } from './markup.ts';

const sections = [['/', 'Catalog'], ['/guide', 'Getting started'], ['/assistant', 'Assistant']] as const;

function layout(title: string, active: string, main: string) {
  const nav = sections.map(([href, label]) => '<a href="' + href + '"' +
    (href === active ? ' aria-current="page"' : '') + '>' + label + '</a>').join('');
  const slots: Record<string, string> = {
    title: escapeHtml(title + ' | Merchant Infra Labs'),
    nav,
    main,
    script: active === '/assistant' ? '<script type="module" src="/chat.js"></script>' : '',
  };
  return shell.replace(/\{\{(title|nav|main|script)\}\}/g, (_, key) => slots[key]);
}

export function catalogPage(catalog: Concept[]) {
  const cards = catalog.filter(entry => entry.type !== 'Guide').map(entry =>
    '<li><article class="card"><p class="kind">' + escapeHtml(entry.type) + '</p><h3><a href="' +
    conceptPath(entry.id) + '">' + escapeHtml(entry.title) + '</a></h3><p>' +
    escapeHtml(entry.description) + '</p></article></li>').join('');
  return layout('Lab catalog', '/', `
    <header class="intro">
      <h1>Explore the labs</h1>
      <p>Browse small experiments in Cloudflare and distributed systems. Read a runbook or ask the assistant if you get stuck.</p>
      <div class="actions"><a class="button" href="/guide">Read the beginner guide</a><a class="button secondary" href="/assistant">Ask the assistant</a></div>
    </header>
    <section aria-labelledby="catalog-heading" class="catalog">
      <h2 id="catalog-heading">Labs and runbooks</h2>
      <ul class="cards">${cards}</ul>
    </section>`);
}

export function documentPage(concept: Concept) {
  const title = escapeHtml(concept.title);
  const question = encodeURIComponent('Can you walk me through ' + concept.title + '?');
  const actions = '<div class="actions"><a class="button" href="/assistant?ask=' + escapeHtml(question) +
    '">Ask about this page</a><a class="button secondary" href="/">Browse all labs</a></div>';
  return layout(concept.title, concept.type === 'Guide' ? '/guide' : '', `
    <article class="document">
      <a class="back" href="/">← Lab catalog</a>
      <header class="intro"><h1>${title}</h1><p>${escapeHtml(concept.description)}</p></header>
      <div class="prose">${renderMarkdown(concept.body, true)}</div>
      ${actions}
    </article>`);
}

export function assistantPage() {
  return layout('Cloudflare Labs Assistant', '/assistant', `
    <header class="intro">
      <h1>Cloudflare Labs Assistant</h1>
      <p>Ask about a sample lab or get help following a runbook. Answers link back to the catalog.</p>
    </header>
    <div class="assistant-grid">
      <section aria-label="Chat" class="chat">
        <noscript><p>Enable JavaScript to chat, or browse the <a href="/">lab catalog</a>.</p></noscript>
        <div id="turns" role="log" aria-label="Conversation"></div>
        <form>
          <label for="question">Your question</label>
          <textarea id="question" maxlength="1500" required placeholder="How do I add a Worker?"></textarea>
          <div class="actions"><button type="submit" disabled>Ask</button><button class="secondary" type="button" data-clear disabled>Clear chat</button></div>
        </form>
        <p id="status" role="status"></p>
      </section>
      <aside class="help" aria-labelledby="help-heading">
        <h2 id="help-heading">Try a question</h2>
        <button class="example" type="button" data-example disabled>Which labs require sign-in?</button>
        <button class="example" type="button" data-example disabled>How do I add a Worker?</button>
        <button class="example" type="button" data-example disabled>What does the gossip lab simulate?</button>
        <a class="guide-link" href="/guide">New here? Read the beginner guide</a>
      </aside>
    </div>`);
}
