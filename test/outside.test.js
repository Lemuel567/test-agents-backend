// What a live site hands to every visitor: pages, scripts, styles and source maps. Small made-up sites, which only run on this computer.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, test } from 'node:test';
import siteCode from '../src/checks/site/code.js';
import { readOutside } from '../src/engine/outside.js';
import { buildReport } from '../src/engine/report.js';
import { scanApp } from '../src/engine/scan.js';
import { openSite } from '../src/engine/site.js';
import { toMarkdown } from '../src/report/markdown.js';
import { makeProject } from './helpers.js';

process.env.SENTINEL_BROWSER = '/there/is/no/browser'; // The browser has its own tests.
const servers = [];
after(() => {
  delete process.env.SENTINEL_BROWSER;
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
});

// files: path → text. What is missing gets the start page when `isApp`, as many hosts do it, and else an error.
async function serve(files, { isApp = true } = {}) {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url);
    const text = files[req.url] ?? (isApp ? files['/'] : null);
    const type = /\.js$/.test(req.url) && files[req.url] ? 'text/javascript' : /\.css$/.test(req.url) ? 'text/css' : /\.map$/.test(req.url) ? 'application/json' : 'text/html; charset=utf-8';
    res.writeHead(text === null ? 404 : 200, { 'content-type': type }).end(text ?? 'Not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return { url: `http://127.0.0.1:${server.address().port}/`, seen };
}

const page = (body, head = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Corner shop</title>${head}</head><body>${body}</body></html>`;
const library = `function L(){return j.jsx("div",{className:"Toastify__toast",children:"Close"})}${Array.from({ length: 60 }, (_, i) => `function u${i}(e){return e*${i}}`).join('')}`;
const app = `function Top(){return j.jsxs("nav",{className:"top",children:[j.jsx("a",{href:"#",children:"Offers"}),j.jsx("a",{href:"/cart",children:"Cart"})]})}`
  + 'function Cart(){const[a,b]=v.useState([]);v.useEffect(()=>{fetch("http://localhost:5000/api/orders").then(e=>e.json()).then(b)},[]);return j.jsxs("div",{className:"cart",children:[j.jsx("h2",{children:"Your cart"}),j.jsx("button",{className:"buy",children:"Checkout"}),j.jsx("p",{children:"Lorem ipsum dolor sit amet, consectetur adipiscing elit."})]})}';
const packed = `(function(){${library}${app}})();`;
const shell = page('<div id="root"></div>', '<script type="module" src="/assets/index-1a.js"></script><link rel="stylesheet" href="/assets/index-2b.css"><script src="https://cdn.example/other.js"></script>');

async function check(url, given = {}) {
  const site = await openSite(url, { allowLocal: true });
  try {
    const result = await scanApp({ site, ...given }, { allowLocal: true, online: false });
    return { site, ...result, report: buildReport({ name: site.host, site, ...given, ...result }) };
  } finally {
    site.close();
  }
}
const rulesIn = (report) => report.findings.map((f) => f.rule);

test('a site that builds its pages with JavaScript is read in its scripts', { timeout: 60_000 }, async () => {
  const { url, seen } = await serve({ '/': shell, '/assets/index-1a.js': packed, '/assets/index-2b.css': `.top{color:#222}${'.a{color:red}'.repeat(60)}` });
  const { report } = await check(url);
  const rules = rulesIn(report);
  for (const rule of ['dead-button', 'dead-link', 'placeholder-text', 'hardcoded-localhost', 'fetch-no-status-check']) assert.ok(rules.includes(rule), `${rule} is missing in ${rules.join(', ')}`);
  for (const rule of ['undefined-name', 'old-var', 'unused-code', 'huge-file', 'code-from-text']) assert.ok(!rules.includes(rule), `${rule} says nothing about a packed script`);
  const [place] = report.findings.find((f) => f.rule === 'dead-button').places;
  assert.equal(place.url, `${url}assets/index-1a.js`);
  assert.equal(place.file, undefined);
  assert.equal(place.line, undefined, 'The line in the readable copy is not the line in the script.');
  assert.match(place.note, /"Checkout"/);
  assert.match(place.code.lines.join('\n'), /<button className="buy">Checkout<\/button>/);
  assert.ok(!seen.some((s) => /other\.js/.test(s)));
  assert.deepEqual({ ...report.app.site.read, lines: 0, requests: 0 }, { scripts: 1, styles: 1, sources: 0, lines: 0, requests: 0 });
  assert.match(toMarkdown(report), /dead-button|Checkout/);
  assert.ok(report.notes.some((n) => /build tool packed the scripts/.test(n)));
});

