import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { otherLists, otherPackages } from '../src/checks/packages/others.js';
import problems from '../src/checks/packages/problems.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

// A local stand-in for the OSV database, Maven Central and its copy, so that no test needs the internet.
const inPackage = (name, extra = {}) => [{ package: { name }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '2.0.0' }] }], ...extra }];
const RECORDS = {
  'GHSA-high-high-high': { summary: 'Anyone can read the files', database_specific: { severity: 'HIGH' }, affected: inPackage('com.h2database:h2') },
  'GHSA-main-main-main': { aliases: ['CVE-2024-7'], summary: 'Anyone can sign in', database_specific: { severity: 'CRITICAL' }, affected: inPackage('any') },
  'GO-2024-1': { details: 'It stops when a file is empty. More text.', affected: inPackage('example.com/unrated') },
  'GO-2024-7': { aliases: ['CVE-2024-7', 'GHSA-main-main-main'], details: 'The same problem as the one of GitHub.', affected: inPackage('example.com/twice') },
  'RUSTSEC-2024-1': { summary: 'Unsoundness in loose', affected: inPackage('loose', { database_specific: { informational: 'unsound' } }) },
  'RUSTSEC-2024-2': { summary: 'old-one is unmaintained', affected: inPackage('old-one', { database_specific: { informational: 'unmaintained' } }) },
  'RUSTSEC-2024-3': { summary: 'A word about talk', affected: inPackage('talk', { database_specific: { informational: 'notice' } }) },
  'MAL-2024-1': { summary: 'Malicious code in rails-helper-x (RubyGems)', affected: [{ package: { name: 'rails-helper-x' }, versions: ['1.0.0'] }] },
  'MAL-2024-2': { summary: 'Malicious code in fake-gem (RubyGems)', affected: [{ package: { name: 'fake-gem' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }] }] }] },
  'MAL-2024-3': { summary: 'Malicious code in known-gem (RubyGems)', affected: [{ package: { name: 'known-gem' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '1.0.0' }, { fixed: '1.0.2' }] }] }] },
};
// From the name of a package to the pages of its answer
const ANSWERS = {
  'acme/many': [[], ['GHSA-high-high-high'], [], ['GHSA-main-main-main']],
  'acme/endless': Array.from({ length: 60 }, () => []),
  'example.com/unrated': [['GO-2024-1']],
  'example.com/twice': [['GO-2024-7', 'GHSA-main-main-main']],
  loose: [['RUSTSEC-2024-1']], 'old-one': [['RUSTSEC-2024-2']], talk: [['RUSTSEC-2024-3']],
  'rails-helper-x': [['MAL-2024-1']], 'fake-gem': [['MAL-2024-2']], 'known-gem': [['MAL-2024-3']],
};
for (const name of ['deep-gem', 'test-gem', 'weak-crate', 'org.example:weak', 'org.springframework:spring-web', 'org.yaml:snakeyaml', 'com.h2database:h2', 'org.springframework.boot:spring-boot-starter-web']) ANSWERS[name] = [['GHSA-high-high-high']];

const BOOT_LIST = `<project><properties><spring-framework.version>5.3.15</spring-framework.version><snakeyaml.version>1.29</snakeyaml.version><h2.version>1.4.200</h2.version><tomcat.version>9.0.56</tomcat.version></properties>
<dependencyManagement><dependencies>
<dependency><groupId>org.yaml</groupId><artifactId>snakeyaml</artifactId><version>\${snakeyaml.version}</version></dependency>
<dependency><groupId>com.h2database</groupId><artifactId>h2</artifactId><version>\${h2.version}</version></dependency>
<dependency><groupId>org.apache.tomcat.embed</groupId><artifactId>tomcat-embed-core</artifactId><version>\${tomcat.version}</version></dependency>
</dependencies></dependencyManagement></project>`;
const MAVEN = {
  '/org/springframework/boot/spring-boot-dependencies/2.6.3/spring-boot-dependencies-2.6.3.pom': BOOT_LIST,
  '/org/springframework/boot/spring-boot/maven-metadata.xml': '<metadata><versioning><versions><version>2.6.3</version><version>2.7.18</version><version>2.7.9</version><version>3.0.0-M1</version><version>4.2.1</version></versions></versioning></metadata>',
};

