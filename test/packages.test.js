import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import lists from '../src/checks/packages/lists.js';
import problems from '../src/checks/packages/problems.js';
import { otherPackages } from '../src/checks/packages/others.js';
import { pythonPackages } from '../src/checks/packages/python.js';
import { npmPackages } from '../src/checks/packages/read.js';
import { buildReport } from '../src/engine/report.js';
import { scanApp } from '../src/engine/scan.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

// A local stand-in for the npm registry, PyPI and the OSV database, so that no test needs the internet.
const NPM = {
  'left-lib': { versions: { '1.0.0': { version: '1.0.0', deprecated: 'use right-lib' } }, 'dist-tags': { latest: '3.1.0' } },
  'fine-lib': { versions: { '2.0.0': { version: '2.0.0' } }, 'dist-tags': { latest: '2.0.0' } },
  'strict-lib': { versions: { '1.0.0': { version: '1.0.0', license: 'AGPL-3.0-only' } }, 'dist-tags': { latest: '1.0.0' } },
  '@fancyapps/fancybox': { versions: { '3.5.7': { version: '3.5.7', license: 'GPL-3.0' } }, 'dist-tags': { latest: '3.5.7' } },
  'famous-lib': { versions: { '1.4.0': { version: '1.4.0' }, '1.5.0': { version: '1.5.0' } }, 'dist-tags': { latest: '1.5.0' } },
  'mac-lib': { versions: { '1.2.9': { version: '1.2.9', os: ['darwin'] }, '2.3.3': { version: '2.3.3' } }, 'dist-tags': { latest: '2.3.3' } },
  'famos-lib': { versions: { '1.0.0': { version: '1.0.0' } }, 'dist-tags': { latest: '0.0.2-security' } },
  'moved-lib': { versions: { '1.0.0': { version: '1.0.0' }, '1.4.0': { version: '1.4.0' }, '2.0.0': { version: '2.0.0' } }, 'dist-tags': { latest: '2.0.0' } },
};
const RECORDS = {
  'GHSA-aaaa-bbbb-cccc': { id: 'GHSA-aaaa-bbbb-cccc', aliases: ['CVE-2024-1'], summary: 'Pictures can be read by anyone', severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }], database_specific: { severity: 'CRITICAL' }, affected: [{ package: { name: 'acme/photos' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '2.4.1' }] }] }] },
  'PYSEC-2024-1': { id: 'PYSEC-2024-1', aliases: ['CVE-2024-1', 'GHSA-aaaa-bbbb-cccc'], details: 'The same problem under another name. More text.' },
};
let server;
let services;
let asked;
let broken = null; // The addresses that do not answer

