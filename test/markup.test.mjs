import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMarkdown } from '../src/markup.ts';

test('renders a numbered reply with emphasis and inline code', () => {
  const html = renderMarkdown('1. **Build locally** – run `npm run dev`.\n2. **Verify** – check the hostname.');
  assert.match(html, /<ol>/);
  assert.match(html, /<strong>Build locally<\/strong>/);
  assert.match(html, /<code>npm run dev<\/code>/);
  assert.equal((html.match(/<li>/g) ?? []).length, 2);
});

test('escapes HTML and renders no active unsafe links or images', () => {
  const html = renderMarkdown('<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))\n\n![external](https://example.com/pixel.gif)');
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|<img|href="javascript:/);
});

test('formats internal OKF links as readable site routes', () => {
  assert.match(renderMarkdown('[Runbook](./add-worker.md)', true), /href="\/labs\/add-worker"/);
  assert.match(renderMarkdown('[Guide](./getting-started.md)', true), /href="\/guide"/);
});
