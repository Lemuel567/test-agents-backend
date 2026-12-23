// Code that SENTINEL cannot read, or hardly: the report has to say so, and gives no good score for it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import others from '../src/checks/text/others.js';
import tests from '../src/checks/project/tests.js';
import { buildReport } from '../src/engine/report.js';
import { scanApp } from '../src/engine/scan.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const lines = (n, line) => Array.from({ length: n }, (_, i) => line(i)).join('\n');
async function reportOf(files) {
  const project = makeProject(files, { pkg: null });
  return buildReport({ name: 'app', project, ...(await scanApp({ project }, { online: false })) });
}
const field = (report, id) => report.fields.find((f) => f.id === id);
const PERL = lines(40, (i) => `my $total${i} = $price${i} * 2;`);
const PYTHON = lines(40, (i) => `total_${i} = ${i} * 2`);

test('an app in a language that is not read gets no score, and no praise', async () => {
  const report = await reportOf({ 'shop.pl': PERL, 'README.md': '# Shop\n\nRun it with `perl shop.pl`.' });
  assert.equal(report.verdict.score, null);
  assert.equal(report.verdict.title, 'Too little could be checked');
  assert.match(report.verdict.text, /cannot read.*Perl \(40 lines\)/);
  assert.equal(field(report, 'security').score, null);
  assert.equal(field(report, 'setup').score !== null, true);
  assert.deepEqual(report.app.languages, [{ name: 'Perl', lines: 40, isRead: false }]);
  assert.ok(!report.findings.some((f) => f.rule === 'no-tests'));
});

test('a serious flaw next to unread code still leads the report', async () => {
  const key = `-----BEGIN RSA PRIVATE KEY-----\n${'MIIEowIBAAKCAQEAu3x9Qv'.repeat(12)}\n-----END RSA PRIVATE KEY-----`;
  const report = await reportOf({ 'shop.pl': PERL, 'server.key': key });
  assert.equal(report.verdict.level, 'stop');
  assert.ok(report.verdict.score <= 39);
});

test('a little unread code is named, but costs no score', async () => {
  const report = await reportOf({ 'app.py': lines(400, (i) => `total_${i} = ${i} * 2`), 'plot.r': 'plot(1, 2)\nplot(3, 4)' });
  assert.notEqual(field(report, 'security').score, null);
  assert.equal(field(report, 'security').status, 'checked');
  assert.ok(report.notes.some((n) => /Not read: R \(2 lines\)/.test(n)));
  const half = await reportOf({ 'app.py': PYTHON, 'plot.r': lines(20, (i) => `plot(${i})`) });
  assert.equal(field(half, 'security').status, 'partial');
  assert.notEqual(field(half, 'security').score, null);
});

test('nothing to read at all is said as well', async () => {
  const report = await reportOf({ 'notes.txt': 'milk, bread', 'data.json': '{}' });
  assert.equal(report.verdict.title, 'Too little could be checked');
  assert.match(report.verdict.text, /No program code was found/);
  const page = await reportOf({ 'index.html': '<!doctype html><html lang="en"><title>Corner shop</title><h1>Hello</h1></html>' });
  assert.notEqual(page.verdict.score, null);
});

test('languages are told apart by their first line or by what is in them', () => {
  const project = makeProject({
    'bin/www': "#!/usr/bin/env node\nconst app = require('../app');", 'artisan': '#!/usr/bin/env php\n<?php echo 1;', 'tool': '#!/usr/bin/python3\nprint(1)', 'old': '#!/usr/bin/perl -w\nprint 1;',
    'A.m': '#import "A.h"\n@implementation A\n@end', 'b.m': 'x = zeros(3);', 'Dockerfile.dev': 'FROM node:22', 'dockerfile.pm': 'package X;',
    'study.ipynb': JSON.stringify({ cells: [{ cell_type: 'markdown', source: ['# Title\n', 'text'] }, { cell_type: 'code', source: ['import os\n', '\n', 'print(1)'], outputs: [{ text: ['1\n', '2\n'] }] }] }),
    'windows/runner/main.cpp': 'int main() { return 0; }', 'ThirdParty/zip.c': 'int a;',
  }, { pkg: null });
  const lang = (path) => project.byPath.get(path).lang;
  assert.deepEqual([lang('bin/www'), lang('artisan'), lang('tool'), lang('Dockerfile.dev'), lang('dockerfile.pm')], ['javascript', 'php', 'python', 'docker', 'other']);
  const names = Object.fromEntries(project.languageStats().map((l) => [l.name, l.lines]));
  assert.equal(names['Jupyter notebooks'], 2);
  assert.ok(names.Perl && names['Objective-C'] && names.MATLAB);
  assert.ok(project.skippedFiles.some((f) => f.path === 'windows/runner/main.cpp'));
});

const found = async (path, code) => rulesOf(await runCheck(others, makeProject({ [path]: code }, { pkg: null })));

