// Pages that only the scripts of a site know: a click shows them, but opening them directly gives an error. Small made-up sites, which only run on this computer.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, test } from 'node:test';
import { scanApp } from '../src/engine/scan.js';
import { openSite } from '../src/engine/site.js';

process.env.SENTINEL_BROWSER = '/there/is/no/browser';
const servers = [];
after(() => {
  delete process.env.SENTINEL_BROWSER;
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
});

const shell = (src) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Corner shop</title><script type="module" src="${src}"></script></head><body><div id="root"></div></body></html>`;
const app = (router = 'createBrowserRouter') => `import { ${router} } from 'react-router-dom';\nexport const router = ${router}([\n  { path: '/', element: home },\n  { path: '/shop', element: shop },\n  { path: '/about', element: about },\n  { path: '/shop/:id', element: item },\n]);\n`;

// What does SENTINEL say about the site? missing: what the server sends for an address that it does not know
async function rulesOf(files, { missing = null, status = 404 } = {}) {
  const server = http.createServer((req, res) => {
    const text = files[req.url] ?? null;
    const type = text !== null && /\.js$/.test(req.url) ? 'text/javascript' : 'text/html; charset=utf-8';
    res.writeHead(text === null ? status : 200, { 'content-type': type }).end(text ?? missing ?? 'Not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  const url = `http://127.0.0.1:${server.address().port}`;
  const site = await openSite(`${url}/`, { allowLocal: true });
  try {
    const { hits } = await scanApp({ site }, { allowLocal: true, online: false });
    return hits.filter((h) => /^(?:page-lost-on-reload|broken-link|soft-404)$/.test(h.rule)).map((h) => `${h.rule} ${h.url.replace(url, '')}`).sort();
  } finally {
    site.close();
  }
}

test('pages that the server does not know', { timeout: 60_000 }, async () => {
  assert.deepEqual(await rulesOf({ '/': shell('/app.js'), '/app.js': app() }), ['page-lost-on-reload /about', 'page-lost-on-reload /shop']);
  // A link in the page itself: the page is there, so the link is not wrong.
  const start = shell('/app.js').replace('<div id="root"></div>', '<div id="root"><a href="/shop/7">Tea</a><a href="/tea.html">Old page</a></div>');
  assert.deepEqual(await rulesOf({ '/': start, '/app.js': app() }), ['broken-link /', 'page-lost-on-reload /about', 'page-lost-on-reload /shop', 'page-lost-on-reload /shop/7']);
});

test('servers that send the app for every address', { timeout: 60_000 }, async () => {
  const files = { '/': shell('/app.js'), '/app.js': app() };
  assert.deepEqual(await rulesOf(files, { missing: files['/'], status: 200 }), []);
  // GitHub Pages: the answer says 404, and people still see the app.
  assert.deepEqual(await rulesOf(files, { missing: files['/'] }), []);
  assert.deepEqual(await rulesOf(files, { missing: '<script>window.location.replace("/?p=" + location.pathname)</script>' }), []);
  // Without pages of its own, such an answer hides mistakes.
  const [hidden, ...others] = await rulesOf({ '/': shell('/app.js'), '/app.js': 'document.title = "Tea";\n' }, { missing: files['/'], status: 200 });
  assert.match(hidden, /^soft-404 /);
  assert.deepEqual(others, []);
});

test('pages behind a # need no server', { timeout: 60_000 }, async () => {
  assert.deepEqual(await rulesOf({ '/': shell('/app.js'), '/app.js': app('createHashRouter') }), []);
});