test('with a source map, the original files are read', { timeout: 60_000 }, async () => {
  const source = 'import { useState } from "react";\n\nexport default function Cart() {\n  const [open, setOpen] = useState(false);\n  return (\n    <div>\n      <h2 onClick={() => setOpen(!open)}>Your cart</h2>\n      <button>Checkout</button>\n    </div>\n  );\n}\n';
  const map = JSON.stringify({ version: 3, sources: ['../../src/Cart.jsx', '../../node_modules/react/index.js'], sourcesContent: [source, 'module.exports = {};'] });
  const { url } = await serve({ '/': shell, '/assets/index-1a.js': `${packed}\n//# sourceMappingURL=index-1a.js.map`, '/assets/index-1a.js.map': map });
  const { report } = await check(url);
  const [place] = report.findings.find((f) => f.rule === 'dead-button').places;
  assert.deepEqual([place.file, place.line, place.url], ['src/Cart.jsx', 8, undefined]);
  const open = report.findings.find((f) => f.rule === 'public-source-maps');
  assert.equal(open.places[0].url, `${url}assets/index-1a.js.map`);
  assert.match(open.places[0].note, /It holds 1 original file, such as src\/Cart\.jsx/);
  assert.equal(report.app.site.read.sources, 1);
});

test('a key in a packed script is found, and never shown', { timeout: 60_000 }, async () => {
  const key = ['sk', 'live', 'hunting4trees8Zq2Lw9Xc7Vb'].join('_');
  const files = { '/': shell, '/assets/index-1a.js': `${packed}const pay={secret:"${key}"};` };
  const { url } = await serve(files);
  const alone = await check(url);
  assert.ok(rulesIn(alone.report).includes('leaked-key'), rulesIn(alone.report).join(', '));
  assert.ok(!JSON.stringify(alone.report).includes(key));
  // Together with the code: only what was put in while the app was built, and nothing that the code already shows.
  const project = makeProject({ 'src/Cart.jsx': 'export default () => <button onClick={pay}>Checkout</button>;\n' });
  const both = await check(url, { project });
  const live = both.hits.filter((h) => h.check === 'site-code').map((h) => h.rule);
  assert.deepEqual([...new Set(live)].sort(), ['hardcoded-localhost', 'leaked-key']);
  assert.ok(!JSON.stringify(both.report).includes(key));
});

test('scripts and pages that people wrote themselves', { timeout: 60_000 }, async () => {
  const own = 'const form = document.querySelector("#news");\nform.addEventListener("submit", (event) => {\n  event.preventDefault();\n  form.reset();\n});\ndocument.querySelector("#out").innerHTML = location.hash.slice(1);\n';
  const menu = '<header><nav><a href="/">Start</a><a href="/prices">Prices</a></nav></header>';
  const { url } = await serve({
    '/': page(`${menu}<main><h1>Corner shop</h1><p>Bread, milk and fruit from the farms around us.</p><form id="news"><label>Email <input type="email" name="email" autocomplete="email"></label><button>Join</button></form><p id="out"></p><button id="more">Show more</button></main>`, '<script src="/js/shop.js" defer></script>'),
    '/prices': page(`${menu}<main><h1>Prices</h1><p>Bread costs 3, milk costs 2 and fruit depends on the season.</p></main>`), '/js/shop.js': own,
  }, { isApp: false });
  const { report, site } = await check(url);
  const places = (rule) => report.findings.find((f) => f.rule === rule)?.places.map((p) => [p.url?.replace(url, '/'), p.line]);
  assert.deepEqual(places('xss-from-input'), [['/js/shop.js', 6]], rulesIn(report).join(', '));
  assert.deepEqual(places('dead-form'), [['/', 1]]);
  assert.deepEqual(places('dead-button'), [['/', 1]]);
  assert.equal(report.findings.find((f) => f.rule === 'no-privacy-page')?.total ?? 1, 1);
  assert.equal(site.pages.length, 2);
});

test('says that pages behind a sign-in were not seen', { timeout: 60_000 }, async () => {
  const about = async (files) => (await check((await serve(files)).url)).report;
  const plain = await about({ '/': page('<main><h1>Corner shop</h1><form action="/login" method="post"><label>Password <input type="password" name="password" autocomplete="current-password"></label><button>Sign in</button></form></main>') });
  assert.ok(plain.notes.some((n) => /never signs in, so it did not see the pages behind it/.test(n)), plain.notes.join('\n'));
  assert.equal(plain.coverage.find((c) => c.id === 'site-pages').status, 'partial');
  const built = await about({ '/': shell, '/assets/index-1a.js': packed.replace('j.jsx("h2",{children:"Your cart"})', 'j.jsx("input",{type:"password","aria-label":"Password"})') });
  assert.ok(built.notes.some((n) => /never signs in, so it only read their code in the scripts/.test(n)), built.notes.join('\n'));
  assert.ok(!(await about({ '/': shell, '/assets/index-1a.js': packed })).notes.some((n) => /signs in/.test(n)));
});

