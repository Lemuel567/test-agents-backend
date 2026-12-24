import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import browserCheck from '../src/checks/site/browser.js';
import { startBrowser } from '../src/engine/browser.js';
import { openSite } from '../src/engine/site.js';
import { startSites } from './sites.js';

let sites;
let missing;
before(async () => {
  sites = await startSites();
  const started = await startBrowser({ allowLocal: true });
  if (started.browser) await started.close();
  else missing = started.why;
});
after(() => sites.stop());

async function look(url) {
  const site = await openSite(url, { allowLocal: true });
  const hits = [];
  await browserCheck.run({ site, allowLocal: true, report: (h) => hits.push(h), note() {}, progress: async () => {} });
  site.close();
  return { site, hits };
}

test('sees what only a browser can see', { timeout: 120_000 }, async (t) => {
  if (missing) return t.skip(missing);
  const { hits, site } = await look(sites.flawed);
  assert.deepEqual([...new Set(hits.map((h) => (h.group ? `${h.rule}:${h.group}` : h.rule)))].sort(), ['accessibility-issue:color-contrast', 'accessibility-issue:target-size', 'missing-image', 'mobile-overflow', 'site-failed-requests', 'site-page-errors', 'trackers']);
  assert.match(hits.find((h) => h.rule === 'site-page-errors').note, /cart is not defined/);
  assert.match(hits.find((h) => h.rule === 'mobile-overflow').element, /^<div class="table"/);
  assert.match(site.start.rendered, /Wide box/);
  assert.deepEqual(site.start.libraries, { jquery: '1.11.1' });
  assert.ok(site.pictures.phone && site.pictures.computer);
});

test('a well-made site is quiet in the browser too', { timeout: 120_000 }, async (t) => {
  if (missing) return t.skip(missing);
  assert.deepEqual((await look(sites.clean)).hits.map((h) => `${h.rule} ${h.group ?? ''} ${h.note ?? ''}`), []);
});

// A busy computer can make any page look slow once.
test('a page is only called slow when it is slow twice', { timeout: 120_000 }, async (t) => {
  if (missing) return t.skip(missing);
  const slowPages = async (isSlow) => {
    let visits = 0;
    const server = http.createServer((req, res) => {
      if (req.url !== '/slow.css') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><html lang="en"><head><title>Shop</title><link rel="stylesheet" href="/slow.css"></head><body><h1>Shop</h1></body></html>');
      const wait = /Chrome/.test(req.headers['user-agent'] ?? '') && isSlow(++visits) ? 2700 : 0;
      return setTimeout(() => res.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'max-age=600' }).end('h1 { color: #222 }'), wait);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      return (await look(`http://127.0.0.1:${server.address().port}/`)).hits.filter((h) => h.rule === 'site-slow-paint').length;
    } finally {
      server.closeAllConnections();
      server.close();
    }
  };
  assert.deepEqual(await Promise.all([slowPages((n) => n === 1), slowPages(() => true)]), [0, 1]);
});
