// Missing pictures and versions for developers on live sites. Small made-up sites, which only run on this computer.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, test } from 'node:test';
import { buildReport } from '../src/engine/report.js';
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

// files: path → text. isApp: whatever is missing gets the start page. noHead: a server that only knows GET
async function serve(files, { isApp = false, noHead = false } = {}) {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    if (noHead && req.method === 'HEAD') return void res.writeHead(405).end();
    const text = files[req.url] ?? (isApp ? files['/'] : null);
    const type = files[req.url] === undefined ? 'text/html' : /\.js$/.test(req.url) ? 'text/javascript' : /\.css$/.test(req.url) ? 'text/css' : /\.png$/.test(req.url) ? 'image/png' : 'text/html; charset=utf-8';
    return void res.writeHead(text === null ? 404 : 200, { 'content-type': type }).end(text ?? 'Not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return { url: `http://127.0.0.1:${server.address().port}/`, seen };
}
const page = (body, head = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Corner shop</title><link rel="icon" href="/icon.png">${head}</head><body><h1>Tea</h1>${body}</body></html>`;

async function check(url) {
  const site = await openSite(url, { allowLocal: true });
  try {
    const result = await scanApp({ site }, { allowLocal: true, online: false });
    const report = buildReport({ name: site.host, site, ...result });
    const places = (rule) => (report.findings.find((f) => f.rule === rule)?.places ?? []).map((p) => `${p.certainty} ${p.url.slice(url.length)}: ${p.note}`).sort();
    return { report, places };
  } finally {
    site.close();
  }
}

const files = {
  '/': page('<img alt="Tea" src="/img/tea.png"><img alt="Cup" src="img/cup.png"><a href="/about">About us</a><a href="/team">Team</a>', '<link rel="stylesheet" href="/css/site.css"><script src="/app.js" defer></script>'),
  '/about': page('<img alt="Us" src="img/us.png"><video controls poster="/img/shop.png" src="/shop.mp4"></video>'),
  '/team': page('<div style="background-image: url(\'/img/team.png\')">Our team</div><img alt="Elsewhere" src="https://pictures.example/a.png">'),
  '/css/site.css': '.top { background: url("../img/top.png") }\n.low { background: url(../img/tea.png) }\n',
  '/app.js': 'const teas = [{ name: "Green", image: "/img/green.png" }, { name: "Black", image: "/img/tea.png" }];\nshow(teas, base + "/img/later.png", `${base}/img/later.png`);\nlink.download = "/img/list.png";\n',
  '/icon.png': 'x',
  '/img/tea.png': 'x',
};
const MISSING = [
  'confirmed img/cup.png: Answer 404, shown on /',
  'confirmed img/shop.png: Answer 404, shown on /about',
  'confirmed img/team.png: Answer 404, shown on /team',
  'confirmed img/us.png: Answer 404, shown on /about',
  'likely img/green.png: Answer 404, named in app.js',
  'likely img/top.png: Answer 404, named in site.css',
];

test('missing pictures are found on every page, in the styles and in the scripts', { timeout: 60_000 }, async () => {
  const { url, seen } = await serve(files);
  const { places } = await check(url);
  assert.deepEqual(places('missing-image'), MISSING);
  assert.ok(!seen.some((s) => /later|list|pictures\.example/.test(s)), seen.join('\n'));
  assert.ok(!seen.includes('GET /img/tea.png') || seen.filter((s) => s === 'GET /img/tea.png').length <= 1, 'Pictures are asked for, not downloaded.');
});

test('a site that shows its start page instead of a missing picture', { timeout: 60_000 }, async () => {
  const { places } = await check((await serve(files, { isApp: true })).url);
  assert.deepEqual(places('missing-image'), MISSING.map((m) => m.replace('Answer 404', 'A web page comes instead')));
});

test('a server that only answers ordinary questions', { timeout: 60_000 }, async () => {
  const { places } = await check((await serve(files, { noHead: true })).url);
  assert.deepEqual(places('missing-image'), MISSING);
});

test('a server for developers that everybody can reach', { timeout: 60_000 }, async () => {
  const bundle = 'self["webpackHotUpdateshop"] = function () {};\nconst name = "./node_modules/react-dom/cjs/react-dom-client.development.js";\n';
  const { places } = await check((await serve({ '/': page('<div id="root"></div>', '<script defer src="/static/js/bundle.js"></script>'), '/icon.png': 'x', '/static/js/bundle.js': bundle })).url);
  assert.deepEqual(places('development-build'), ['confirmed static/js/bundle.js: This script comes from a server for developers, not from the finished site']);
  const vite = await check((await serve({ '/': page('<div id="root"></div>', '<script type="module" src="/@vite/client"></script>'), '/icon.png': 'x', '/@vite/client': 'export {};' })).url);
  assert.equal(vite.places('development-build').length, 1);
  const fine = await check((await serve({ '/': page('<div id="root"></div>', '<script defer src="/static/js/main.js"></script>'), '/icon.png': 'x', '/static/js/main.js': 'document.title = "Tea";\n' })).url);
  assert.deepEqual(fine.places('development-build'), []);
});
