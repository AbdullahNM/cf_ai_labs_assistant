import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { answerQuestion, parseCatalog } from '../src/catalog.ts';

const bundle = new URL('../knowledge/', import.meta.url);
const files = ['index', 'gossip', 'private-access', 'add-worker', 'getting-started'];
const markdown = await Promise.all(files.map(name => readFile(new URL(name + '.md', bundle), 'utf8')));
const catalog = parseCatalog(markdown.slice(1).map((text, i) => ({ id: files[i + 1], text })));

test('the OKF index links to every published concept and the bundle has no broken internal links', async () => {
  assert.match(markdown[0], /okf_version: "0.3"/);
  const unpublishedFixture = 'unpublished.md';
  assert.deepEqual((await readdir(bundle)).sort(), [...files.map(name => name + '.md'), unpublishedFixture].sort());
  assert.ok(!markdown[0].includes('./' + unpublishedFixture));
  for (const concept of catalog) assert.ok(markdown[0].includes('./' + concept.id + '.md'));
  for (const doc of markdown) {
    for (const link of doc.matchAll(/\]\(\.\/([^\s)]+)\)/g)) {
      assert.ok(files.map(name => name + '.md').includes(link[1]), link[1]);
    }
  }
});

test('mock mode grounds the answer in the catalog and handles missing details', async () => {
  const grounded = await answerQuestion(catalog, [{ role: 'user', content: 'How do I add a Worker?' }], {});
  assert.match(grounded.content, /Worker/);
  assert.ok(grounded.sources.some(source => source.id === 'add-worker'));
  const missing = await answerQuestion(catalog, [{ role: 'user', content: 'What is the AWS invoice amount?' }], {});
  assert.match(missing.content, /sample catalog does not cover/i);
  assert.deepEqual(missing.sources, []);
});


test('live answers link only to selected catalog entries they cite', async () => {
  const messages = [{ role: 'user', content: 'How do I add a Worker?' }];
  const env = { LLM_PROVIDER: 'openrouter', LLM_API_KEY: 'test-key' };
  const completion = content => async () => Response.json({ choices: [{ message: { content } }] });
  const valid = await answerQuestion(catalog, messages, env, completion('Test locally first [add-worker].'));
  assert.deepEqual(valid.sources.map(source => source.id), ['add-worker']);
  const invalid = await answerQuestion(catalog, messages, env, completion('The account is live [unverified].'));
  assert.doesNotMatch(invalid.content, /account is live/);
  assert.match(invalid.content, /catalog excerpt/i);
});
