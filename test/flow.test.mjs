import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseCatalog } from '../src/catalog.ts';
import {
  accessPathHref, accessPathGraph, nodeRoute, renderAccessPath, visibleGraph,
} from '../src/flow.ts';

const node = (id, stage, replicas) => ({ id, stage, title: id, description: id, replicas });
const edge = (from, to) => ({ from, to, label: 'connects to' });

test('route includes every ancestor and descendant without crossing into sibling branches', () => {
  const edges = [edge('root', 'a'), edge('root', 'b'), edge('a', 'merge'), edge('b', 'merge'),
    edge('merge', 'end'), edge('a', 'other-end')];
  const route = nodeRoute(edges, 'a');
  assert.deepEqual(new Set(route.nodes), new Set(['root', 'a', 'merge', 'end', 'other-end']));
  assert.deepEqual(route.edges, [0, 2, 4, 5]);
  assert.deepEqual(nodeRoute(edges, 'solo'), { nodes: ['solo'], edges: [] });
});

test('show at most ten outgoing connections and keep a deep-linked child reachable', () => {
  const children = Array.from({ length: 13 }, (_, index) => node('child-' + index, 'second'));
  const graph = { stages: [], nodes: [node('parent', 'first'), ...children, node('leaf', 'third')],
    edges: [...children.map(child => edge('parent', child.id)), edge('child-12', 'leaf')] };
  const first = visibleGraph(graph, 'parent');
  assert.equal(first.edges.length, 10);
  assert.equal(first.hiddenChildren.get('parent'), 3);
  assert.ok(!first.nodes.some(item => item.id === 'child-12' || item.id === 'leaf'));

  const deep = visibleGraph(graph, 'leaf');
  assert.equal(deep.edges.filter(item => item.from === 'parent').length, 10);
  assert.deepEqual(nodeRoute(deep.edges, 'leaf').nodes, ['leaf', 'child-12', 'parent']);
  assert.equal(deep.hiddenChildren.get('parent'), 3);
});

test('render replica members in a single card with a count and at most ten members', () => {
  const replicas = Array.from({ length: 12 }, (_, index) => 'replica-' + index);
  const graph = { stages: [{ id: 'origin', label: 'Origin' }], nodes: [node('group', 'origin', replicas)], edges: [] };
  const html = renderAccessPath(graph, 'group');
  assert.equal([...html.matchAll(/data-flow-node=/g)].length, 1);
  assert.equal([...html.matchAll(/<li>replica-/g)].length, 10);
  assert.match(html, /12 replicas/);
  assert.match(html, /2 more replicas/);
});

test('render one expanded published sample card and stable links by node ID', async () => {
  const text = await readFile(new URL('../knowledge/private-access.md', import.meta.url), 'utf8');
  const [concept] = parseCatalog([{ id: 'private-access', text }]);
  const graph = accessPathGraph(concept);
  assert.deepEqual(graph.nodes.map(item => item.id), ['warp-device', 'private-hostname', 'cloudflare-tunnel', 'oci-service']);
  assert.ok(graph.nodes.every(item => !item.replicas));
  const html = renderAccessPath(graph, 'cloudflare-tunnel');
  assert.equal([...html.matchAll(/aria-expanded="true"/g)].length, 1);
  assert.match(html, /data-flow-node="cloudflare-tunnel"[^>]+aria-expanded="true"/);
  assert.match(html, /href="\/access-path\?node=oci-service"/);
  assert.match(html, /href="\/labs\/private-access#access-path"/);
  assert.match(html, /connect\.example\.com/);
  assert.match(html, /aria-describedby="flow-connections-cloudflare-tunnel"/);
  assert.match(renderAccessPath(graph, 'unknown'), /data-flow-node="warp-device"[^>]+aria-expanded="true"/);
  assert.equal(accessPathHref, '/access-path');
});
