import assert from 'node:assert/strict';
import test from 'node:test';
import { answerQuestion, parseCatalog, readCatalog, searchCatalog } from '../src/catalog.ts';

const catalog = parseCatalog([
  { id: 'gossip', text: '---\ntype: Lab\ntitle: Gossip simulator\ndescription: Distributed delivery.\n---\n\nExplore fanout.' },
  { id: 'add-worker', text: '---\ntype: Runbook\ntitle: Add a Worker lab\n---\n\nBuild your Worker locally.' },
]);

test('search finds the matching runbook and read returns only an exact catalog entry', () => {
  assert.deepEqual(searchCatalog(catalog, 'How do I add a Worker?').map(item => item.id), ['add-worker']);
  assert.equal(readCatalog(catalog, 'gossip')?.description, 'Distributed delivery.');
  assert.equal(readCatalog(catalog, '../gossip'), undefined);
  assert.deepEqual(searchCatalog(catalog, 'AWS bills'), []);
});

test('Workers AI answers a catalog question and receives the prior turns and runbook on a follow-up', async () => {
  const question = { role: 'user', content: 'How do I add a Worker?' };
  const followup = { role: 'user', content: 'And what about that?' };
  const env = { LLM_PROVIDER: 'workers-ai', LLM_ZDR: 'false', AI: {
    run: async (_model, { messages: [system, ...turns] }) => {
      assert.equal(system.role, 'system');
      assert.match(system.content, /\[add-worker\] Add a Worker lab\s+Build your Worker locally\./);
      if (turns.length === 1) {
        assert.deepEqual(turns, [question]);
        return { response: 'Start with [add-worker].' };
      }
      assert.deepEqual(turns, [question, { role: 'assistant', content: 'Start with [add-worker].' }, followup]);
      return { response: 'Build it locally first [add-worker].' };
    },
  } };
  const first = await answerQuestion(catalog, [question], env);
  assert.equal(first.content, 'Start with [add-worker].');
  const second = await answerQuestion(catalog, [question, { role: 'assistant', content: first.content }, followup], env);
  assert.deepEqual(second, {
    content: 'Build it locally first [add-worker].',
    sources: [{ id: 'add-worker', title: 'Add a Worker lab', url: '/labs/add-worker' }],
  });
});
