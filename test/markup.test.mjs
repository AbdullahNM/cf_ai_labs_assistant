import assert from 'node:assert/strict';
import test from 'node:test';
import { readDocumentStep, renderMarkdown, splitDocument } from '../src/markup.ts';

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

test('promotes top-level steps and leaves technical values and other sections in details', () => {
  const document = 'Host: `service.example.com`.\r\n\r\n## Verify\r\n\r\n' +
    '1. Connect.\r\n   Keep the device enrolled.\r\n2. Check HTTPS.\r\n\r\n## More\r\n\r\nNotes.';
  assert.deepEqual(splitDocument(document), {
    steps: '1. Connect.\n   Keep the device enrolled.\n2. Check HTTPS.',
    details: 'Host: `service.example.com`.\n\n## More\n\nNotes.',
  });
});

test('keeps a document with no numbered steps readable at the top level', () => {
  const guide = 'Intro.\n\n## Pick a lab\n\n[Open the lab](./gossip.md)';
  assert.deepEqual(splitDocument(guide), { steps: guide, details: '' });
});

test('reads displayed ordinals from the primary list and skips nested and later lists', () => {
  const document = '## Steps\r\n\r\n3. First.\r\n   1. Nested.\r\n1. Second.\r\n   Continue here.\r\n' +
    '\r\n## Additional notes\r\n\r\n5. Separate list.';
  assert.equal(readDocumentStep(document, 2), undefined);
  assert.equal(readDocumentStep(document, 4), '4. Second.\n   Continue here.');
  assert.equal(readDocumentStep(document, 5), undefined);
  assert.match(renderMarkdown(readDocumentStep(document, 4)), /<ol start="4">/);
});
