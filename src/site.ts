import shell from './page.html?raw';
import type { Concept } from './catalog.ts';
import { conceptPath, escapeHtml, renderMarkdown } from './markup.ts';

const sections = [['/', 'Catalog'], ['/guide', 'Getting started'], ['/assistant', 'Assistant']] as const;

function icon(name: string) {
  return '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
}

function layout(title: string, active: string, main: string, openAssistant = false) {
  const nav = sections.map(([href, label]) => '<a href="' + href + '"' +
    (href === active ? ' aria-current="page"' : '') + (href === '/assistant' ? ' data-chat-open' : '') +
    '>' + label + '</a>').join('');
  const slots: Record<string, string> = {
    title: escapeHtml(title + ' | Merchant Infra Labs'),
    bodyAttributes: openAssistant ? ' data-open-assistant' : '',
    nav, main,
  };
  return shell.replace(/\{\{(title|bodyAttributes|nav|main)\}\}/g, (_, key) => slots[key]);
}

function networkFigure(concept: Concept) {
  return `<figure class="network-figure">
    <figcaption><span>Access path</span><a href="${conceptPath(concept.id)}">${escapeHtml(concept.title)} ${icon('arrow')}</a></figcaption>
    <ol class="network-path" aria-label="Private service request path">
      <li><span class="node">${icon('device')}</span>WARP device</li>
      <li><span class="node tunnel">${icon('tunnel')}</span>Cloudflare Tunnel</li>
      <li><span class="node">${icon('server')}</span>OCI service</li>
    </ol>
  </figure>`;
}

export function catalogPage(catalog: Concept[], openAssistant = false) {
  const entries = catalog.filter(entry => entry.type !== 'Guide');
  const firstLab = entries.find(entry => entry.type === 'Lab') ?? entries[0];
  const cards = entries.map(entry => {
    const glyph = entry.id === 'gossip' ? 'network' : entry.id === 'private-access' ? 'lock' : 'book';
    return `<li><a class="card" href="${conceptPath(entry.id)}"${entry === firstLab ? ' data-tour="catalog"' : ''}>
      <span class="card-meta"><span class="card-icon">${icon(glyph)}</span>${escapeHtml(entry.type)}</span>
      <h3>${escapeHtml(entry.title)}</h3><p>${escapeHtml(entry.description)}</p>
      <span class="card-action">Read ${entry.type === 'Runbook' ? 'runbook' : 'lab'} ${icon('arrow')}</span>
    </a></li>`;
  }).join('');
  const featured = entries.find(entry => entry.id === 'private-access');
  return layout('Lab catalog', '/', `
    <header class="hero">
      <div class="hero-inner wrap"><div class="hero-copy">
        <h1>Explore the labs</h1>
        <p>Small experiments in Cloudflare and distributed systems. Explore a sample lab or follow a runbook to build your own.</p>
        <div class="actions"><a class="button" href="/guide" data-tour="guide">Read the beginner guide ${icon('arrow')}</a>
        <a class="text-action" data-tour-start href="/guide">Take a tour</a></div>
      </div>${featured ? networkFigure(featured) : ''}</div>
    </header>
    <section aria-labelledby="catalog-heading" class="catalog wrap">
      <h2 id="catalog-heading">Labs and runbooks</h2><ul class="cards">${cards}</ul>
    </section>`, openAssistant);
}

export function documentPage(concept: Concept) {
  const title = escapeHtml(concept.title);
  const guide = concept.type === 'Guide';
  const question = encodeURIComponent('Can you walk me through ' + concept.title + '?');
  const links: string[] = [];
  const body = renderMarkdown(concept.body, true).replace(/<h2>(.*?)<\/h2>/gs, (_, heading: string) => {
    const id = 'section-' + (links.length + 1);
    links.push('<li><a href="#' + id + '">' + heading.replace(/<[^>]+>/g, '') + '</a></li>');
    return '<h2 id="' + id + '">' + heading + '</h2>';
  });
  return layout(concept.title, guide ? '/guide' : '', `
    <header class="doc-header"><div class="wrap">
      <div class="crumb"><a href="/">Lab catalog</a><span aria-hidden="true"> / </span>${escapeHtml(concept.type)}</div>
      <h1>${title}</h1><p>${escapeHtml(concept.description)}</p>
    </div></header>
    <div class="doc-grid wrap"><article aria-label="${title}" class="document prose">${body}</article>
      <aside class="doc-aside" aria-label="Page navigation">
        ${links.length ? '<nav class="contents" aria-label="On this page"><h2>On this page</h2><ul>' + links.join('') + '</ul></nav>' : ''}
        <a class="aside-action" href="/assistant?ask=${escapeHtml(question)}" data-chat-open>${icon('chat')} Ask about this page</a>
        ${guide ? '<a class="aside-action" href="/?tour=1">Take the catalog tour ' + icon('arrow') + '</a>' : ''}
      </aside>
    </div>`);
}
