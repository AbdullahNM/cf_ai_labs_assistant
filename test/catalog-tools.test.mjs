import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCatalog, readCatalog, searchCatalog } from '../src/catalog.ts';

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