let server;
let base;
let down;
let asked;
before(async () => {
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    asked.push({ path: req.url, body: body ? JSON.parse(body) : null });
    const send = (value, status = 200) => res.writeHead(status).end(typeof value === 'string' ? value : JSON.stringify(value));
    const [, service, rest] = /^\/(\w+)\/\d+(\/.*)$/.exec(req.url);
    if (down.has(service)) return send({}, 503);
    if (service.startsWith('maven')) return MAVEN[rest] ? send(MAVEN[rest]) : send('', 404);
    if (rest === '/v1/querybatch') {
      return send({ results: JSON.parse(body).queries.map((q) => {
        const pages = ANSWERS[q.package.name] ?? [[]];
        const page = Number(q.page_token ?? 0);
        return { ...(pages[page].length && { vulns: pages[page].map((id) => ({ id })) }), ...(page + 1 < pages.length && { next_page_token: String(page + 1) }) };
      }) });
    }
    const id = /([\w-]+)\.json$/.exec(rest)?.[1];
    return RECORDS[id] ? send({ id, ...RECORDS[id] }) : send({}, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  down = new Set();
  asked = [];
});

let run = 0;
async function lookUp(files) {
  const notes = [];
  // Another address for each test, because answers are kept in memory.
  run += 1;
  const services = Object.fromEntries(['npm', 'pypi', 'osv', 'osvFiles', 'maven', 'mavenCopy'].map((name) => [name, `${base}/${name}/${run}`]));
  const hits = await runCheck(problems, makeProject(files, { pkg: null }), { services, note: (text, how) => notes.push({ text, ...how }), cannot: (text) => notes.push({ text, failed: true }) });
  return { hits, notes };
}
const versions = (files) => Object.fromEntries(otherPackages(makeProject(files, { pkg: null })).map((p) => [p.name, p.version]));
const composerLock = (...names) => JSON.stringify({ packages: names.map((name) => ({ name, version: 'v1.0.0' })) }, null, 1);

test('answers in several pages are read to the end, also when a page is empty', async () => {
  const { hits, notes } = await lookUp({ 'composer.lock': composerLock('acme/many', 'acme/fine') });
  assert.equal(hits.length, 1);
  assert.match(hits[0].title, /^acme\/many 1\.0\.0 has 2 known security problems$/);
  assert.equal(hits[0].severity, 'high');
  assert.deepEqual(notes, []);
  const batches = asked.filter((a) => a.path.endsWith('/v1/querybatch')).map((a) => a.body.queries.length);
  assert.deepEqual(batches, [2, 1, 1, 1], 'only the open questions are asked again');
});

test('an answer that never ends stops, and the report says so', async () => {
  const { notes } = await lookUp({ 'composer.lock': composerLock('acme/endless') });
  assert.equal(notes.length, 1);
  assert.match(notes[0].text, /did not finish its answer/);
  assert.equal(notes[0].incomplete, true);
});

test('a problem without a rating is not called severe', async () => {
  const { hits: [hit] } = await lookUp({ 'go.mod': 'module app\n\nrequire example.com/unrated v1.0.0\n' });
  assert.equal(hit.severity, 'medium');
  assert.match(hit.why, /^This is public, so attackers can know about it\. The database does not say how bad it is\./);
  assert.match(hit.fix, /^Update example\.com\/unrated to 2\.0\.0 or later: go get example\.com\/unrated@v2\.0\.0\./);
  const { hits: [twice] } = await lookUp({ 'go.mod': 'module app\n\nrequire example.com/twice v1.0.0\n' });
  assert.match(twice.title, /has 1 known security problem$/, 'two names of one problem count once');
  assert.match(twice.why, /rated critical in the public database/);
});

const CRATE = (name, more = '') => `[[package]]\nname = "${name}"\nversion = "1.0.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n${more}\n`;
test('Rust: unsound packages rate low, and packages that nobody looks after are named as such', async () => {
  const own = '[[package]]\nname = "app"\nversion = "0.1.0"\ndependencies = [\n "loose",\n "old-one",\n "talk",\n "tool",\n]\n\n';
  const { hits } = await lookUp({
    'Cargo.toml': '[dependencies]\nloose = "1"\nold-one = "1"\ntalk = "1"\n\n[dev-dependencies]\ntool = "1"\n',
    'Cargo.lock': `${own}${CRATE('loose')}${CRATE('old-one')}${CRATE('talk')}${CRATE('tool', 'dependencies = [\n "weak-crate",\n]\n')}${CRATE('weak-crate')}`,
  });
  assert.deepEqual(hits.map((h) => [h.rule, h.severity ?? null, h.note]), [
    ['deprecated-package', null, 'old-one: old-one is unmaintained'],
    ['vulnerable-package', 'low', 'loose 1.0.0: Unsoundness in loose'],
    ['vulnerable-package', 'low', 'weak-crate 1.0.0: Anyone can read the files'],
  ]);
  assert.match(hits[2].title, /^tool brings in weak-crate, which has 1 known security problem, in tools for making or installing the app$/);
});

const GEMS = `GEM
  remote: https://rubygems.org/
  specs:
    deep-gem (1.0.0)
    helper (2.0.0-x86_64-linux)
      deep-gem (~> 1.0)
    rails-helper-x (1.0.0)
    test-gem (1.0.0)

PATH
  remote: .
  specs:
    own-part (0.1.0)

DEPENDENCIES
  helper (~> 2.0)
  own-part!
  rails-helper-x
  test-gem
`;
test('Ruby: findings are grouped under the listed gem, and a harmful gem is critical', async () => {
  const files = { Gemfile: "gem 'helper'\ngem 'rails-helper-x'\ngroup :development, :test do\n  gem 'test-gem'\nend\n", 'Gemfile.lock': GEMS };
  assert.deepEqual(versions(files), { 'deep-gem': '1.0.0', helper: '2.0.0', 'rails-helper-x': '1.0.0', 'test-gem': '1.0.0' });
  const { hits } = await lookUp(files);
  assert.deepEqual(rulesOf(hits), ['malicious-package', 'vulnerable-package']);
  const [harmful] = hits.filter((h) => h.rule === 'malicious-package');
  // The databases often list versions only. That does not say whether the package itself is a fake.
  assert.equal(harmful.title, 'rails-helper-x 1.0.0 is listed as harmful');
  assert.equal(harmful.severity, 'critical');
  assert.match(harmful.why, /list this version as harmful\. Such/);
  assert.match(harmful.fix, /^Check the name letter by letter/);
  assert.equal(harmful.certainty, 'confirmed');
  assert.equal(harmful.file, 'Gemfile.lock');
  const others = hits.filter((h) => h.rule === 'vulnerable-package');
  assert.deepEqual(others.map((h) => [h.title, h.severity]), [
    ['helper brings in deep-gem, which has 1 known security problem', 'medium'],
    ['test-gem 1.0.0 has 1 known security problem, in tools for making or installing the app', 'low'],
  ]);
  assert.match(others[0].fix, /bundle update helper/);
});

test('Ruby: a gem that was made to do harm is told from harmful versions of a known one', async () => {
  const { hits } = await lookUp({ Gemfile: "gem 'fake-gem'\ngem 'helper'\n", 'Gemfile.lock': 'GEM\n  specs:\n    fake-gem (1.0.0)\n    helper (2.0.0)\n      known-gem (~> 1.0)\n    known-gem (1.0.1)\n\nDEPENDENCIES\n  fake-gem\n  helper\n' });
  const [fake, known] = ['fake-gem', 'known-gem'].map((name) => hits.find((h) => h.group === `RubyGems:${name}`));
  assert.deepEqual([fake.title, fake.fix], ['The package "fake-gem" was made to do harm', undefined]);
  assert.equal(known.title, 'known-gem 1.0.1 is listed as harmful');
  assert.match(known.why, /but not the whole package\./);
  assert.match(known.fix, /^Move to known-gem 1\.0\.2 or later\. It comes in through helper\. Update the packages it brings in: bundle update helper\. The linked report/);
});

test('PHP: says which package brings a problem in, and names abandoned ones', async () => {
  const { hits } = await lookUp({
    'composer.json': JSON.stringify({ require: { php: '^8.2', 'acme/shop': '^1.0' }, 'require-dev': { 'acme/tests': '^1.0' } }),
    'composer.lock': JSON.stringify({
      packages: [{ name: 'acme/shop', version: 'v1.0.0', require: { php: '>=8', 'acme/many': '^1.0' }, abandoned: 'acme/better-shop' }, { name: 'acme/many', version: 'v1.0.0' }],
      'packages-dev': [{ name: 'acme/tests', version: '1.0.0' }],
    }, null, 1),
  });
  assert.deepEqual(hits.map((h) => [h.rule, h.title ?? h.note]), [
    ['deprecated-package', 'acme/shop: abandoned by its authors. They suggest acme/better-shop'],
    ['vulnerable-package', 'acme/shop brings in acme/many, which has 2 known security problems'],
  ]);
  assert.match(hits[1].fix, /composer update acme\/shop --with-all-dependencies/);
});

test('Gradle: reads versions from variables, settings files and the version catalog', () => {
  assert.deepEqual(versions({
    'build.gradle': `buildscript { ext { okhttpVersion = '4.9.0' } }
      ext['json.version'] = '1.2.3'
      dependencies {
        implementation "com.squareup.okhttp3:okhttp:$okhttpVersion"
        implementation "org.example:json:\${rootProject.ext['json.version']}"
        implementation group: 'org.example', name: 'long-form', version: '2.0.1'
        // implementation 'org.example:switched-off:1.0.0'
        implementation('org.example:in-brackets:3.1.0') { transitive = false }
        implementation "org.example:from-settings:$settingsVersion"
        implementation project(':app')
      }`,
    'gradle.properties': 'org.gradle.jvmargs=-Xmx2g\nsettingsVersion=7.7.7\n',
  }), { 'com.squareup.okhttp3:okhttp': '4.9.0', 'org.example:long-form': '2.0.1', 'org.example:in-brackets': '3.1.0', 'org.example:from-settings': '7.7.7', 'org.example:json': '1.2.3' });

  const catalog = {
    'gradle/libs.versions.toml': `[versions]
okhttp = "4.9.0" # the newest one we tried
json = { strictly = "1.2.3" }

[libraries]
okhttp-core = { module = "com.squareup.okhttp3:okhttp", version.ref = "okhttp" }
json = { group = "org.example", name = "json", version.ref = "json" }
short = "org.example:short:5.0.0"
unused = "org.example:unused:1.0.0"
in-bundle = { module = "org.example:in-bundle", version = "6.0.0" }
only-tests = { module = "org.example:only-tests", version = "8.0.0" }

[bundles]
extra = [
  "in-bundle",
]
`,
    'app/build.gradle.kts': `dependencies {
      implementation(libs.okhttp.core)
      api(libs.json)
      implementation(libs.short)
      implementation(libs.bundles.extra)
      androidTestImplementation(libs.only.tests)
    }`,
  };
  const found = otherPackages(makeProject(catalog, { pkg: null }));
  assert.deepEqual(found.map((p) => `${p.name}@${p.version}${p.dev ? ' (tests)' : ''}`), [
    'com.squareup.okhttp3:okhttp@4.9.0', 'org.example:json@1.2.3', 'org.example:short@5.0.0', 'org.example:in-bundle@6.0.0', 'org.example:only-tests@8.0.0 (tests)',
  ]);
  assert.equal(found[0].line, 6);
});

test('Maven: reads versions from the main pom, and leaves out the parts of the app itself', () => {
  const files = {
    'pom.xml': `<project><groupId>com.shop</groupId><version>1.0.0</version><properties><gson.version>2.8.5</gson.version></properties>
      <!-- <dependency><groupId>org.example</groupId><artifactId>switched-off</artifactId><version>1.0</version></dependency> -->
      <build><plugins><plugin><artifactId>x</artifactId><dependencies><dependency><groupId>org.example</groupId><artifactId>in-plugin</artifactId><version>3.0</version></dependency></dependencies></plugin></plugins></build></project>`,
    'web/pom.xml': `<project><dependencies>
      <dependency><groupId>com.google.code.gson</groupId><artifactId>gson</artifactId><version>\${gson.version}</version></dependency>
      <dependency><groupId>com.shop</groupId><artifactId>core</artifactId><version>\${project.version}</version></dependency>
      <dependency><groupId>org.example</groupId><artifactId>somewhere-else</artifactId></dependency>
      <dependency><groupId>junit</groupId><artifactId>junit</artifactId><version>4.12</version><scope>test</scope></dependency>
    </dependencies></project>`,
  };
  const { packages, open } = otherLists(makeProject(files, { pkg: null }));
  assert.deepEqual(packages.map((p) => [p.name, p.version, p.dev]), [['org.example:in-plugin', '3.0', true], ['com.google.code.gson:gson', '2.8.5', false], ['junit:junit', '4.12', true]]);
  assert.deepEqual(open.map((p) => p.name), ['org.example:somewhere-else']);
});

test('reads the lists of .NET, Swift and Gradle that hold every version', () => {
  assert.deepEqual(versions({ 'src/App/packages.lock.json': JSON.stringify({ version: 1, dependencies: { 'net8.0': {
    'Newtonsoft.Json': { type: 'Direct', requested: '[12.0.1, )', resolved: '12.0.1' }, 'System.Text.Json': { type: 'Transitive', resolved: '8.0.0' }, core: { type: 'Project' },
  } } }) }), { 'Newtonsoft.Json': '12.0.1', 'System.Text.Json': '8.0.0' });
  assert.deepEqual(versions({ 'App.csproj': `<Project><ItemGroup>
    <PackageReference Include="Newtonsoft.Json" Version="12.0.1" /><PackageReference Include="Own.Line"><Version>3.0.0</Version></PackageReference>
    <PackageReference Include="Any.Patch" Version="4.0.*" /></ItemGroup></Project>` }), { 'Newtonsoft.Json': '12.0.1', 'Own.Line': '3.0.0' });
  const pin = { state: { version: '1.8.0', revision: 'abc' } };
  assert.deepEqual(versions({ 'Package.resolved': JSON.stringify({ version: 2, pins: [{ identity: 'swift-nio', location: 'https://github.com/apple/swift-nio.git', ...pin }, { identity: 'x', location: 'https://github.com/acme/x', state: { branch: 'main' } }] }) }), { 'github.com/apple/swift-nio': '1.8.0' });
  assert.deepEqual(versions({ 'App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved': JSON.stringify({ version: 1, object: { pins: [{ package: 'nio', repositoryURL: 'git@github.com:apple/swift-nio.git', ...pin }] } }) }), { 'github.com/apple/swift-nio': '1.8.0' });
  const locked = otherPackages(makeProject({ 'gradle.lockfile': '# Made by Gradle\norg.example:a:1.0=runtimeClasspath,testRuntimeClasspath\norg.example:b:2.0=testRuntimeClasspath\nempty=annotationProcessor\n' }, { pkg: null }));
  assert.deepEqual(locked.map((p) => [p.name, p.version, p.dev]), [['org.example:a', '1.0', false], ['org.example:b', '2.0', true]]);
});

test('each part of a project uses the settings nearest to it', () => {
  const pom = (version) => `<project><properties><json.version>${version}</json.version></properties></project>`;
  const uses = '<project><dependencies><dependency><groupId>org.example</groupId><artifactId>json</artifactId><version>${json.version}</version></dependency></dependencies></project>';
  const found = (files) => otherPackages(makeProject(files, { pkg: null })).map((p) => `${p.file} ${p.version}`);
  assert.deepEqual(found({ 'a/pom.xml': pom('1.0'), 'a/web/pom.xml': uses, 'b/pom.xml': pom('2.0'), 'b/web/pom.xml': uses }), ['a/web/pom.xml 1.0', 'b/web/pom.xml 2.0']);
  const gradle = 'dependencies { implementation "org.example:json:$jsonVersion" }';
  assert.deepEqual(found({ 'a/gradle.properties': 'jsonVersion=1.0', 'a/app/build.gradle': gradle, 'b/gradle.properties': 'jsonVersion=2.0', 'b/app/build.gradle': gradle }), ['a/app/build.gradle 1.0', 'b/app/build.gradle 2.0']);
  assert.deepEqual(found({ 'buildSrc/src/main/java/Versions.kt': 'object Versions { const val json = "3.0" }', 'app/build.gradle.kts': 'dependencies { implementation("org.example:json:${Versions.json}") }' }), ['app/build.gradle.kts 3.0']);
});

test('reads lists over several lines, and gives the right line for each package', () => {
  const found = otherPackages(makeProject({ 'build.gradle': `// Our app
/* with a
   long note */
dependencies {
  implementation(
    'org.example:one:1.0',
    'org.example:two:2.0'
  )
  testImplementation 'org.example:three:3.0',
    'org.example:four:4.0'
}
` }, { pkg: null }));
  assert.deepEqual(found.map((p) => [p.name.slice(12), p.version, p.line, p.dev]), [['one', '1.0', 5, false], ['two', '2.0', 7, false], ['three', '3.0', 9, true], ['four', '4.0', 10, true]]);
});

test('reads versions from the settings of .NET, and skips what Go and Rust only mention', () => {
  assert.deepEqual(versions({
    'Directory.Build.props': '<Project><PropertyGroup><JsonVersion>12.0.1</JsonVersion></PropertyGroup></Project>',
    'src/App.csproj': '<Project><ItemGroup><PackageReference Include="Newtonsoft.Json" Version="$(JsonVersion)" /><PackageReference Include="Other" Version="$(Unknown)" /></ItemGroup></Project>',
  }), { 'Newtonsoft.Json': '12.0.1' });
  assert.deepEqual(versions({ 'go.mod': 'module app\n\nrequire (\n\texample.com/used v1.0.0\n)\n\nexclude (\n\texample.com/not-used v2.0.0\n)\n' }), { 'example.com/used': '1.0.0' });
  const list = otherPackages(makeProject({
    'Cargo.toml': '[workspace.dependencies]\ntool = "1"\n', 'app/Cargo.toml': '[package]\nname = "app"\n[dev-dependencies]\ntool = { workspace = true }\n',
    'Cargo.lock': `[[package]]\nname = "app"\nversion = "0.1.0"\ndependencies = [\n "tool",\n]\n\n${CRATE('tool')}`,
  }, { pkg: null }));
  assert.deepEqual(list.map((p) => [p.name, p.dev]), [['tool', true]]);
});

test('odd lists do not stop the check, and odd names never end up in a command', async () => {
  assert.deepEqual(versions({ 'composer.lock': '{"packages":{"a":1},"packages-dev":"x"}', 'a/composer.lock': '{"packages":[{"name":["x"],"version":"1.0"},{"name":"acme/x","version":{"a":1}}]}', 'Package.resolved': '{"pins":5}', 'packages.lock.json': '{"dependencies":{"net8.0":"x","net9.0":null}}' }), {});
  const lock = 'GEM\n  specs:\n    deep-gem (1.0.0)\n\nDEPENDENCIES\n';
  const { hits } = await lookUp({ 'Gemfile.lock': `${lock.replace('    deep-gem', '    x;echo (1.0.0)\n      deep-gem\n    deep-gem')}  x;echo\n` });
  for (const h of hits) assert.doesNotMatch(h.fix, /bundle update x;/);
  const php = await lookUp({ 'composer.json': '{"require":{"a b;echo":"1"}}', 'composer.lock': JSON.stringify({ packages: [{ name: 'a b;echo', version: '1.0', require: { 'acme/many': '1' } }, { name: 'acme/many', version: '1.0' }] }) });
  assert.match(php.hits[0].title, /^a b;echo brings in acme\/many/);
  assert.match(php.hits[0].fix, /^Update the packages listed below\./);
});

const BOOT_POM = (more = '', settings = '') => `<project>
<parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId>
<version>2.6.3</version></parent>
<properties>${settings}</properties>
<dependencies>
<dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
<dependency><groupId>com.h2database</groupId><artifactId>h2</artifactId></dependency>${more}
</dependencies></project>`;
test('Spring Boot: packages whose version it decides are looked up too', async () => {
  const { hits, notes } = await lookUp({ 'pom.xml': BOOT_POM() });
  assert.deepEqual(notes, []);
  const sent = asked.find((a) => a.path.endsWith('/v1/querybatch')).body.queries.map((q) => `${q.package.name}@${q.version}`);
  for (const p of ['org.springframework.boot:spring-boot@2.6.3', 'org.springframework.boot:spring-boot-starter-web@2.6.3', 'com.h2database:h2@1.4.200', 'org.yaml:snakeyaml@1.29', 'org.springframework:spring-web@5.3.15', 'org.apache.tomcat.embed:tomcat-embed-core@9.0.56']) assert.ok(sent.includes(p), p);
  assert.equal(new Set(sent).size, sent.length, 'nothing is asked twice');
  const [boot, h2] = [hits.find((h) => /^Spring Boot/.test(h.title)), hits.find((h) => /^com\.h2/.test(h.title))];
  assert.equal(hits.length, 2);
  assert.deepEqual([boot.title, boot.line, boot.certainty], ['Spring Boot 2.6.3 brings in 3 packages with 1 known security problem', 3, 'likely']);
  assert.match(boot.note, /snakeyaml 1\.29 \(1\)/);
  assert.match(boot.fix, /^Update Spring Boot to 2\.7\.18 first, which needs few changes, and then to 4\.2\.1\./);
  assert.match(h2.note, /^com\.h2database:h2 1\.4\.200 \(comes with Spring Boot 2\.6\.3\)/);
  assert.match(h2.fix, /^Spring Boot 2\.6\.3 decides this version\. Update Spring Boot, or set the version of com\.h2database:h2 yourself/);
});

test('Spring Boot: versions that the app chose itself come first', async () => {
  await lookUp({ 'pom.xml': BOOT_POM('', '<snakeyaml.version>2.2</snakeyaml.version>') });
  const sent = asked.find((a) => a.path.endsWith('/v1/querybatch')).body.queries.filter((q) => q.package.name === 'org.yaml:snakeyaml');
  assert.deepEqual(sent.map((q) => q.version), ['2.2']);
});

test('Spring Boot: each app gets its own versions, and apps with the same version share one finding', async () => {
  const app = (version, more = '') => BOOT_POM(more).replace('2.6.3', version);
  const { hits } = await lookUp({ 'pom.xml': app('2.6.3'), 'a/pom.xml': app('2.6.3'), 'b/pom.xml': app('4.2.1') });
  const boot = hits.filter((h) => /^Spring Boot/.test(h.title));
  assert.deepEqual(boot.map((h) => [h.group, h.file]), [['Spring Boot 2.6.3', 'a/pom.xml'], ['Spring Boot 2.6.3', 'pom.xml'], ['Spring Boot 4.2.1', 'b/pom.xml']]);
  assert.match(boot[2].fix, /^4\.2\.1 is the newest Spring Boot\./);
});

test('Spring Boot in Gradle is found in each way of writing it', () => {
  const found = (files) => otherLists(makeProject(files, { pkg: null })).springBoot.map((b) => b.version);
  assert.deepEqual(found({ 'build.gradle': "plugins {\n  id 'org.springframework.boot' version '2.6.3'\n}" }), ['2.6.3']);
  assert.deepEqual(found({ 'build.gradle.kts': 'val bootVersion by extra("3.1.0")\nplugins { id("org.springframework.boot") version bootVersion }' }), ['3.1.0']);
  assert.deepEqual(found({ 'build.gradle': "buildscript { ext.boot = '2.1.0.RELEASE'\n dependencies { classpath \"org.springframework.boot:spring-boot-gradle-plugin:$boot\" } }" }), ['2.1.0.RELEASE']);
  assert.deepEqual(found({ 'gradle/libs.versions.toml': '[versions]\nboot = "3.2.2"\n[plugins]\nspring = { id = "org.springframework.boot", version.ref = "boot" }\n' }), ['3.2.2']);
  assert.deepEqual(found({ 'pom.xml': BOOT_POM().replace('2.6.3', '${boot}').replace('<properties>', '<properties><boot>2.7.0</boot>') }), ['2.7.0']);
  assert.deepEqual(found({ 'build.gradle': "plugins {\n  id 'java'\n}" }), []);
});

test('Spring Boot: when Maven Central does not answer, its copy is asked. When both do not, the report says so', async () => {
  down.add('maven');
  const files = { 'pom.xml': BOOT_POM() };
  const first = await lookUp(files);
  assert.deepEqual(first.notes, []);
  assert.equal(first.hits.length, 2);
  down.add('mavenCopy');
  const { hits, notes } = await lookUp(files);
  assert.deepEqual(hits.map((h) => h.title), ['Spring Boot 2.6.3 brings in org.springframework.boot:spring-boot-starter-web, which has 1 known security problem']);
  assert.match(hits[0].fix, /^Update Spring Boot\. It brings newer versions/);
  assert.deepEqual(notes.map((n) => n.text), [
    '1 package has no version in the lists, so it was not looked up: com.h2database:h2.',
    'Maven Central could not be reached, so not every package was looked up.',
  ]);
  assert.equal(notes[1].incomplete, true);
});

test('packages without a version are named, and alone they give no result', async () => {
  const pom = (more) => `<project><dependencies><dependency><groupId>org.example</groupId><artifactId>open</artifactId></dependency>${more}</dependencies></project>`;
  const some = await lookUp({ 'pom.xml': pom('<dependency><groupId>org.example</groupId><artifactId>weak</artifactId><version>1.0.0</version></dependency>') });
  assert.deepEqual([some.hits.length, some.notes], [1, [{ text: '1 package has no version in the lists, so it was not looked up: org.example:open.', incomplete: false }]]);
  const none = await lookUp({ 'pom.xml': pom('') });
  assert.deepEqual([none.hits.length, none.notes[0].failed], [0, true]);
});

test('when no database answers at all, the check fails instead of looking good', async () => {
  down.add('osv');
  const { notes } = await lookUp({ 'go.mod': 'module app\n\nrequire example.com/unrated v1.0.0\n' });
  assert.deepEqual(notes, [{ text: 'The OSV database could not be reached, so no package was looked up.', failed: true }]);
});
