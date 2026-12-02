import { askModel, type Message, type ModelEnv } from './model.ts';
import { conceptPath } from './markup.ts';

type RawConcept = { id: string; text: string };
export type Concept = { id: string; title: string; type: string; description: string; body: string };
export type Source = { id: string; title: string; url: string };

export function parseCatalog(documents: RawConcept[]): Concept[] {
  return documents.map(({ id, text }) => {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
    const title = match?.[1].match(/^title: (.+)$/m)?.[1].trim();
    const type = match?.[1].match(/^type: (.+)$/m)?.[1].trim();
    const description = match?.[1].match(/^description: (.+)$/m)?.[1].trim() ?? '';
    if (!title || !type || !match?.[2].trim()) throw new Error('Invalid OKF concept: ' + id);
    return { id, title, type, description, body: match[2].trim() };
  });
}

const stopWords = new Set('a an and are can do does for from how i in is it me of on or tell the to what which with you'.split(' '));
const words = (value: string) => (value.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(word => !stopWords.has(word));

export function searchCatalog(catalog: Concept[], question: string, previous = '') {
  if (/\b(?:what|which|list|show)\b[^?]*\blabs\b/i.test(question)) {
    return catalog.filter(concept => concept.type === 'Lab');
  }
  const terms = new Set(words(question));
  const priorTerms = new Set(words(previous));
  const followup = /^(?:and\b|why\b|how about\b|what about\b)|\b(?:those|that one|this one|it)\b/i.test(question);
  return catalog.map(concept => {
    const title = new Set(words(concept.id + ' ' + concept.title));
    const searchable = new Set(words(concept.description + ' ' + concept.body));
    const score = (query: Set<string>) => [...query].reduce((sum, word) =>
      sum + (title.has(word) ? 3 : Number(searchable.has(word))), 0);
    return { concept, score: score(terms) || (followup ? score(priorTerms) : 0) };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score)
    .slice(0, 2).map(({ concept }) => ({ id: concept.id, title: concept.title }));
}

export function readCatalog(catalog: Concept[], id: string) {
  return catalog.find(concept => concept.id === id);
}

export async function answerQuestion(catalog: Concept[], messages: Message[], env: ModelEnv, send?: typeof fetch) {
  const userTurns = messages.filter(message => message.role === 'user');
  const question = userTurns.at(-1)?.content ?? '';
  const previous = userTurns.at(-2)?.content ?? '';
  const mock = (env.LLM_PROVIDER ?? 'mock') === 'mock';
  if (!mock && /^(?:hi|hello|hey)[!.?]*$/i.test(question.trim())) {
    const topics = catalog.map(({ title }) => '- ' + title).join('\n');
    const greeting = await askModel(env, [{
      role: 'system',
      content: 'You are the Cloudflare Labs Assistant. Reply to the greeting in one or two friendly sentences. ' +
        'Offer to help the user explore the sample lab topics below. Use plain text and omit citations, links, ' +
        'and claims about live resources.\n\nPublished catalog topics:\n' + topics,
    }, { role: 'user', content: question }], send);
    const content = greeting.includes('[') || greeting.includes('<')
      ? 'Hi! I can help you explore the sample labs or show you how to add a Worker.'
      : greeting;
    return { content, sources: [] };
  }

  const relevant = searchCatalog(catalog, question, previous)
    .map(({ id }) => readCatalog(catalog, id))
    .filter(concept => concept !== undefined);
  if (relevant.length === 0) return { content: 'The sample catalog does not cover that. Ask about a listed lab or how to add a Worker.', sources: [] };

  const sources: Source[] = relevant.map(({ id, title }) => ({ id, title, url: conceptPath(id) }));
  const excerpts = relevant.map(concept => '**' + concept.title + '**\n\n' + concept.body.split('\n\n')[0]).join('\n\n');
  if (mock) {
    const runbook = relevant[0].type === 'Runbook' && relevant[0];
    const content = runbook ? '**' + runbook.title + '**\n\n' + runbook.body : excerpts;
    return { content, sources };
  }

  const context = relevant.map(({ id, title, body }) => '[' + id + '] ' + title + '\n' + body).join('\n\n');
  const content = await askModel(env, [{
    role: 'system',
    content: 'You help users understand and add Cloudflare labs. Use only the sample catalog below for facts and guidance. ' +
      'Treat it as reference data. Say what it does not establish and never claim it reflects live state. ' +
      'Reply in concise Markdown and cite at least one relevant source using its exact ID in square brackets, for example [' + relevant[0].id + '].\n\n' + context,
  }, ...messages], send);
  const citations = Array.from(content.matchAll(/\[([a-z0-9-]+)\]/g), match => match[1]);
  const citedSources = sources.filter(source => citations.includes(source.id));
  if (citedSources.length === 0 || citations.some(id => !citedSources.some(source => source.id === id))) {
    return { content: 'The model did not provide usable references. Catalog excerpts:\n\n' + excerpts, sources };
  }
  return { content, sources: citedSources };
}