test('well-known mistakes in C and C++', async () => {
  const bad = {
    'gets(name);': 'unlimited-copy', 'scanf("%s", name);': 'unlimited-copy', 'sscanf(line, "%d %s", &n, name);': 'unlimited-copy', 'strcpy(name, argv[1]);': 'unlimited-copy',
    'sprintf(path, "/home/%s", user);': 'unlimited-copy', 'strncpy(to, from, strlen(from));': 'unlimited-copy', 'printf(message);': 'format-from-variable', 'fprintf(stderr, message);': 'format-from-variable',
    'syslog(LOG_ERR, message);': 'format-from-variable', 'system(command);': 'command-string-building', 'system(cmd.c_str());': 'command-string-building',
    'curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 0L);': 'tls-check-off', 'MD5(data, size, out);': 'weak-hash', 'EVP_des_cbc();': 'weak-encryption', 'try { open(); } catch (...) { }': 'swallowed-error',
    'std::string q = "SELECT * FROM users WHERE name = \'" + name + "\'";': 'sql-string-building', 'snprintf(q, sizeof q, "SELECT * FROM users WHERE name = \'%s\'", name);': 'sql-string-building',
    'int token = rand() % 9999;': 'predictable-token',
  };
  for (const [code, rule] of Object.entries(bad)) assert.ok((await found('main.cpp', `void f() {\n  ${code}\n}`)).includes(rule), code);
  const good = [
    'fgets(name, sizeof name, stdin);', 'scanf("%15s", name);', 'scanf("%d", &n);', 'scanf("%*d %99[^\\n]", name);', 'strcpy(name, "none");', 'snprintf(path, sizeof path, "/home/%s", user);', 'sprintf(n, "%d", 5);',
    'strncpy(to, from, sizeof(to) - 1);', 'printf("%s", message);', 'printf("ready\\n");', 'fprintf(stderr, "no file\\n");', 'log.printf(message);', 'printf(fmt);', 'system("pause");', 'my_gets(name);', 'std::cout << "SELECT a seat" << name;',
    'sqlite3_prepare_v2(db, "SELECT * FROM users WHERE name = ?", -1, &q, 0);', '// gets(name);', 'curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 1L);',
  ];
  for (const code of good) assert.deepEqual(await found('main.cpp', `void f() {\n  ${code}\n}`), [], code);
});

test('well-known mistakes in Rust and Scala', async () => {
  const rust = {
    'let c = Client::builder().danger_accept_invalid_certs(true).build()?;': 'tls-check-off', 'let h = md5::compute(data);': 'weak-hash', 'let app = app.layer(CorsLayer::permissive());': 'cors-any-site',
    'let app = app.layer(CorsLayer::very_permissive());': 'cors-any-site-login', 'Html(format!("<h1>{name}</h1>"))': 'html-from-variable', 'let q = format!("SELECT * FROM users WHERE name = \'{}\'", name);': 'sql-string-building',
    'Command::new("sh").arg("-c").arg(format!("ls {}", dir)).output()?;': 'command-string-building', '    todo!()': 'todo-notes',
  };
  for (const [code, rule] of Object.entries(rust)) assert.ok((await found('src/main.rs', `fn f() {\n${code}\n}`)).includes(rule), code);
  for (const code of ['let c = Client::new();', 'Html("<h1>Hello</h1>")', 'sqlx::query("SELECT * FROM users WHERE id = $1").bind(id)', 'println!("updated {} rows", n);', 'Command::new("ls").arg(dir)', 'let s = format!("Select {} from the list", n);']) assert.deepEqual(await found('src/main.rs', `fn f() {\n${code}\n}`), [], code);
  assert.ok((await found('app/Users.scala', 'val q = sql"SELECT * FROM users ORDER BY #$column".as[User]')).includes('sql-string-building'));
  assert.deepEqual(await found('app/Users.scala', 'val q = sql"SELECT * FROM users WHERE id = $id".as[User]'), []);
});

test('tests are recognised in every language', async () => {
  const code = lines(120, (i) => `int a${i};`);
  const cases = {
    'tests/a.rs': '#[tokio::test]\nasync fn works() { assert!(true); }', 'src/lib.rs': '#[cfg(test)]\nmod tests {\n  #[test]\n  fn works() {}\n}', 'test/ASpec.scala': 'class ASpec extends AnyFlatSpec {\n  "a" should "b" in {}\n}',
    'AppTests/ATests.swift': 'class ATests: XCTestCase { func testA() {} }', 'tests/a.cpp': 'TEST(Shop, Adds) { EXPECT_EQ(1, 1); }', 'tests/ATest.php': "<?php class ATest extends TestCase { #[Test] public function adds() {} }",
    'test/a_test.rb': "test 'adds' do\nend", 'src/test/java/ATest.java': 'class ATest { @Test void adds() {} }', 'tests/ATests.cs': 'class ATests { [Fact(Skip = "later")] public void Adds() {} }', 'a_test.go': 'func TestAdds(t *testing.T) {}',
  };
  for (const [path, text] of Object.entries(cases)) assert.ok(!rulesOf(await runCheck(tests, makeProject({ 'main.c': code, [path]: text }, { pkg: null }))).includes('no-tests'), path);
  assert.ok(rulesOf(await runCheck(tests, makeProject({ 'main.c': code }, { pkg: null }))).includes('no-tests'));
});
