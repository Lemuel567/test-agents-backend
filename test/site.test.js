import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import connection from '../src/checks/site/connection.js';
import headers from '../src/checks/site/headers.js';
import { hidesEverything } from '../src/checks/site/pages.js';
import { openSite } from '../src/engine/site.js';
import { scanApp } from '../src/engine/scan.js';
import { buildReport } from '../src/engine/report.js';
import { startSites } from './sites.js';

let sites;
before(async () => {
  process.env.SENTINEL_BROWSER = '/there/is/no/browser'; // The browser has its own tests.
  sites = await startSites();
});
after(() => {
  delete process.env.SENTINEL_BROWSER;
  sites.stop();
});

async function scanSite(url) {
  const site = await openSite(url, { allowLocal: true });
  try {
    const result = await scanApp({ site }, { allowLocal: true });
    return { site, ...result, report: buildReport({ name: site.host, site, ...result }) };
  } finally {
    site.close();
  }
}

test('finds the flaws of a live site', { timeout: 60_000 }, async () => {
  sites.seen.length = 0;
  const { report, hits } = await scanSite(sites.flawed);
  const rules = [...new Set(hits.map((h) => h.rule))].sort();
  assert.deepEqual(rules, [
    'broken-link', 'control-no-name', 'cookie-for-subdomains', 'directory-listing', 'empty-page', 'heading-order', 'image-no-alt', 'input-no-label', 'low-contrast', 'missing-image', 'no-description', 'no-icon', 'no-link-preview', 'no-main-heading', 'no-page-language', 'no-page-title', 'no-privacy-page', 'no-viewport',
    'site-any-site-login', 'site-can-be-framed', 'site-error-details', 'site-failed-requests', 'site-no-csp', 'site-no-nosniff', 'site-no-referrer-policy', 'site-render-blocking', 'site-shows-version', 'site-weak-cookie',
  ]);
  assert.match(hits.find((h) => h.rule === 'broken-link').note, /^"Old offer" leads to .*\/lost \(answer 404\)$/);
  assert.match(hits.find((h) => h.rule === 'directory-listing').url, /\/files\/$/);
  // Only pages that are linked are opened, and nothing that could change something.
  assert.ok(sites.seen.every((s) => /^(GET|HEAD) /.test(s)));
  assert.ok(!sites.seen.some((s) => /logout|delete/.test(s)), sites.seen.join('\n'));
  assert.equal(report.verdict.level, 'fix'); // Because any website can use the visitors' logins.
  assert.equal(report.fields.find((f) => f.id === 'quality').score, null);
  const browser = report.coverage.find((c) => c.id === 'site-browser');
  assert.equal(browser.status, 'failed');
  assert.match(browser.why, /^No browser was found/);
});

test('a well-made site is quiet', { timeout: 60_000 }, async () => {
  const { hits } = await scanSite(sites.clean);
  assert.deepEqual(hits.map((h) => `${h.rule} ${h.url} ${h.note ?? ''}`), []);
});

test('says clearly why a site cannot be opened', async () => {
  await assert.rejects(openSite('not a site'), /does not look like a website address/);
  await assert.rejects(openSite(sites.flawed), /private network/);
  await assert.rejects(openSite('http://127.0.0.1:1/', { allowLocal: true }), /did not accept the connection/);
  await assert.rejects(openSite(`${sites.flawed}lost`, { allowLocal: true }), /answered with an error \(404\)/);
});

const made = (url, answer = {}, visit = async () => ({ url, status: 200 })) => ({ url, isLocal: false, pages: [], certificateProblem: null, visitor: { visit, open: visit }, start: { url, headers: {}, html: '<html></html>', path: [], answer: { certificate: { until: new Date(Date.now() + 90 * 86_400_000).toISOString() }, cookies: [] }, ...answer } });
const run = async (check, site) => {
  const hits = [];
  await check.run({ site, report: (h) => hits.push(h), note() {} });
  return hits.map((h) => h.rule).sort();
};

test('the secure connection', async () => {
  const strict = { headers: { 'strict-transport-security': 'max-age=31536000' } };
  assert.deepEqual(await run(connection, made('http://shop.example/')), ['site-no-https']);
  assert.deepEqual(await run(connection, made('https://shop.example/', strict, async () => ({ url: 'https://shop.example/', status: 200 }))), []);
  assert.deepEqual(await run(connection, made('https://shop.example/', strict, async () => ({ url: 'http://shop.example/', status: 200 }))), ['site-http-stays-open']);
  assert.deepEqual(await run(connection, made('https://shop.example/', { answer: { certificate: { until: new Date(Date.now() + 3 * 86_400_000).toISOString() } } }, async () => { throw new Error('closed'); })), ['site-certificate-expiring', 'site-no-hsts']);
  assert.deepEqual(await run(connection, { ...made('https://shop.example/'), certificateProblem: 'CERT_HAS_EXPIRED' }), ['site-certificate']);
});

test('content policies', async () => {
  const good = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
  const check = (csp, more = {}) => run(headers, made('https://shop.example/', { headers: { ...good, 'content-security-policy': csp, ...more } }, async () => ({ headers: {} })));
  assert.deepEqual(await check("default-src 'self'; frame-ancestors 'none'"), []);
  assert.deepEqual(await check("script-src 'nonce-abc' 'unsafe-inline' https: 'strict-dynamic'; frame-ancestors 'self'"), []);
  assert.deepEqual(await check("default-src 'self' 'unsafe-inline'; frame-ancestors 'none'"), ['site-weak-csp']);
  assert.deepEqual(await check('script-src *', { 'x-frame-options': 'DENY' }), ['site-weak-csp']);
  assert.deepEqual(await check("img-src 'self'"), ['site-can-be-framed', 'site-weak-csp']);
});

test('robots.txt files that hide the whole site', () => {
  assert.ok(hidesEverything('# note\nUser-agent: *\n\nCrawl-delay: 5\nDisallow: /\n'));
  assert.ok(hidesEverything('User-agent: Googlebot\r\nUser-agent: *\r\nDisallow: / # all\r\n'));
  assert.ok(!hidesEverything('User-agent: *\nDisallow: /admin\n\nUser-agent: BadBot\nDisallow: /\n'));
  assert.ok(!hidesEverything('User-agent: *\nDisallow:\n'));
  assert.ok(!hidesEverything('User-agent: *\nAllow: /\nDisallow: /\n'));
});
