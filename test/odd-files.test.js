// Files that nobody expects: pictures inside the code, endless lines, brackets that never close. None may stop a check or take long.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { readPhpList } from '../src/checks/text/php-world.js';
import { closer, replaceComments, replaceParts, textsIn, withoutComments } from '../src/checks/text/reading.js';
import { cutEndless } from '../src/engine/endless.js';
import { SourceFile } from '../src/engine/project.js';
import { buildReport } from '../src/engine/report.js';
import { runChecks, scanApp } from '../src/engine/scan.js';
import { makeProject, runCheck } from './helpers.js';

const find = (id) => CODE_CHECKS.find((c) => c.check.id === id).check;
const LOOKS_UP = new Set(['package-problems']); // Needs the internet

// Runs every check on one file. Gives the findings, the notes and how long the slowest check took.
async function runAll(files, options) {
  const project = makeProject(files, options);
  const hits = [];
  const notes = [];
  let slowest = 0;
  for (const { check } of CODE_CHECKS) {
    if (LOOKS_UP.has(check.id) || !check.applies(project)) continue;
    const start = performance.now();
    hits.push(...await runCheck(check, project, { note: (text) => notes.push(text) }));
    slowest = Math.max(slowest, performance.now() - start);
  }
  return { hits, notes, slowest };
}

test('comments are blanked, and everything else keeps its place', () => {
  const cases = [
    ['a /* b */ c', 'a         c'],
    ['a // b\nc', 'a     \nc'],
    ['a /* never closed\nb /* c', 'a /* never closed\nb /* c'],
    ['x = "/* no */"; // yes', 'x = "/* no */";       '],
    ['x = /\\/*$/; y = 1 / 2; // z', 'x = /\\/*$/; y = 1 / 2;     '],
    ["it's fine // here\n'a' // b", "it's fine        \n'a'     "],
    ['`a\n// text` // b', '`a\n// text`     '],
  ];
  for (const [text, expected] of cases) assert.equal(withoutComments(text, 'java'), expected);
});

test('comments are replaced together with other parts, and comments that nobody closes stay', () => {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  for (const [text, others, expected] of [
    ['a /* b */ c // d\ne', /\/\/[^\n]*/g, 'a         c     \ne'],
    ['a -- b /* c\nd /* e */ f', /--[^\n]*/g, 'a          \nd         f'],
    ['a /* b\nc -- d', /--[^\n]*/g, 'a /* b\nc     '],
    ['/* a */ /* b\nc', /--[^\n]*/g, '        /* b\nc'],
    ['x = "src/**/*.js" # y', /"[^"\n]*"|#[^\n]*/g, 'x =                  '],
    ['/*/ a */ b', /--[^\n]*/g, '         b'],
  ]) assert.equal(replaceComments(text, others, blank), expected, text);
});

test('texts in quotes are found once each', () => {
  const values = (code, ...signs) => [...textsIn(code, signs)].map((t) => t.value);
  assert.deepEqual(values('a = "x" + \'y\' + "it\\"s"', '"', "'"), ['x', 'y', 'it\\"s']);
  assert.deepEqual(values('q = """a "b"\nc""" + "d"', '"""', '"'), ['a "b"\nc', 'd']);
  assert.deepEqual(values('don\'t\nx = "a"', '"', "'"), ['a']);
  assert.deepEqual(values('""" never closed "a"', '"""', '"'), ['a']);
});

test('parts between two marks are replaced, and marks that are never closed stay', () => {
  const swap = (text) => replaceParts(text, /<%/g, /%>/g, (m) => `[${m.length}]`);
  assert.equal(swap('a <% b %> c <% d'), 'a [7] c <% d');
  assert.equal(swap('<% <% a %> %>'), '[10] %>');
  const next = closer('a) b)', /\)/g);
  assert.deepEqual([next(0), next(2), next(5), next(0)], [{ index: 1, stop: 2 }, { index: 4, stop: 5 }, null, null]);
});

test('endless words, spaces and empty lines are cut, and lines keep the number they have in an editor', async () => {
  const picture = 'iVBORw0KGgo'.repeat(1000);
  const { text, data } = cutEndless(`const a = "${picture}";\nconst b = "${picture}";`);
  assert.ok(text.length < 1000 && text.includes('const b'));
  assert.deepEqual(data.map((d) => d.size), [picture.length, picture.length]);
  assert.equal(data[1].index, text.indexOf('iVBOR', text.indexOf('const b')));
  const same = 'let a = 1;\n\n\n    let b = 2;\n';
  assert.equal(cutEndless(same).text, same);

  const file = new SourceFile('src/app.js', `let a;${'\n'.repeat(5001)}let b;${'  \r\n'.repeat(300)}let c;`);
  assert.ok(file.text.length < 300);
  const lineOf = (word) => file.shownLine(file.lineAt(file.text.indexOf(word)));
  assert.deepEqual([lineOf('let a'), lineOf('let b'), lineOf('let c')], [1, 5002, 5302]);

  const project = makeProject({ 'src/app.js': `import cp from 'node:child_process';${'\n'.repeat(2000)}export const run = (name) => eval(name);\n` });
  const report = buildReport({ name: 'app', project, site: null, ...await scanApp({ project, site: null }, { online: false }), startedAt: new Date().toISOString() });
  const place = report.findings.find((f) => f.rule === 'code-from-text').places[0];
  assert.deepEqual([place.line, place.code.from], [2001, 2000]);
});

