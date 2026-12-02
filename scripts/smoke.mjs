import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:8787');
const api = new URL('/api/chat', base);
const page = await fetch(base);
assert.equal(page.status, 200);
const home = await page.text();
assert.match(home, /Explore the labs/);
assert.match(home, /<dialog id="chat-dialog"/);
assert.match(home, /<dialog id="tour-dialog"/);
assert.match(home, /href="\/guide"/);
assert.match(home, /href="\/tour"/);
assert.match(home, /<select id="appearance"/);
assert.match(home, /href="\/labs\/gossip"/);
assert.match(page.headers.get('Content-Security-Policy'), /default-src 'self'/);
const guide = await fetch(new URL('/guide', base));
assert.equal(guide.status, 200);
assert.match(await guide.text(), /href="\/labs\/add-worker"/);
const doc = await fetch(new URL('/labs/add-worker', base));
assert.equal(doc.status, 200);
const runbook = await doc.text();
assert.match(runbook, /id="steps"/);
assert.match(runbook.match(/<section id="steps"[^>]*>[\s\S]*?<\/section>/)?.[0] ?? '',
  /configure Cloudflare Access before attaching the Worker Custom Domain/);
assert.match(runbook, /<details id="details" class="disclosure">/);
assert.match(runbook, /href="\/assistant\?ask=/);
assert.match(runbook, /data-chat-open/);
assert.match(runbook, /<dialog id="chat-dialog"/);
const assistantPage = await fetch(new URL('/assistant', base));
const assistant = await assistantPage.text();
assert.match(assistant, /data-open-assistant/);
assert.match(assistant, /<h1>Ask the Lab Assistant<\/h1>/);
const tour = await fetch(new URL('/tour', base));
assert.equal(tour.status, 200);
assert.match(await tour.text(), /href="\/\?tour=1"/);
assert.doesNotMatch(assistant, /href="\/private\/dns"/);
for (const method of ['GET', 'POST']) {
  const privateDns = await fetch(new URL('/private/dns', base), { method, headers: { Origin: base.origin } });
  assert.equal(privateDns.status, 404);
}
for (const script of ['chat.js', 'tour.js', 'site.js', 'flow.js']) {
  const asset = await fetch(new URL('/' + script, base));
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('Content-Type'), /javascript/);
}
const privateLab = await fetch(new URL('/labs/private-access', base));
assert.equal(privateLab.status, 200);
assert.match(await privateLab.text(), /id="access-path"[\s\S]*href="\/access-path"/);
const flow = await fetch(new URL('/access-path?node=oci-service', base));
assert.equal(flow.status, 200);
const flowHtml = await flow.text();
assert.match(flowHtml, /data-flow-node="oci-service"[^>]+aria-expanded="true"/);
assert.equal([...flowHtml.matchAll(/aria-expanded="true"/g)].length, 1);
assert.match(flowHtml, /href="\/labs\/private-access#access-path"/);
assert.match(flowHtml, /<select id="appearance"/);
assert.equal([...flowHtml.matchAll(/data-flow-edge-label=/g)].length, 3);
assert.doesNotMatch(home, /href="\/knowledge\//);
const unpublishedFixture = await readFile(new URL('../knowledge/unpublished.md', import.meta.url), 'utf8');
assert.match(unpublishedFixture, /^title: Unpublished catalog fixture$/m);
assert.doesNotMatch(home, /Unpublished catalog fixture|href="\/labs\/unpublished"/);
const unpublished = await fetch(new URL('/labs/unpublished', base));
assert.equal(unpublished.status, 404);
for (const path of ['/knowledge/index.md', '/knowledge/add-worker.md', '/knowledge/gossip.md?raw', '/knowledge/unpublished.md']) {
  const response = await fetch(new URL(path, base));
  assert.ok([403, 404].includes(response.status), path + ' returned ' + response.status);
}

const post = (message, cookie, origin = base.origin, contentType = 'application/json') => fetch(api, {
  method: 'POST',
  headers: { Origin: origin, Cookie: cookie ?? '', 'Content-Type': contentType },
  body: JSON.stringify({ message }),
});
const greeting = await post('Hello!');
assert.equal(greeting.status, 200);
const welcome = (await greeting.json()).assistant;
assert.match(welcome.content, /sample catalog/);
assert.deepEqual(welcome.sources, []);
const setCookie = greeting.headers.get('Set-Cookie');
assert.match(setCookie, /HttpOnly; SameSite=Strict/);
const cookie = setCookie.split(';')[0];
const first = await post('How do I add a Worker?', cookie, base.origin, 'Application/JSON ; Charset=UTF-8');
assert.equal(first.status, 200, await first.clone().text());
const turn = (await first.json()).assistant;
assert.ok(turn.sources.some(source => source.id === 'add-worker'));
assert.match(turn.html, /<strong>Add a Worker lab<\/strong>/);
assert.match(turn.html, /<ol>/);
for (const source of turn.sources) {
  const link = await fetch(new URL(source.url, base));
  assert.equal(link.status, 200);
  assert.match(link.headers.get('Content-Type'), /text\/html/);
}
const read = async headers => (await (await fetch(api, { headers })).json()).turns;
const persisted = await read({ Cookie: cookie });
assert.equal(persisted.length, 4);
assert.match(persisted[3].html, /<ol>/);
assert.equal(persisted[0].html, undefined);
assert.deepEqual(await read({}), []);
for (const question of ['Tell me more.', 'What next?']) {
  const followup = await post(question, cookie);
  assert.equal(followup.status, 200);
  assert.deepEqual((await followup.json()).assistant.sources.map(source => source.id), ['add-worker']);
}
assert.equal((await read({ Cookie: cookie })).length, 8);
const unmatched = await post('What does it cost to renew my passport?', cookie);
assert.equal(unmatched.status, 200);
const noMatch = (await unmatched.json()).assistant;
assert.match(noMatch.content, /sample catalog does not cover/i);
assert.deepEqual(noMatch.sources, []);
const listing = await post('Which labs are available?', cookie);
assert.equal(listing.status, 200);
const labList = (await listing.json()).assistant;
assert.ok(labList.sources.every(source => source.id !== 'unpublished'));
assert.doesNotMatch(labList.html, /Unpublished catalog fixture/);
const rejected = await post('Can I submit from another website?', cookie, 'https://other.example');
assert.equal(rejected.status, 403);
const cleared = await fetch(api, { method: 'DELETE', headers: { Cookie: cookie, Origin: base.origin } });
assert.equal(cleared.status, 200);
assert.deepEqual(await read({ Cookie: cookie }), []);
console.log('Local Worker smoke passed: UI, sources, follow-up, refresh persistence, isolation, origin check and clear.');
