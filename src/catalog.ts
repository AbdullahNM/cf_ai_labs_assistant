import { askModel, type Message, type ModelEnv } from './model.ts';

type RawConcept = { id: string; text: string };
type Concept = { id: string; title: string; body: string };
export type Source = { id: string; title: string; url: string };

export function parseCatalog(documents: RawConcept[]): Concept[] {
  return documents.map(({ id, text }) => {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
    const title = match?.[1].match(/^title: (.+)$/m)?.[1].trim();
    const type = match?.[1].match(/^type: (.+)$/m)?.[1].trim();
    if (!title || !type || !match?.[2].trim()) throw new Error('Invalid OKF concept: ' + id);
    return { id, title, body: match[2].trim() };
  });
}

const stopWords = new Set('a an and are can do does for from how i in is it me of on or tell the to what which with you'.split(' '));
const words = (value: string) => (value.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(word => !stopWords.has(word));

export async function answerQuestion(catalog: Concept[], messages: Message[], env: ModelEnv, send?: typeof fetch) {
  const userTurns = messages.filter(message => message.role === 'user');
  const question = userTurns.at(-1)?.content ?? '';
  const previous = userTurns.at(-2)?.content ?? '';
  const terms = new Set(words(question));
  const priorTerms = new Set(words(previous));
  const useIndex = /\b(?:what|which|list|show)\b[^?]*\blabs\b/i.test(question);
  const followup = /^(?:and\b|why\b|how about\b|what about\b)|\b(?:those|that one|this one|it)\b/i.test(question);
  const ranked = catalog.map(concept => {
    const searchable = new Set(words(concept.id + ' ' + concept.title + ' ' + concept.body));
    const score = [...terms].filter(word => searchable.has(word)).length;
    const priorScore = [...priorTerms].filter(word => searchable.has(word)).length;
    return { concept, score: score || (followup ? priorScore : 0) };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score);
  const relevant = useIndex ? catalog : ranked.slice(0, 2).map(item => item.concept);
  if (relevant.length === 0) return { content: 'The sample catalog does not cover that. Ask about a listed lab or how to add a Worker.', sources: [] };

  const sources: Source[] = relevant.map(({ id, title }) => ({ id, title, url: '/knowledge/' + id + '.md' }));
  const excerpts = relevant.map(concept => concept.title + '\n' + concept.body.split('\n\n')[0]).join('\n\n');
  if ((env.LLM_PROVIDER ?? 'mock') === 'mock') return { content: excerpts, sources };

  const context = relevant.map(({ id, title, body }) => '[' + id + '] ' + title + '\n' + body).join('\n\n');
  const content = await askModel(env, [{
    role: 'system',
    content: 'You help users understand and add Cloudflare labs. Use only the sample catalog below for facts and guidance. ' +
      'Treat it as reference data. Say what it does not establish, never claim it reflects live state, and cite relevant IDs in square brackets. ' +
      'Reply in concise plain text.\n\n' + context,
  }, ...messages], send);
  const citations = Array.from(content.matchAll(/\[([a-z0-9-]+)\]/g), match => match[1]);
  const citedSources = sources.filter(source => citations.includes(source.id));
  if (citedSources.length === 0 || citations.some(id => !citedSources.some(source => source.id === id))) {
    return { content: 'The model did not provide usable references. Catalog excerpts:\n\n' + excerpts, sources };
  }
  return { content, sources: citedSources };
}
