import assert from 'node:assert/strict';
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