before(async () => {
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    asked.push({ path: req.url, body: body ? JSON.parse(body) : null, agent: req.headers['user-agent'] });
    const send = (value, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (broken?.test(req.url)) return send({}, 503);
    if (req.url === '/npm/-/npm/v1/security/advisories/bulk') {
      const sent = JSON.parse(body);
      const answer = {};
      if (sent['left-lib']) answer['left-lib'] = [{ id: 1, url: 'https://github.com/advisories/GHSA-1111-2222-3333', title: 'Runs any text\u202e as code', severity: 'critical', vulnerable_versions: '<1.2.0', cvss: { score: 9.8, vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' } }];
      if (sent['deep-lib']) answer['deep-lib'] = [{ id: 2, url: 'https://evil.example/x', title: 'Slow pattern', severity: 'high', vulnerable_versions: '>=1.0.0 <1.5.0', cvss: { score: 0, vectorString: null } }];
      if (sent['moved-lib']) answer['moved-lib'] = [{ id: 3, url: 'https://github.com/advisories/GHSA-4444-5555-6666', title: 'Old trouble', severity: 'high', vulnerable_versions: '<1.3.0', cvss: { score: 7.5, vectorString: null } }];
      const harmful = (name, range) => sent[name] && (answer[name] = [{ id: name, url: 'https://github.com/advisories/GHSA-7777-8888-9999', title: `Malware in ${name}`, severity: 'critical', vulnerable_versions: range, cwe: ['CWE-506'], cvss: { score: 0, vectorString: null } }]);
      harmful('famous-lib', '=1.4.0');
      harmful('mac-lib', '>=1.0.0 <1.2.11');
      harmful('famos-lib', '<=1.0.1');
      harmful('gone-lib', '>=0');
      return send(answer);
    }
    if (req.url.startsWith('/npm/')) {
      const [, tags, name, version] = /^\/npm\/(-\/package\/)?([^/]+)(?:\/([^/]+))?$/.exec(req.url) ?? [];
      const record = NPM[decodeURIComponent(name ?? '')];
      const answer = tags ? record?.['dist-tags'] : version ? record?.versions[version] : record;
      return answer ? send(answer) : send('Not Found', 404);
    }
    if (req.url === '/pypi/pypi/flask/0.12/json') return send({ info: { version: '0.12' }, vulnerabilities: [{ id: 'PYSEC-2024-1', aliases: ['CVE-2024-1'], fixed_in: ['1.0'], details: 'Text' }, { id: 'GHSA-aaaa-bbbb-cccc', aliases: ['CVE-2024-1'], fixed_in: ['1.0'], details: 'Text' }] });
    if (req.url === '/pypi/pypi/flask/json') return send({ info: { version: '3.1.0', classifiers: [] } });
    if (/^\/pypi\/pypi\/(readpdf\/1\.0\/|readpdf\/)json$/.test(req.url)) return send({ info: { version: '1.0', license: 'Dual Licensed - GNU AFFERO GPL 3.0 or a Commercial License', classifiers: [] }, vulnerabilities: [] });
    if (req.url.startsWith('/pypi/')) return send({}, 404);
    if (req.url === '/osv/v1/querybatch') return send({ results: JSON.parse(body).queries.map((q) => (q.package.name === 'acme/photos' ? { vulns: [{ id: 'GHSA-aaaa-bbbb-cccc' }, { id: 'PYSEC-2024-1' }] } : {})) });
    const id = /^\/files\/[^/]+\/([\w-]+)\.json$/.exec(req.url)?.[1];
    return RECORDS[id] ? send(RECORDS[id]) : send({}, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  services = { npm: `${base}/npm`, pypi: `${base}/pypi`, osv: `${base}/osv`, osvFiles: `${base}/files` };
});
after(() => server.close());

async function lookUp(files, options = {}) {
  asked = [];
  const notes = [];
  const hits = await runCheck(problems, makeProject(files, { pkg: null, ...options }), { services, note: (text, how) => notes.push({ text, ...how }), cannot: (text) => notes.push({ text, failed: true }) });
  return { hits, notes };
}

const LOCK = JSON.stringify({
  name: 'app', lockfileVersion: 3,
  packages: {
    '': { dependencies: { 'left-lib': '^1.0.0', 'fine-lib': '^2.0.0' } },
    'node_modules/left-lib': { version: '1.0.0', dependencies: { 'deep-lib': '^1.0.0' } },
    'node_modules/fine-lib': { version: '2.0.0' },
    'node_modules/deep-lib': { version: '1.1.0' },
  },
}, null, 2);

test('npm: one finding for each listed package, with what it brings in', async () => {
  const { hits, notes } = await lookUp({ 'package.json': '{\n  "name": "app",\n  "dependencies": {\n    "left-lib": "^1.0.0",\n    "fine-lib": "^2.0.0"\n  }\n}', 'package-lock.json': LOCK });
  assert.deepEqual(rulesOf(hits), ['deprecated-package', 'outdated-package', 'vulnerable-package']);
  const found = hits.filter((h) => h.rule === 'vulnerable-package');
  assert.deepEqual(found.map((h) => [h.group, h.file, h.line]), [['npm:left-lib', 'package.json', 4], ['npm:left-lib', 'package-lock.json', 20]]);
  assert.equal(found[0].title, 'left-lib 1.0.0 has 2 known security problems (counting the packages it brings in)');
  assert.equal(found[0].severity, 'high');
  assert.equal(found[0].score, 9.8);
  assert.match(found[0].fix, /^Update left-lib to 1\.2\.0 or later: npm install left-lib@1\.2\.0\. Run "npm audit fix"/);
  assert.deepEqual(found[0].links, [{ title: 'GHSA-1111-2222-3333', url: 'https://github.com/advisories/GHSA-1111-2222-3333' }]);
  assert.match(found[0].note, /Runs any text as code/);
  assert.deepEqual(notes, []);
});

test('npm: only names and versions are sent', async () => {
  await lookUp({ 'package.json': '{"name":"secret-project","description":"hidden words","dependencies":{"left-lib":"^1.0.0"}}', 'src/a.js': 'const hidden = 1;' });
  assert.deepEqual(asked.find((a) => a.body).body, { 'left-lib': ['1.0.0'] });
  assert.ok(!JSON.stringify(asked).match(/secret-project|hidden/));
  assert.ok(asked.every((a) => a.agent === 'sentinel-checker'));
});

test('npm: without a lock file, the newest version that the list allows is looked up', async () => {
  const { hits, notes } = await lookUp({ 'package.json': '{"dependencies":{"moved-lib":"^1.0.0"}}' });
  assert.deepEqual(asked.find((a) => a.body).body, { 'moved-lib': ['1.4.0'] });
  assert.ok(!rulesOf(hits).includes('vulnerable-package'));
  assert.match(notes.map((n) => n.text).join(' '), /no lock file, so the newest version that your list allows was looked up/);
  assert.equal(asked.filter((a) => a.path === '/npm/moved-lib').length, 1); // The whole record is only needed for a range.
  const old = await lookUp({ 'package.json': '{"dependencies":{"moved-lib":"1.0.0"}}' });
  assert.ok(!asked.some((a) => a.path === '/npm/moved-lib'));
  assert.ok(rulesOf(old.hits).includes('vulnerable-package'));
});

test('npm: a package that does not exist is reported, a private one is only noted', async () => {
  const { hits, notes } = await lookUp({ 'package.json': '{"dependencies":{"fine-lib":"2.0.0","made-up-lib":"1.0.0","@acme/ui":"1.0.0"}}' });
  assert.deepEqual(hits.filter((h) => h.rule === 'package-not-found').map((h) => h.group), ['made-up-lib']);
  assert.match(notes[0].text, /@acme\/ui is not on the public npm registry/);
});

test('Python: the same problem under two names counts once', async () => {
  const { hits } = await lookUp({ 'requirements.txt': 'flask==0.12\nmade-up-thing\n' });
  assert.deepEqual(rulesOf(hits), ['outdated-package', 'package-not-found', 'vulnerable-package']);
  const found = hits.find((h) => h.rule === 'vulnerable-package');
  assert.equal(found.title, 'flask 0.12 has 1 known security problem');
  assert.match(found.fix, /pip install "flask>=1\.0"/);
});

test('other languages go through the OSV database', async () => {
  const { hits } = await lookUp({ 'composer.lock': JSON.stringify({ packages: [{ name: 'acme/photos', version: 'v2.0.0' }, { name: 'acme/fine', version: '1.0.0' }] }, null, 2) });
  assert.deepEqual(asked[0].body.queries[0], { package: { name: 'acme/photos', ecosystem: 'Packagist' }, version: '2.0.0' });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].title, 'acme/photos 2.0.0 has 1 known security problem');
  assert.match(hits[0].fix, /composer require acme\/photos:\^2\.4\.1/);
});

test('a service that is down is reported, not hidden', async () => {
  const files = { 'package.json': '{"dependencies":{"left-lib":"1.0.0"}}', 'requirements.txt': 'flask==0.12\n' };
  try {
    broken = /./;
    const nothing = await lookUp(files);
    assert.match(nothing.notes[0].text, /^(?:The npm registry and PyPI|PyPI and the npm registry) could not be reached, so no package was looked up\.$/);
    assert.deepEqual([nothing.hits.length, nothing.notes.length, nothing.notes[0].failed], [0, 1, true]);
    broken = /^\/npm/;
    const { hits, notes } = await lookUp(files);
    assert.deepEqual(hits.map((h) => h.rule).sort(), ['outdated-package', 'vulnerable-package']);
    assert.deepEqual(notes, [{ text: 'The npm registry could not be reached, so not every package was looked up.', incomplete: true }]);
  } finally {
    broken = null;
  }
});

test('when most packages could not be looked up, the field gets no score', async () => {
  const lock = (...names) => JSON.stringify({ packages: names.map((name) => ({ name, version: '1.0.0' })) }, null, 1);
  const dependencies = async (files) => {
    const project = makeProject(files, { pkg: null });
    const { fields } = buildReport({ name: 'Shop', project, ...(await scanApp({ project }, { services })) });
    return fields.find((f) => f.id === 'dependencies');
  };
  try {
    broken = /^\/osv/;
    const page = '<script src="https://code.jquery.com/jquery-9.9.9.min.js"></script>';
    const most = await dependencies({ 'index.html': page, 'composer.json': '{}', 'composer.lock': lock('acme/a', 'acme/b', 'acme/c') });
    assert.deepEqual([most.score, most.status, most.why], [null, 'partial', 'The OSV database could not be reached, so most packages were not looked up.']);
    const one = await dependencies({ 'index.html': page, 'composer.json': '{}', 'composer.lock': lock('acme/a') });
    assert.deepEqual([typeof one.score, one.why], ['number', 'The OSV database could not be reached, so not every package was looked up.']);
  } finally {
    broken = null;
  }
});

test('nothing is looked up when lookups are switched off', async () => {
  asked = [];
  await assert.rejects(runCheck(problems, makeProject({}, {}), { services, online: false }), /switched off/);
  assert.deepEqual(asked, []);
});

const brief = (list) => list.map((p) => `${p.ecosystem ? `${p.ecosystem}:` : ''}${p.name}@${p.version}${p.dev ? ' dev' : ''}`).sort();

test('reads the npm lock files', () => {
  const pkg = { 'package.json': '{"dependencies":{"a":"^1.0.0"},"devDependencies":{"@x/b":"^2.0.0"}}' };
  const from = (files) => brief(npmPackages(makeProject({ ...pkg, ...files }, { pkg: null })));
  assert.deepEqual(from({ 'yarn.lock': '# yarn lockfile v1\n\n"@x/b@^2.0.0":\n  version "2.1.0"\n\na@^1.0.0:\n  version "1.2.3"\n  dependencies:\n    c "^3.0.0"\n\nc@^3.0.0:\n  version "3.0.1"\n' }), ['@x/b@2.1.0 dev', 'a@1.2.3', 'c@3.0.1']);
  assert.deepEqual(from({ 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n\npackages:\n\n  '@x/b@2.1.0':\n    resolution: {integrity: x}\n\n  a@1.2.3:\n    resolution: {integrity: x}\n\n  c@3.0.1:\n    resolution: {integrity: x}\n\nsnapshots:\n\n  '@x/b@2.1.0': {}\n\n  a@1.2.3:\n    dependencies:\n      c: 3.0.1\n\n  c@3.0.1: {}\n" }), ['@x/b@2.1.0 dev', 'a@1.2.3', 'c@3.0.1']);
  assert.deepEqual(from({ 'bun.lock': '{\n  "packages": {\n    "a": ["a@1.2.3", "", { "dependencies": { "c": "^3.0.0" } }, "sha"],\n    "c": ["c@3.0.1", "", {}, "sha"],\n  }\n}' }), ['a@1.2.3', 'c@3.0.1']);
  assert.deepEqual(from({}), ['@x/b@2.0.0 dev', 'a@1.0.0']);
});

test('reads the Python lists', () => {
  const from = (files) => brief(pythonPackages(makeProject(files, { pkg: null })));
  assert.deepEqual(from({ 'requirements.txt': '# tools\n-r base.txt\nDjango==4.2.1  # web\nrequests[socks]>=2.0\nPillow==9.*\n' }), ['django@4.2.1', 'pillow@null', 'requests@null']);
  assert.deepEqual(from({ 'poetry.lock': '[[package]]\nname = "Flask"\nversion = "2.0.1"\ndescription = "x"\n\n[[package]]\nname = "click"\nversion = "8.0.0"\n' }), ['click@8.0.0', 'flask@2.0.1']);
  assert.deepEqual(from({ 'Pipfile.lock': '{"default":{"flask":{"version":"==2.0.1"}},"develop":{"pytest":{"version":"==7.0.0"}}}' }), ['flask@2.0.1', 'pytest@7.0.0 dev']);
});

test('reads the lists of the other languages', () => {
  const from = (files) => brief(otherPackages(makeProject(files, { pkg: null })));
  assert.deepEqual(from({ 'Gemfile.lock': 'GEM\n  remote: https://rubygems.org/\n  specs:\n    rails (6.0.0)\n      actionpack (= 6.0.0)\n    nokogiri (1.10.0-x86_64-linux)\n\nPLATFORMS\n  ruby\n' }), ['RubyGems:nokogiri@1.10.0', 'RubyGems:rails@6.0.0']);
  assert.deepEqual(from({ 'go.mod': 'module example.com/app\n\ngo 1.21\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.7.0\n\tgolang.org/x/net v0.1.0 // indirect\n)\n\nrequire github.com/a/b v2.0.0+incompatible\n' }), ['Go:github.com/a/b@2.0.0', 'Go:github.com/gin-gonic/gin@1.7.0', 'Go:golang.org/x/net@0.1.0']);
  assert.deepEqual(from({ 'Cargo.lock': '[[package]]\nname = "app"\nversion = "0.1.0"\n\n[[package]]\nname = "time"\nversion = "0.1.43"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n' }), ['crates.io:time@0.1.43']);
  assert.deepEqual(from({ 'pom.xml': '<project><properties><log.version>2.14.1</log.version></properties><dependencies><dependency><groupId>org.apache.logging.log4j</groupId><artifactId>log4j-core</artifactId><version>${log.version}</version></dependency><dependency><groupId>junit</groupId><artifactId>junit</artifactId><version>4.12</version><scope>test</scope></dependency></dependencies></project>' }), ['Maven:junit:junit@4.12 dev', 'Maven:org.apache.logging.log4j:log4j-core@2.14.1']);
  assert.deepEqual(from({ 'app/build.gradle.kts': 'dependencies {\n  implementation("com.squareup.okhttp3:okhttp:3.12.0")\n  testImplementation("junit:junit:4.12")\n}\n' }), ['Maven:com.squareup.okhttp3:okhttp@3.12.0', 'Maven:junit:junit@4.12 dev']);
  assert.deepEqual(from({ 'App.csproj': '<Project><ItemGroup><PackageReference Include="Newtonsoft.Json" Version="12.0.1" /></ItemGroup></Project>' }), ['NuGet:Newtonsoft.Json@12.0.1']);
  assert.deepEqual(from({ 'pubspec.lock': 'packages:\n  http:\n    dependency: "direct main"\n    description:\n      name: http\n    source: hosted\n    version: "0.12.0"\n  flutter:\n    dependency: "direct main"\n    source: sdk\n    version: "0.0.0"\n' }), ['Pub:http@0.12.0']);
});

test('lock files and loose versions', async () => {
  const run = (files, options) => runCheck(lists, makeProject(files, { pkg: null, ...options }));
  assert.deepEqual(rulesOf(await run({ 'package.json': '{"dependencies":{"a":"*"}}' }, { origin: 'github' })), ['loose-version', 'no-lockfile']);
  assert.deepEqual(rulesOf(await run({ 'package.json': '{"dependencies":{"a":"^1.0.0"}}', 'package-lock.json': '{"packages":{}}', 'yarn.lock': '' })), ['two-lockfiles']);
  assert.deepEqual(rulesOf(await run({ 'requirements.txt': 'flask\n' })), ['loose-version']);
  assert.deepEqual(rulesOf(await run({ 'composer.json': '{"require":{"a/b":"^1.0"}}' })), ['no-lockfile']);
});

test('licences that the lists do not name are looked up', async () => {
  const { hits } = await lookUp({
    'package.json': '{ "dependencies": { "strict-lib": "1.0.0", "fine-lib": "2.0.0" } }',
    'server.js': "import { open } from 'strict-lib';\nopen();\n",
    'requirements.txt': 'readpdf==1.0\n',
    'index.html': '<!DOCTYPE html><html lang="en"><head><title>Photos</title></head><body><script src="https://cdn.jsdelivr.net/npm/@fancyapps/fancybox@3.5.7/dist/jquery.fancybox.min.js"></script></body></html>',
  });
  const strict = hits.filter((h) => h.rule === 'strict-licence').map((h) => `${h.file} ${h.severity} ${h.note}`).sort();
  assert.deepEqual(strict, ['index.html low @fancyapps/fancybox 3.5.7', 'package.json medium strict-lib 1.0.0', 'requirements.txt medium readpdf 1.0']);
});

test('a package that was made to do harm is told from one harmful version of a known package', async () => {
  const lock = (own, all) => JSON.stringify({ name: 'app', lockfileVersion: 3, packages: { '': { dependencies: own }, ...Object.fromEntries(Object.entries(all).map(([name, more]) => [`node_modules/${name}`, more])) } }, null, 1);
  const own = { 'famous-lib': '^1.0.0', 'famos-lib': '^1.0.0', 'gone-lib': '^1.0.0', 'fine-lib': '^2.0.0' };
  const { hits } = await lookUp({
    'package.json': JSON.stringify({ name: 'app', dependencies: own }),
    'package-lock.json': lock(own, { 'famous-lib': { version: '1.4.0' }, 'famos-lib': { version: '1.0.0' }, 'gone-lib': { version: '1.0.0' }, 'fine-lib': { version: '2.0.0', dependencies: { 'mac-lib': '^1.0.0' } }, 'mac-lib': { version: '1.2.9', optional: true } }),
  });
  const about = Object.fromEntries(hits.filter((h) => h.rule === 'malicious-package').map((h) => [h.group.split(':')[1], h]));
  assert.deepEqual(Object.keys(about).sort(), ['famos-lib', 'famous-lib', 'gone-lib', 'mac-lib']);
  assert.equal(about['famos-lib'].title, 'The package "famos-lib" was made to do harm');
  assert.equal(about['gone-lib'].title, 'The package "gone-lib" was made to do harm');
  assert.equal(about['famous-lib'].title, 'famous-lib 1.4.0 is listed as harmful');
  assert.equal(about['famous-lib'].severity, 'critical');
  assert.match(about['famous-lib'].why, /list this version as harmful, but not the whole package\./);
  assert.match(about['famous-lib'].fix, /^Move to famous-lib 1\.5\.0, the newest version: npm install famous-lib@1\.5\.0\. The linked report/);
  // Servers never install this one.
  assert.equal(about['mac-lib'].title, 'mac-lib 1.2.9 is listed as harmful');
  assert.equal(about['mac-lib'].severity, 'high');
  assert.match(about['mac-lib'].why, /Only Macs install this package/);
  assert.match(about['mac-lib'].fix, /^Move to mac-lib 1\.2\.11 or later\. It comes in through fine-lib\. Run "npm audit fix"\. If that does not help, install the newest version of fine-lib: npm install fine-lib@latest\. The linked report/);
  assert.match(about['mac-lib'].note, /which fine-lib brings in: Malware in mac-lib/);
});
