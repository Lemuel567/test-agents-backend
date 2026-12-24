// Which versions a live site shows by itself, and what is said about them.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import check, { readVersions } from '../src/checks/site/versions.js';
import { buildReport } from '../src/engine/report.js';
import { scanApp } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

const LATEST = { jquery: '4.0.0', bootstrap: '5.3.8', angular: '1.8.3', next: '16.1.0' };
const KNOWN = { jquery: [['Runs text as code', '>=1.0.3 <3.5.0', 'medium']], bootstrap: [['Tooltip trouble', '<=3.4.1', 'medium']], next: [['Lets people in', '>=15.0.0 <15.2.3', 'critical']] };
let server;
let services;
let isDown = false;
before(async () => {
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const send = (value, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (isDown) return send('Down', 500);
    if (req.url.endsWith('/advisories/bulk')) return send(Object.fromEntries(Object.entries(KNOWN).filter(([name]) => name in JSON.parse(body)).map(([name, list]) => [name, list.map(([title, range, severity], i) => ({ id: `${name}${i}`, url: `https://github.com/advisories/GHSA-aaaa-bbbb-${name}`, title, severity, vulnerable_versions: range }))])));
    const tags = /^\/-\/package\/([^/]+)\/dist-tags$/.exec(req.url)?.[1];
    return LATEST[tags] ? send({ latest: LATEST[tags] }) : send('Not Found', 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  services = { npm: base, pypi: `${base}/none`, osv: `${base}/none`, osvFiles: `${base}/none` };
});
after(() => server.close());

const page = (path, html, libraries) => ({ url: `https://shop.example${path}`, html, rendered: null, headers: {}, path: [], answer: { cookies: [] }, ...(libraries && { libraries }) });
const siteOf = (pages, headers = {}) => {
  pages[0].headers = headers;
  return { url: 'https://shop.example/', pages, blocked: null, start: pages[0], pictures: {}, notes: [] };
};
async function look(site, { project = null } = {}) {
  const hits = [];
  const notes = [];
  if (!check.applies(site)) return { hits, notes, applies: false };
  await check.run({ site, project, services, now: new Date('2026-12-01'), report: (h) => hits.push(h), note: (text) => notes.push(text) });
  return { hits, notes, applies: true };
}
const brief = (hits) => hits.map((h) => `${h.group} ${new URL(h.url).pathname} ${h.certainty}`).sort();

test('libraries in the addresses of a live page', async () => {
  const { hits, notes } = await look(siteOf([
    page('/', '<script src="https://code.jquery.com/jquery-1.11.1.min.js"></script><script src="/js/bootstrap-3.3.7.min.js"></script><!-- <script src="https://code.jquery.com/jquery-1.0.4.js"></script> -->'),
    page('/about', '<script>document.write(\'<script src="https://code.jquery.com/jquery-3.4.1.min.js"><\\/script>\')</script><p>Use &lt;script src="https://code.jquery.com/jquery-1.2.1.js"&gt;</p>'),
  ]));
  assert.deepEqual(brief(hits), ['Bootstrap 3 / likely', 'page:bootstrap / likely', 'page:jquery / confirmed', 'page:jquery /about confirmed']);
  const jquery = hits.find((h) => h.group === 'page:jquery');
  assert.equal(jquery.title, 'Your pages load jquery 1.11.1 and 3.4.1, which have 1 known security problem');
  assert.match(jquery.fix, /^Change the address so that it loads jquery 3\.5\.0 or later\./);
  assert.match(hits.find((h) => h.group === 'page:bootstrap').fix, /^Replace the file in your app with bootstrap 5\.3\.8, the newest version\./);
  assert.deepEqual(notes, ['On a live site, only the versions that it shows can be looked up. Send the code too to have all packages checked.']);
});

test('the opened page tells more than its addresses do', async () => {
  const html = '<script src="/js/all.js"></script><script src="/js/bootstrap-3.3.7.min.js"></script><script src="https://unpkg.com/jquery@3.3"></script>';
  const { hits } = await look(siteOf([page('/', html, { jquery: '3.3.1', bootstrap: '3.3.7', angular: '1.5.8', next: '15.1.0', moment: 'soon', d3: '' })]));
  assert.deepEqual(brief(hits), ['AngularJS 1 / confirmed', 'Bootstrap 3 / confirmed', 'npm:next / confirmed', 'page:bootstrap / confirmed', 'page:jquery / confirmed']);
  // A framework is updated with the packages, and not in the page.
  const next = hits.find((h) => h.group === 'npm:next');
  assert.equal(next.title, 'next 15.1.0 has 1 known security problem');
  assert.match(next.fix, /npm install next@15\.2\.3/);
  assert.equal(next.severity, 'high');
  // Nothing on the page says where this one comes from.
  const { hits: [hidden] } = await look(siteOf([page('/', '<script src="/js/all.js"></script>', { jquery: '3.3.1' })]));
  assert.equal(hidden.title, 'Your pages load jquery 3.3.1, which has 1 known security problem');
  assert.match(hidden.fix, /^Let the pages load jquery 3\.5\.0 or later\./);
});

test('what WordPress and Drupal bring with them is theirs to update', async () => {
  const wordpress = '<script src="https://shop.example/wp-includes/js/jquery/jquery-1.12.4.min.js"></script>';
  assert.equal((await look(siteOf([page('/', wordpress, { jquery: '1.12.4' })]))).applies, false);
  // A theme can load one of its own.
  const { hits } = await look(siteOf([page('/', `${wordpress}<script src="https://code.jquery.com/jquery-1.11.1.min.js"></script>`, { jquery: '1.11.1' })]));
  assert.deepEqual(brief(hits), ['page:jquery / confirmed']);
});

test('programs on the server that get no more updates', async () => {
  const cases = [
    [{ 'x-powered-by': 'PHP/7.4.33' }, 'PHP 7.4 / likely'],
    [{ server: 'nginx/1.18.0 (Ubuntu)' }, 'nginx 1.18 / potential'], // Ubuntu goes on closing holes in it.
    [{ server: 'Apache/2.2.15 (CentOS)' }, 'Apache HTTP Server 2.2 / potential'],
    [{ server: 'Apache/2.4.62 (Unix) PHP/8.4.1' }, ''],
    [{ server: 'nginx' }, ''],
    [{ server: 'cloudflare', 'x-powered-by': 'Express' }, ''],
  ];
  for (const [headers, expected] of cases) assert.equal(brief((await look(siteOf([page('/', '<p>Hello</p>')], headers))).hits).join(', '), expected, JSON.stringify(headers));
  const { hits: [old] } = await look(siteOf([page('/', '<p>Hello</p>')], { 'x-powered-by': 'PHP/7.4.33' }));
  assert.match(old.fix, /hosting company/);
  assert.equal(old.note, 'x-powered-by: PHP/7.4.33');
  const { hits: [drupal] } = await look(siteOf([page('/', '<meta name="Generator" content="Drupal 7 (http://drupal.org)">')]));
  assert.equal(drupal.group, 'Drupal 7');
  assert.match(drupal.fix, /Make a copy of its files and its data first\. Test the app afterwards\.$/);
});

test('a live site alone gives no score for its packages', async () => {
  const site = () => ({ ...siteOf([page('/', '<script src="https://unpkg.com/vue@3.5.0"></script>')]), visitor: { async visit() { throw new Error('closed'); }, async open() { throw new Error('closed'); } } });
  const skip = ['site-connection', 'site-headers', 'site-browser', 'site-pages', 'site-links', 'site-speed'].map((id) => ({ id, why: 'Not part of this test' }));
  const live = buildReport({ name: 'shop', site: site(), ...await scanApp({ site: site() }, { services, skip }) });
  const field = live.fields.find((f) => f.id === 'dependencies');
  assert.deepEqual([field.score, field.status], [null, 'partial']);
  assert.match(field.why, /Send the code too/);
  isDown = true;
  try {
    const { runs } = await scanApp({ site: siteOf([page('/', '<script src="https://code.jquery.com/jquery-1.11.1.min.js"></script>')]) }, { services, skip });
    const run = runs.find((r) => r.id === 'site-versions');
    assert.deepEqual([run.status, run.why], ['failed', 'The npm registry could not be reached, so the libraries on the live pages were not looked up.']);
  } finally {
    isDown = false;
  }
});

test('the same library in the code and on the live site is one finding', async () => {
  const project = makeProject({ 'index.html': '<script src="https://code.jquery.com/jquery-1.11.1.min.js"></script>' }, { pkg: null });
  const site = siteOf([page('/', '<script src="https://code.jquery.com/jquery-1.11.1.min.js"></script>')]);
  const skip = ['site-connection', 'site-headers', 'site-browser', 'site-pages', 'site-links', 'site-speed'].map((id) => ({ id, why: 'Not part of this test' }));
  const report = buildReport({ name: 'shop', project, site, ...await scanApp({ project, site }, { services, skip }) });
  const [finding, ...others] = report.findings.filter((f) => f.rule === 'vulnerable-package');
  assert.equal(others.length, 0);
  assert.deepEqual(finding.places.map((p) => p.file ?? p.url), ['index.html', 'https://shop.example/']);
  assert.notEqual(report.fields.find((f) => f.id === 'dependencies').score, null);
});

test('reads versions in the page without breaking on odd pages', () => {
  const before = [globalThis.window, globalThis.document];
  const read = (window, found = {}) => {
    globalThis.window = window;
    globalThis.document = { querySelector: (s) => found[s] ?? null };
    return readVersions();
  };
  try {
    assert.deepEqual(read({}), {});
    const jQuery = Object.assign(() => {}, { fn: { jquery: '1.12.4', tooltip: { Constructor: { VERSION: '3.3.7' } }, dataTable: { version: '1.10.16' } }, ui: { version: '1.12.1' } });
    assert.deepEqual(read({ jQuery, _: { VERSION: '4.17.4', runInContext() {} }, angular: { version: { full: '1.5.8' } }, moment: { version: '2.18.1' } }), { jquery: '1.12.4', 'jquery-ui': '1.12.1', 'datatables.net': '1.10.16', bootstrap: '3.3.7', angular: '1.5.8', lodash: '4.17.4', moment: '2.18.1' });
    assert.deepEqual(read({ _: { VERSION: '1.8.3' }, bootstrap: { Tooltip: { VERSION: '5.1.0' } }, next: { version: '15.1.0' } }, { '[ng-version]': { getAttribute: () => '17.3.0' }, '[data-v-app]': { __vue_app__: { version: '3.2.0' } } }), { bootstrap: '5.1.0', '@angular/core': '17.3.0', vue: '3.2.0', next: '15.1.0', underscore: '1.8.3' });
    // Names that mean something else on this page
    assert.deepEqual(read({ _: 5, Chart: { version: 3 }, d3: null, L: { version: { a: 1 } }, get moment() { throw new Error('no'); } }), {});
  } finally {
    [globalThis.window, globalThis.document] = before;
    for (const name of ['window', 'document']) if (globalThis[name] === undefined) delete globalThis[name];
  }
});