test('a site that never ends is left after a while', { timeout: 60_000 }, async () => {
  const files = {};
  for (let i = 0; i < 60; i++) files[`/p/${i}`] = page(`<main><h1>Page ${i}</h1><p>Bread number ${i} and a long story about it.</p>${Array.from({ length: 60 }, (_, n) => `<a href="/p/${n}">Bread ${n}</a>`).join(' ')}</main>`);
  files['/'] = files['/p/0'];
  const { url, seen } = await serve(files, { isApp: false });
  const site = await openSite(url, { allowLocal: true });
  site.visitor.open = ((open) => (address, options) => open.call(site.visitor, address, { ...options, isFile: true }))(site.visitor.open); // Faster, for this test
  const outside = await readOutside(site);
  site.close();
  assert.equal(site.pages.length, 30);
  assert.ok(seen.length < 45, `${seen.length} requests`);
  assert.equal(outside.project.files.filter((f) => f.isLive).length, 30);
});

test('what is wrong with every page is one flaw, and pages need names of their own', { timeout: 60_000 }, async () => {
  const menu = '<header><nav><a href="/">Start</a><a href="/a">Bread</a><a href="/b">Milk</a><a href="#">Offers</a></nav></header>';
  const files = Object.fromEntries(['/', '/a', '/b'].map((path, i) => [path, page(`${menu}<main><h1>Page ${i}</h1><p>Bread, milk and fruit from the farms around us, number ${i}.</p></main>`)]));
  files['/b'] = page(menu.replace(/<\/?header>/g, ''));
  const { url } = await serve(files, { isApp: false });
  const { report } = await check(url);
  const found = (rule) => report.findings.find((f) => f.rule === rule);
  assert.deepEqual([found('dead-link').total, /It is on 3 pages$/.test(found('dead-link').places[0].note)], [1, true], found('dead-link').places[0].note);
  assert.match(found('same-title').places[0].note, /^3 pages have the same title: "Corner shop"/);
  assert.equal(found('empty-page').places[0].url, `${url}b`);
});

test('a key of Firebase is meant to be public, and its settings alone count no visitors', { timeout: 60_000 }, async () => {
  const settings = `const f={apiKey:"${['AIza', 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'].join('')}",authDomain:"shop.firebaseapp.com",measurementId:"G-ABCDEF1234"};`;
  const rules = async (extra) => {
    const { url } = await serve({ '/': shell, '/assets/index-1a.js': `${packed}${settings}${extra}` });
    return rulesIn((await check(url)).report);
  };
  const quiet = await rules('');
  for (const rule of ['browser-api-key', 'leaked-key', 'hardcoded-secret', 'trackers']) assert.ok(!quiet.includes(rule), rule);
  assert.ok((await rules('const g=getAnalytics(f);')).includes('trackers'));
});

test('says when there is nothing to read', () => {
  assert.equal(siteCode.applies({ start: { html: '' } }), false);
  assert.equal(siteCode.applies({ start: { html: '<p>Hi</p>' } }), true);
});

test('what a visitor sees on a live page: pale text, menus for mice, fields that lose digits, parts of Bootstrap without their script', { timeout: 60_000 }, async () => {
  const boot = '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/dist/css/bootstrap.min.css">';
  const styles = '<style>.note { color: #aaa; background: #fff; }\n.list { display: none; }\n.menu:hover .list { display: block; }\n.box { width: 900px; }</style>';
  const body = (more) => `<header><div class="menu"><span>Bread</span><div class="list"><a href="/a">Rye</a> <a href="/b">Wheat</a></div></div></header><main class="box"><h1>Bread</h1><h2></h2><p class="note">Fresh every day.</p><p>Our prices: <a href="/a">click here</a>.</p>${more}</main>`;
  const menu = '<button type="button" data-bs-toggle="collapse" data-bs-target="#more" aria-label="More">+</button><div class="collapse" id="more">All about bread</div>';
  const form = '<form action="/send" method="post"><label>Phone <input type="number" name="phone" autocomplete="tel"></label><button>Send</button></form>';
  const wanted = ['low-contrast', 'click-no-keyboard', 'mobile-overflow', 'library-missing', 'number-loses-digits', 'empty-heading', 'vague-link'];
  const bad = await serve({ '/': page(body(menu + form), boot + styles) });
  const found = rulesIn((await check(bad.url)).report);
  for (const rule of wanted) assert.ok(found.includes(rule), `${rule} is missing in ${found.join(', ')}`);

  const good = await serve({ '/': page(body(menu + form).replace('type="number"', 'type="tel"').replace('<h2></h2>', '<h2>Today</h2>').replace('Our prices: <a href="/a">click here</a>', 'See <a href="/a">our prices</a>'),
    `${boot}<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/dist/js/bootstrap.bundle.min.js"></script>${styles.replace('#aaa', '#444').replace('.menu:hover .list {', '.menu:hover .list, .menu:focus-within .list {').replace('width: 900px', 'max-width: 900px')}`) });
  const rest = rulesIn((await check(good.url)).report);
  for (const rule of wanted) assert.ok(!rest.includes(rule), `${rule} is wrong here`);
});

