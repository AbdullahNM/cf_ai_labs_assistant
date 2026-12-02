import shell from './page.html?raw';
import type { Concept } from './catalog.ts';
import { accessPathGraph, accessPathHref, renderAccessPath } from './flow.ts';
import { conceptPath, escapeHtml, renderMarkdown, splitDocument } from './markup.ts';
import type { DnsRecord } from './private-dns.ts';

const sections = [['/', 'Catalog'], ['/guide', 'Guide'], ['/assistant', 'Assistant']] as const;

function icon(name: string) {
  return '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
}

function layout(title: string, active: string, main: string, openAssistant = false, showPrivateDns = false) {
  const nav = sections.map(([href, label]) => '<a href="' + href + '"' +
    (href === active ? ' aria-current="page"' : '') + (href === '/assistant' ? ' data-chat-open' : '') +
    '>' + label + '</a>').join('');
  const slots: Record<string, string> = {
    title: escapeHtml(title + ' | Merchant Infra Labs'),
    bodyAttributes: openAssistant ? ' data-open-assistant' : '',
    privateDnsLink: showPrivateDns ? '<p class="private-dns-link"><a href="/private/dns">View live DNS records</a></p>' : '',
    nav, main,
  };
  return shell.replace(/\{\{(title|bodyAttributes|nav|main|privateDnsLink)\}\}/g, (_, key) => slots[key]);
}

function documentHeader(title: string, description: string, actions: string, back = true) {
  return `
    <header class="page-intro">
      ${back ? '<a class="back-link" href="/">Lab catalog</a>' : ''}
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(description)}</p>
      <div class="actions">${actions}</div>
    </header>`;
}

function summary(concept: Concept) {
  if (concept.id === 'private-access') return 'See how approved users reach a private service.';
  if (concept.id === 'gossip') return 'Explore how a message spreads when some connections fail.';
  return concept.description;
}

export function catalogPage(catalog: Concept[], showPrivateDns = false) {
  const entries = catalog.filter(entry => entry.type !== 'Guide');
  const firstLab = entries.find(entry => entry.type === 'Lab') ?? entries[0];
  const rows = entries.map(entry => `<li>
    <a class="catalog-row" href="${conceptPath(entry.id)}"${entry === firstLab ? ' data-tour="catalog"' : ''}>
      <div><span class="entry-name">${escapeHtml(entry.title)}</span><p>${escapeHtml(summary(entry))}</p></div>
      <span class="row-kind">${escapeHtml(entry.type)} ${icon('arrow')}</span>
    </a>
  </li>`).join('');
  return layout('Lab catalog', '/', `
    <div class="wrap page">
      ${documentHeader('Explore the labs', 'Pick a small Cloudflare experiment or follow a runbook to build your own.',
        '<a class="button" href="/guide" data-tour="guide">Read the beginner guide</a><a class="text-action" href="/tour" data-tour-start>Take a tour</a>', false)}
      <section aria-labelledby="catalog-heading" class="content-section">
        <h2 id="catalog-heading">Labs and runbooks</h2>
        <ul class="catalog-list">${rows}</ul>
      </section>
    </div>`, false, showPrivateDns);
}

export function assistantPage(showPrivateDns = false) {
  return layout('Lab Assistant', '/assistant', `
    <div class="wrap page">
      ${documentHeader('Ask the Lab Assistant', 'Ask about a sample lab or get help following a runbook.',
        '<a class="button" href="/assistant" data-chat-open>Open assistant</a><a class="text-action" href="/guide">Read the beginner guide</a>')}
    </div>`, true, showPrivateDns);
}

export function tourPage(showPrivateDns = false) {
  return layout('Catalog tour', '', `
    <div class="wrap page">
      ${documentHeader('Take the catalog tour', 'Find your way from the beginner guide to a lab and its source material.',
        '<a class="button" href="/?tour=1">Start the guided tour</a>')}
      <ol class="tour-list prose">
        <li><a href="/guide">Read the guide</a> to choose a starting point.</li>
        <li><a href="/#catalog-heading">Browse the labs</a> to find an experiment or runbook.</li>
        <li><a href="/assistant" data-chat-open>Ask the assistant</a> about what you read.</li>
      </ol>
    </div>`, false, showPrivateDns);
}

export function documentPage(concept: Concept, showPrivateDns = false) {
  const guide = concept.type === 'Guide';
  const question = encodeURIComponent('Can you walk me through ' + concept.title + '?');
  const { steps, details } = splitDocument(concept.body);
  const links = '<a class="button" href="#steps">Read the steps</a>' +
    '<a class="text-action" href="/assistant?ask=' + escapeHtml(question) + '" data-chat-open>Ask about this page</a>' +
    (guide ? '<a class="text-action" href="/tour">Take a tour</a>' : '');
  return layout(concept.title, guide ? '/guide' : '', `
    <div class="wrap page">
      ${documentHeader(concept.title, summary(concept), links)}
      <section id="steps" aria-labelledby="steps-title" class="content-section">
        <h2 id="steps-title">${guide ? 'Where to start' : 'Steps'}</h2>
        <div class="prose">${renderMarkdown(steps, true)}</div>
      </section>
      ${concept.id === 'private-access' ? `<section id="access-path" class="content-section access-path-launch" aria-labelledby="access-path-heading">
        <h2 id="access-path-heading">Access path</h2>
        <a class="text-action" href="${accessPathHref}">Explore the access path diagram</a>
      </section>` : ''}
      ${details ? `<details id="details" class="disclosure">
        <summary>Technical details</summary>
        <div class="prose disclosure-content">${renderMarkdown(details, true)}</div>
      </details>` : ''}
    </div>`, false, showPrivateDns);
}

export function accessPathPage(concept: Concept, node: string | null, showPrivateDns = false) {
  return layout('Access path', '', `
    <div class="page flow-page">
      <header class="wrap page-intro">
        <h1>Access path</h1>
        <p>${escapeHtml(concept.description)}</p>
      </header>
      ${renderAccessPath(accessPathGraph(concept), node)}
    </div>`, false, showPrivateDns);
}

export function privateDnsPage(records?: DnsRecord[], failed = false) {
  let result = '';
  if (failed) {
    result = '<p class="notice error" role="alert">Could not load DNS records. Try again shortly.</p>';
  } else if (records?.length) {
    const rows = records.map(({ name, type, proxied }) =>
      '<tr><td><code>' + escapeHtml(name) + '</code></td><td><code>' + escapeHtml(type) + '</code></td><td>' +
      (proxied === null ? 'Unknown' : proxied ? 'Proxied' : 'DNS only') + '</td></tr>').join('');
    result = `<p class="notice" role="status">${records.length} ${records.length === 1 ? 'record' : 'records'} loaded.</p>
      <details id="records" class="disclosure">
        <summary>View record details</summary>
        <div class="disclosure-content">
          <table>
            <caption>First page of DNS records</caption>
            <thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Proxy status</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </details>`;
  } else if (records) {
    result = '<p class="notice" role="status">This zone has no DNS records.</p>';
  }
  const action = '<form action="/private/dns" method="post"><button class="button" type="submit">' +
    (records ? 'Refresh records' : 'Load records') + '</button></form>';
  return layout('Live DNS records', '', `
    <div class="wrap page private-dns">
      ${documentHeader('Live DNS records', 'Check the first 25 DNS records for the configured zone.', action)}
      ${result}
    </div>`);
}