test('files from Windows end their lines in another way, which changes nothing', async () => {
  const files = {
    'pubspec.yaml': 'name: shop\ndependencies:\n  http: 0.12.0\n',
    'login.php': "<?php\n$conn = mysqli_connect('localhost', 'shop', 'x');\n$name = $_POST['name'];\n// The name\n$found = mysqli_query($conn, \"SELECT * FROM users WHERE name = '$name'\");\necho strlenn($name);\n",
    'app.py': "from flask import Flask, request\n\napp = Flask(__name__)\n\n@app.route('/x')\ndef x():\n    # Its text\n    return eval(request.args['q'])\n",
    'spec/shop_spec.rb': "describe Shop do\n  it 'opens' do\n    Shop.new\n  end\nend\n",
  };
  const from = (end) => Object.fromEntries(Object.entries(files).map(([path, text]) => [path, text.replaceAll('\n', end)]));
  const shown = ({ hits }) => hits.map((h) => `${h.rule} ${h.file}:${h.line} ${h.note}`).sort();
  const here = shown(await runAll(from('\n')));
  for (const rule of ['sql-injection login.php:5', 'undefined-name login.php:6', 'code-from-input app.py:8']) assert.ok(here.some((h) => h.startsWith(rule)), rule);
  assert.deepEqual(shown(await runAll(from('\r\n'))), here);
  assert.deepEqual(new SourceFile('a.js', 'a\r\nb\rc\n').lines, ['a', 'b', 'c', '']);
  // Git may also have changed the lines of SENTINEL's own list.
  const list = readFileSync(new URL('../src/checks/text/php-functions.txt', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.deepEqual(readPhpList(list.replaceAll('\n', '\r\n')), readPhpList(list));
  assert.ok(readPhpList(list).functions.has('strlen') && readPhpList(list).classes.has('mysqli'));
});

test('a picture inside the code is named, does not take long, and the rest is still checked', async () => {
  const picture = `data:image/png;base64,${'iVBORw0KGgoAAAANSUhEUgAA'.repeat(20_000)}`;
  const files = {
    'src/logo.js': `export const logo = "${picture}";\nexport const run = (name) => eval(name);\n`,
    'app.py': `LOGO = "${picture}"\nimport os\n\ndef run(name):\n    os.system("ls " + name)\n`,
    'Logo.java': `class Logo {\n  static final String LOGO = "${picture}";\n  void run(Statement s, String id) throws Exception { s.execute("SELECT * FROM a WHERE id = " + id); }\n}\n`,
    'web/index.html': `<html lang="en"><head><title>Shop</title></head><body><h1>Shop</h1><img src="${picture}"></body></html>\n`,
  };
  const { hits, slowest } = await runAll(files);
  const has = (rule, file) => hits.some((h) => h.rule === rule && h.file === file);
  assert.ok(has('code-from-text', 'src/logo.js'));
  assert.ok(has('sql-string-building', 'Logo.java'));
  assert.ok(hits.some((h) => h.file === 'app.py'), 'Python');
  assert.ok(has('image-no-alt', 'web/index.html') && has('large-image', 'web/index.html'));
  assert.ok(slowest < 5000, `${Math.round(slowest)} ms`);
});

test('a file with too many brackets is named in the notes, and the other files are still checked', async () => {
  const deep = (open, close) => `${open.repeat(4000)}${close.repeat(4000)}`;
  const cases = {
    'code-js': [{ 'src/deep.js': deep('if (a) {\n', '}'), 'src/b.ts': `const a = ${deep('[', ']')};`, 'src/run.js': 'export const run = (name) => eval(name);\n' }, 'code-from-text'],
    'code-other': [{ 'Deep.java': `class Deep { void a() { ${deep('{', '}')} } }`, 'Run.java': 'class Run {\n  void run(Statement s, String id) throws Exception { s.execute("SELECT * FROM a WHERE id = " + id); }\n}\n' }, 'sql-string-building'],
  };
  for (const [id, [files, rule]] of Object.entries(cases)) {
    const notes = [];
    const hits = await runCheck(find(id), makeProject(files), { note: (text, options) => notes.push([text, options]) });
    assert.ok(hits.some((h) => h.rule === rule), id);
    const [text, options] = notes.find(([t]) => /not checked completely/.test(t)) ?? [];
    assert.ok(/[dD]eep/.test(text ?? ''), `${id}: ${text}`);
    assert.equal(options.incomplete, true);
  }
});

test('files full of comments that nobody closes do not take long', async () => {
  const names = ['a.js', 'a.css', 'a.sql', 'A.java', 'a.go', 'a.c', 'A.cs', 'main.tf', 'a.test.js', 'schema.sql'];
  const project = makeProject(Object.fromEntries(names.map((name) => [name, '/*a\n'.repeat(50_000)])), { pkg: null });
  const started = performance.now();
  await runChecks(CODE_CHECKS, project, { project, online: false });
  // With a search of the whole rest for each of them, this took half a minute.
  assert.ok(performance.now() - started < 15_000, `${Math.round(performance.now() - started)} ms`);
});

test('strange text in any language neither crashes a check nor takes long', async () => {
  const EXTENSIONS = ['js', 'ts', 'py', 'php', 'java', 'kt', 'cs', 'go', 'rb', 'dart', 'swift', 'html', 'jsp', 'aspx', 'erb', 'css', 'sql', 'yaml', 'env', 'vue'];
  const PIECES = ['/*', '"', "\\\"", '(', '{', '}', '<%', '<b>', '{{', '`', '\n', ' ', '/* text */ ', 'a.b(', 'if (a) {\n', 'a = a;\n', '"a" + ', 'SELECT ', '<script', '@a(', ';', '\\', '=>', '#{', '$a->'];
  const texts = PIECES.map((p) => p.repeat(Math.ceil(12_000 / p.length)));
  // Every text once, each in another language, so that the test stays short.
  for (let i = 0; i < EXTENSIONS.length; i++) {
    const files = Object.fromEntries(texts.filter((_, k) => k % 4 === i % 4).map((text, k) => [`src/odd${k}.${EXTENSIONS[i]}`, text]));
    const { slowest } = await runAll(files);
    assert.ok(slowest < 8000, `${EXTENSIONS[i]}: ${Math.round(slowest)} ms`);
  }
});

test('the checks on who decides what take no long time for functions made of one repeated piece', async () => {
  const pieces = ['(', '?', '/* ', '[', ' ', 'role=', 'user.role = role;\n', 'if (user.otp !== otp) x();\n', 'otp = otp ? otp : role;\n', 'try { jwt.verify(a) } catch (e) { x(); }\n', "'use server' /* ", 'return '];
  const apps = {
    js: (b) => ({ 'server.js': `const app = require('express')();\nfunction requireAuth(req, res, next) {\n${b}\n}\napp.post('/reset-password', requireAuth, (req, res) => {\nconst { otp, role } = req.body;\n${b}\n});\n` }),
    java: (b) => ({ 'AuthController.java': `@RestController\npublic class AuthController {\n@PostMapping("/register")\npublic Object register(@RequestBody Form form) {\n${b}\n}\npublic boolean isValidToken(String token) {\n${b}\n}\n}\n` }),
    cs: (b) => ({ 'AuthController.cs': `public class AuthController : Controller {\n[HttpPost("/register")]\npublic IActionResult Register(Form form) {\n${b}\n}\n}\n` }),
    rb: (b) => ({ 'app/controllers/users_controller.rb': `class UsersController < ApplicationController\ndef reset_password\n${b}\nend\nend\n` }),
  };
  for (const [lang, app] of Object.entries(apps)) for (const piece of pieces) {
    const { slowest } = await runAll(app(piece.repeat(Math.ceil((piece === '?' ? 24_000 : 8000) / piece.length))), { pkg: null });
    assert.ok(slowest < 3000, `${lang} ${JSON.stringify(piece)} took ${Math.round(slowest)} ms`);
  }
});

const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(`${dir}/${n}`).isDirectory() ? walk(`${dir}/${n}`) : [`${dir}/${n}`]));
const src = new URL('../src', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');

// In /=\s*(?!null)/ the \s* simply takes one space less, and "= null" is not left out after all. Write /=(?!\s*null)/.
test('no pattern leaves something out in a way that a space undoes', () => {
  const wrong = walk(src).filter((f) => f.endsWith('.js')).flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (/(?:\\s|\[ \\t\])[*?]\(\?!(?!\(?(?:\?:)?(?:\\s|\[ \\t\]))/.test(l) ? [`${f}:${i + 1}`] : [])));
  assert.deepEqual(wrong, []);
});

test('no pattern looks for the start of a line in a way that skips empty lines', () => {
  const wrong = walk(src).filter((f) => f.endsWith('.js')).flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (/(?:\/|\||\(|raw`)\^\\s[*+][^\n]*\/[giu]*m[giu]*[,.)]/.test(l.replace(/\/[^/\n]*\/[giu]*(?=[,.)])/g, (m) => (/^\/\^\\s[*+]/.test(m) ? '' : m))) ? [`${f}:${i + 1}`] : [])));
  assert.deepEqual(wrong, []);
});