test('a packed app: settings that were missing when it was built, one title for all pages, questions without an answer', { timeout: 60_000 }, async () => {
  const routes = 'function R(){return j.jsxs(Rs,{children:[j.jsx(Re,{path:"/",element:j.jsx(A,{})}),j.jsx(Re,{path:"/cart",element:j.jsx(B,{})}),j.jsx(Re,{path:"/about",element:j.jsx(C,{})})]})}';
  const env = '{BASE_URL:"/",DEV:!1,MODE:"production",PROD:!0,SSR:!1,VITE_NAME:"Shop"}';
  const quiz = (right) => `const q=[{question:"Which bread is dark?",options:["Rye","Wheat"],answer:"${right}"},{question:"And which is light?",options:["Rye","Wheat"],answer:"Wheat"}];`;
  const look = (text) => `function P(){return j.jsx("p",{className:"bg-white ${text} p-4",children:"Fresh every day"})}`;
  const css = `/*! tailwindcss v4.1.0 | MIT License */${'.p-4{padding:1rem}'.repeat(40)}`;
  const make = (code) => serve({ '/': shell, '/assets/index-1a.js': `${packed}${code}`, '/assets/index-2b.css': css });
  const bad = await make(`${routes}${quiz('Ryee')}${look('text-gray-300')}fetch(${env}.VITE_API_URL+"/api");`);
  const { report } = await check(bad.url);
  const wanted = ['setting-not-in-browser', 'same-title', 'answer-not-in-options', 'low-contrast'];
  for (const rule of wanted) assert.ok(rulesIn(report).includes(rule), `${rule} is missing in ${rulesIn(report).join(', ')}`);

  const good = await make(`${routes}${quiz('Rye')}${look('text-gray-700')}fetch((${env}.VITE_API_URL||"")+"/api/"+${env}.VITE_NAME);function T(t){document.title=t+" – Shop"}T("Cart");`);
  const rest = rulesIn((await check(good.url)).report);
  for (const rule of wanted) assert.ok(!rest.includes(rule), `${rule} is wrong here`);

  // The other traces that a missing setting leaves
  const others = ['fetch("undefined/api/orders");', 'fetch(`undefined/api/orders/${u1(2)}`);', 'j.get({NODE_ENV:"production",PUBLIC_URL:"",FAST_REFRESH:!0}.REACT_APP_API+"/orders");', 'fetch(void 0+"/api/orders");', 'fetch(p.env.NEXT_PUBLIC_API_URL+"/orders");'];
  for (const code of others) {
    const project = await outsideOf(code);
    assert.ok(project.includes('setting-not-in-browser'), code);
  }
  for (const code of ['fetch("/undefined/api");', 'j.get(({NODE_ENV:"production",PUBLIC_URL:""}.REACT_APP_API||"/api")+"/orders");', 'if(p.env.NEXT_PUBLIC_DEBUG)alert("Debugging is switched on");']) assert.ok(!(await outsideOf(code)).includes('setting-not-in-browser'), code);
});

// The rules that a packed script breaks, without the pages around it
async function outsideOf(code) {
  const { readable } = await import('../src/engine/readable/index.js');
  const { default: js } = await import('../src/checks/js/index.js');
  const { Project } = await import('../src/engine/project.js');
  const project = new Project({ name: 'shop', origin: 'site', texts: [{ path: 'a.js', text: readable(`${packed}${code}`).text, url: 'http://localhost/a.js', isBuilt: true }], incomplete: true });
  const rules = [];
  await js.run({ project, report: (h) => rules.push(h.rule), note() {}, cannot() {}, progress: async () => {} });
  return rules;
}
