// Mistakes SENTINEL once made on real apps. Each has the harmless code that was reported, and the flaw that must still be found.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import decisions from '../src/checks/decisions/index.js';
import js from '../src/checks/js/index.js';
import api from '../src/checks/project/api.js';
import docs from '../src/checks/project/docs.js';
import privateData from '../src/checks/project/private-data.js';
import server from '../src/checks/project/server-settings.js';
import structure from '../src/checks/project/structure.js';
import tables from '../src/checks/project/tables.js';
import tests from '../src/checks/project/tests.js';
import others from '../src/checks/text/others.js';
import python from '../src/checks/text/python.js';
import pages from '../src/checks/web/pages.js';
import { isSampleData } from '../src/engine/files.js';
import { tidy } from '../src/engine/tidy.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const run = async (files, dependencies = { express: '^5.0.0', mongoose: '^9.0.0' }) => runCheck(js, makeProject(files, { pkg: { dependencies } }));
const route = (body) => `const router = require('express').Router();\nconst Comment = require('./comment');\nrouter.post('/x', async (req, res) => {\n  try {\n${body}\n    res.end();\n  } catch (err) { res.status(500).end(); }\n});\nmodule.exports = router;\n`;

test('a field that happens to be called "body" is not the whole request', async () => {
  assert.ok(!rulesOf(await run({ 'a.js': route('await Comment.create(req.body.comment.body);') })).includes('mass-assignment'));
  assert.ok(rulesOf(await run({ 'a.js': route('await Comment.create(req.body);') })).includes('mass-assignment'));
  assert.ok(rulesOf(await run({ 'a.js': route('await new Comment(req.body).save();') })).includes('mass-assignment'));
  // These open a connection or build a message. Nothing is saved.
  for (const code of ['const client = new PgClient(req.body);', 'const client = await ClientFactory.create(req.body);', 'const mail = new WelcomeEmail(req.body);']) assert.ok(!rulesOf(await run({ 'a.js': route(code) })).includes('mass-assignment'), code);
});

test("authorize('admin') is a check, although it contains the word author", async () => {
  const files = (guards) => ({
    'server.js': "const express = require('express');\nconst app = express();\napp.use('/users', require('./users'));\napp.listen(process.env.PORT);\n",
    'auth.js': "const jwt = require('jsonwebtoken');\nexports.protect = (req, res, next) => { req.user = jwt.verify(req.headers.authorization, process.env.S); next(); };\nexports.authorize = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).end());\n",
    'users.js': `const router = require('express').Router();\nconst { protect, authorize } = require('./auth');\nconst User = require('./user');\nrouter.delete('/:id', ${guards}async (req, res, next) => { try { await User.findByIdAndDelete(req.params.id); res.end(); } catch (e) { next(e); } });\nmodule.exports = router;\n`,
    'user.js': "module.exports = require('mongoose').model('User');\n",
  });
  const rules = async (guards) => {
    const project = makeProject(files(guards), { pkg: { dependencies: { express: '^5.0.0', jsonwebtoken: '^9.0.0', mongoose: '^9.0.0' } } });
    await runCheck(js, project);
    return rulesOf(await runCheck(api, project));
  };
  assert.ok(!(await rules("protect, authorize('admin'), ")).includes('no-owner-check'));
  assert.ok((await rules('protect, ')).includes('no-owner-check'));
});

test('a database package that a page only uses for its types is not sent to the browser', async () => {
  const page = (line, body) => ({ 'src/list.tsx': `'use client';\nimport { useEffect } from 'react';\n${line}\nexport function List({ posts }: { posts: Post[] }) {\n  ${body}\n  return <p>{posts.length}</p>;\n}\n` });
  const packages = { react: '^19.0.0', '@prisma/client': '^7.0.0' };
  assert.ok(!rulesOf(await run(page("import { Post } from '@prisma/client';", ''), packages)).includes('database-in-browser-code'));
  assert.ok(rulesOf(await run(page("import { PrismaClient } from '@prisma/client';\ntype Post = { id: number };", 'useEffect(() => { new PrismaClient().$connect(); }, []);'), packages)).includes('database-in-browser-code'));
});

test('text that JSON.stringify() has just written can be read without a safety net', async () => {
  const parse = (value) => route(`const copy = JSON.parse(${value});\n    await Comment.updateOne({ _id: 1 }, { text: String(copy.text) });`).replace('try {', '{').replace("} catch (err) { res.status(500).end(); }", '}');
  assert.ok(!rulesOf(await run({ 'a.js': parse('JSON.stringify(settings)') })).includes('json-parse-crash'));
});

test('a compressed library pasted into a page is not the code of the app', async () => {
  const library = `!function(e,t){${'if(e==t){var a=1;eval(e)}'.repeat(120)}}(window,1);`;
  assert.deepEqual(await run({ 'docs.html': `<!doctype html><html lang="en"><script>${library}</script></html>` }), []);
  assert.ok(rulesOf(await run({ 'docs.html': '<!doctype html><html lang="en"><script>\nfunction go(text) {\n  eval(text);\n}\n</script></html>' })).includes('code-from-text'));
});

test('tests.py holds tests', async () => {
  const lines = 'x = 1\n'.repeat(150);
  const rules = async (name) => rulesOf(await runCheck(tests, makeProject({ 'app.py': lines, [name]: 'import unittest\n\nclass A(unittest.TestCase):\n    def test_a(self):\n        self.assertEqual(1, 1)\n' }, { pkg: null })));
  assert.ok(!(await rules('tests.py')).includes('no-tests'));
  assert.ok((await rules('other.py')).includes('no-tests'));
});

test('Python files that import each other at the end do not go round in circles', async () => {
  const files = (init) => ({ 'app/__init__.py': init, 'app/routes.py': 'from app import app\n\n@app.route("/")\ndef home():\n    return "Hi"\n' });
  const rules = async (init) => rulesOf(await runCheck(structure, makeProject(files(init), { pkg: null })));
  assert.ok(!(await rules('from flask import Flask\n\napp = Flask(__name__)\n\nfrom app import routes\n')).includes('circular-imports'));
  const circle = makeProject({ 'a.py': 'from b import two\n\ndef one():\n    return two()\n', 'b.py': 'from a import one\n\ndef two():\n    return one()\n' }, { pkg: null });
  assert.ok(rulesOf(await runCheck(structure, circle)).includes('circular-imports'));
});

test('passwords in sample data are only worth a look, and keep their note', () => {
  const project = makeProject({ '_data/users.json': '[]', 'src/seeder.js': '', 'src/config.js': '' });
  const at = (file, note = 'The value of "password" is written out') => ({ rule: 'hardcoded-secret', file, line: 1, certainty: 'likely', note });
  const found = tidy([at('_data/users.json'), at('src/seeder.js'), at('src/config.js'), at('_data/keys.json', 'The value of "apiKey" is written out')], project);
  assert.deepEqual(found.map((h) => h.certainty), ['potential', 'potential', 'likely', 'likely']);
  assert.match(found[0].note, /sample data/);
});

test('of two findings in one place, the surer one stays', () => {
  const project = makeProject({ 'views.py': 'x = 1\n' }, { pkg: null });
  const at = (certainty, note) => ({ rule: 'no-login-check', file: 'views.py', line: 1, certainty, note });
  assert.deepEqual(tidy([at('potential', 'GET /a'), at('likely', 'POST /a'), at('potential', 'PUT /a')], project).map((h) => h.note), ['POST /a']);
});

test('an upload that looks at the size itself is only worth a look', async () => {
  const upload = (more) => ({ 'app.js': `const express = require('express');\nconst fileUpload = require('express-fileupload');\nconst app = express();\napp.use(fileUpload());\napp.post('/photo', async (req, res) => {\n  const file = req.files.file;\n${more}  await file.mv('/data/photo.png');\n  res.end();\n});\n` });
  const level = async (more) => (await run(upload(more), { express: '^5.0.0', 'express-fileupload': '^1.5.0' })).filter((h) => h.rule === 'upload-unrestricted').map((h) => h.certainty);
  assert.deepEqual(await level("  if (!file.mimetype.startsWith('image') || file.size > 1000000) return res.status(400).end();\n"), ['potential']);
  assert.ok(!(await level('')).includes('potential'));
});

test('a loop that ends by counting down is no endless loop', async () => {
  const loop = (test) => ({ 'a.js': `exports.find = (list, depth) => {\n  for (let n = list.length; ${test}; n--) if (list[n]) return n;\n  return depth;\n};\n` });
  assert.ok(!rulesOf(await run(loop('n > 0 && depth < 5'))).includes('broken-logic'));
});

test('odd file names are looked at quickly', () => {
  const started = performance.now();
  assert.equal(isSampleData(`seed${'-a'.repeat(2000)}!`), false);
  assert.ok(performance.now() - started < 200);
  assert.deepEqual(['seeder.js', 'src/seed-users.ts', 'db/seeds/a.js', 'tests/fixtures.json', '_data/users.json'].map(isSampleData), [true, true, true, true, true]);
  assert.deepEqual(['src/seedling.js', 'src/users.js', 'mocking/users.js'].map(isSampleData), [false, false, false]);
});

test('values that are put in a list first are not input to a Python query', async () => {
  const code = "from flask import request\n\n@app.route('/x')\ndef x():\n    order = request.args.get('order')\n    if order not in ('name', 'age'):\n        order = 'name'\n    return db.execute(f'SELECT * FROM t ORDER BY {order}')\n";
  assert.ok(!rulesOf(await runCheck(python, makeProject({ 'a.py': code }, { pkg: null }))).includes('sql-injection'));
});

test('several steps on one line are not a line that does nothing', async () => {
  const loop = (step) => `export function last(list) {\n  let i = list.length;\n  while (i > 0 && !list[i]) ${step};\n  return i;\n}\n`;
  assert.ok(!rulesOf(await run({ 'a.js': loop('i--, list[i] === 0 && i--') })).includes('broken-logic'));
  assert.ok(rulesOf(await run({ 'a.js': 'export function add(a) {\n  a == 5;\n  return a;\n}\n' })).includes('broken-logic'));
});

test('the name of a column is not a password, and a setting in a comment is not used', async () => {
  assert.ok(!rulesOf(await run({ 'a.js': "export const hidden = { password: 'password_digest' };\n" })).includes('hardcoded-secret'));
  assert.ok(rulesOf(await run({ 'a.js': "export const login = { password: 'corner-shop-9-secret' };\n" })).includes('hardcoded-secret'));
  // An explanation is no secret, but a few words can be one.
  assert.ok(!rulesOf(await run({ 'a.js': "export const kinds = { secret: 'a key, password or code that opens the door, kept away from everyone else' };\n" })).includes('hardcoded-secret'));
  assert.ok(rulesOf(await run({ 'a.js': "export const app = { secret: 'the cat sat on my keyboard' };\n" })).includes('hardcoded-secret'));
  const settings = async (text) => rulesOf(await runCheck(docs, makeProject({ 'a.js': text }))).includes('settings-not-documented');
  assert.equal(await settings('// Before: process.env.SHOP_KEY\nexport const a = 1;\n'), false);
  assert.equal(await settings('export const a = process.env.SHOP_KEY;\n'), true);
});

test('dropSchema inside a sentence empties nothing', async () => {
  const empties = async (text) => rulesOf(await runCheck(tables, makeProject({ 'db.ts': text }))).includes('database-emptied');
  assert.equal(await empties("export const help = 'dropSchema: true throws all tables away';\n"), false);
  assert.equal(await empties('export const db = new DataSource({ dropSchema: true });\n'), true);
  assert.equal(await empties('export const db = { "dropSchema": true };\n'), true);
});

test('random numbers made for secrets are no predictable ones, whatever the variable is called', async () => {
  const java = (made, extra) => `package shop;\nimport java.util.Random;\nimport java.security.SecureRandom;\npublic class Codes {\n  ${extra}\n  public String make() {\n    ${made}\n    int otp = 100000 + random.nextInt(900000);\n    return String.valueOf(otp);\n  }\n}\n`;
  const cs = (made) => `public class Codes {\n  public int Make() {\n    var otp = ${made}(100000, 999999);\n    return otp;\n  }\n}\n`;
  const kotlin = (made, by) => `package shop\nimport java.security.SecureRandom\nimport kotlin.random.Random\nclass Codes {\n  private val secureRandom = SecureRandom()\n  fun make(): Int {\n    val otp = ${made}${by}\n    return otp\n  }\n}\n`;
  const ruby = (made) => `class Codes\n  def make\n    otp = ${made}\n    otp\n  end\nend\n`;
  const dart = (made) => `import 'dart:math';\nclass Codes {\n  String make() {\n    final random = ${made};\n    final otp = 100000 + random.nextInt(900000);\n    return otp.toString();\n  }\n}\n`;
  const found = async (path, text) => rulesOf(await runCheck(others, makeProject({ [path]: text }, { pkg: null }))).includes('predictable-token');
  for (const [path, flawed, right] of [
    ['Codes.java', java('Random random = new Random();', ''), java('', 'private static final SecureRandom random = new SecureRandom();')],
    ['Codes.cs', cs('Random.Shared.Next'), cs('RandomNumberGenerator.GetInt32')],
    ['Codes.kt', kotlin('Random.nextInt', '(100000, 999999)'), kotlin('100000 + secureRandom.nextInt', '(900000)')],
    ['codes.rb', ruby('rand(100_000..999_999)'), ruby('SecureRandom.random_number(900_000) + 100_000')],
    ['lib/codes.dart', dart('Random()'), dart('Random.secure()')],
  ]) {
    assert.equal(await found(path, flawed), true, `missed in ${path}`);
    assert.equal(await found(path, right), false, `false alarm in ${path}`);
  }
});

test('the name of a column is no secret, and a setting inside a search pattern is not switched on', async () => {
  const secrets = async (value) => rulesOf(await run({ 'a.js': `module.exports = { name: 'user', secret: '${value}' };\n` })).filter((r) => r === 'hardcoded-secret').length;
  assert.equal(await secrets('password_digest'), 0);
  assert.equal(await secrets('mysecret'), 1);
  const loose = async (text) => rulesOf(await runCheck(server, makeProject({ 'a.js': text }))).includes('loose-http-reading');
  assert.equal(await loose("export const NAMES = [[/x/, 'insecureHTTPParser: true']];\n"), false);
  assert.equal(await loose("require('http').createServer({ insecureHTTPParser: true }, app).listen(3000);\n"), true);
  assert.equal(await loose("const FLAG = /\\b(?:node|tsx)\\b.{0,200}--insecure-http-parser/;\n"), false);
  assert.equal(await loose("const FLAGS = [[/\\b(?:node|NODE_OPTIONS)\\b[^\\n]*/, '--insecure-http-parser']];\n"), false);
  assert.equal(await loose("require('child_process').spawn('node', ['--insecure-http-parser', 'server.js']);\n"), true);
  assert.equal(await loose("process.env.NODE_OPTIONS = '--insecure-http-parser';\n"), true);
});

test("@Controller('auth') and @ApiBearerAuth() ask nobody for a login", async () => {
  const login = async (notes) => {
    const project = makeProject({ 'src/orders.controller.ts': `import { Controller, Delete, Param, UseGuards } from '@nestjs/common';\nimport { ApiBearerAuth } from '@nestjs/swagger';\nimport { AuthGuard } from './auth.guard';\n@Controller('auth')\n${notes}\nexport class OrdersController {\n  constructor(private readonly orders: OrdersService) {}\n  @Delete('orders/:id')\n  remove(@Param('id') id: string) { return this.orders.remove(id); }\n}\n` }, { pkg: { dependencies: { '@nestjs/common': '^11.0.0' } } });
    await runCheck(js, project);
    await runCheck(api, project);
    return project.endpoints.map((e) => e.login);
  };
  const without = await login('@ApiBearerAuth()');
  assert.equal(without.length, 1);
  assert.notEqual(without[0], 'yes');
  assert.deepEqual(await login('@UseGuards(AuthGuard)'), ['yes']);
});

test('a script that PHP prints piece by piece is not broken, and a whole one can be', async () => {
  const broken = async (text) => rulesOf(await run({ 'a.php': text })).includes('syntax-error');
  assert.equal(await broken("<?php\nif ($ok) {\n  echo '<script type=\"text/javascript\">';\n  echo 'alert(\"Message sent!\");';\n  echo 'window.location.href = \"contact.html\";';\n  echo '</script>';\n}\n"), false);
  assert.equal(await broken("<?php\necho \"<script>alert(\\\"Saved\\\");</script>\";\n"), false);
  assert.equal(await broken("<?php echo '<script>\n$(document).ready(function () {\n  swal({ title: \"Welcome!\" });\n</script>';\n"), true);
});

test('the authors in a build file are not the people who use the app', async () => {
  const people = Array.from({ length: 6 }, (_, i) => `person${i}@gmail.com`);
  const copies = async (path) => (await runCheck(privateData, makeProject({ 'a.php': '<?php\n', [path]: `<list>\n${people.map((p) => `<entry mail="${p}"/>`).join('\n')}\n</list>\n` }, { pkg: null }))).filter((h) => h.rule === 'database-copy-included').length;
  assert.equal(await copies('data/customers.xml'), 1);
  for (const path of ['build.xml', 'package.xml', 'pom.xml', 'phpunit.dist.xml']) assert.equal(await copies(path), 0, path);
});

test('the version of a drawing is no number of Google Analytics', async () => {
  const visitors = async (line) => (await runCheck(pages, makeProject({ 'index.html': `<!DOCTYPE html>\n<html lang="en"><head><title>Shop</title></head>\n<body><h1>Shop</h1>\n${line}\n</body></html>\n` }, { pkg: null }))).filter((h) => /Google Analytics/.test(h.note ?? '')).length;
  assert.equal(await visitors('<svg><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 20010904//EN" "http://www.w3.org/TR/2001/REC-SVG-20010904/DTD/svg10.dtd"></svg>'), 0);
  assert.equal(await visitors("<script>gtag('config', 'G-ABCD123456');</script>"), 1);
});

test('a part of a page that listens to keys is not only there for the mouse', async () => {
  const forMouse = async (element) => rulesOf(await run({ 'src/menu.jsx': `import { useState } from 'react';\nexport function Menu({ close }) {\n  const [isOpen, setOpen] = useState(false);\n  const onKey = (e) => e.key === 'Escape' && close();\n  return ${element};\n}\n` }, { react: '^19.0.0' })).includes('click-no-keyboard');
  // Keys that are pressed on the buttons inside arrive here as well.
  assert.equal(await forMouse('<header onKeyDown={onKey}><button type="button" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>Menu</button></header>'), false);
  assert.equal(await forMouse('<div tabIndex={0} onClick={() => setOpen(!isOpen)} onKeyDown={onKey}>Menu</div>'), false);
  // Without tabIndex the keyboard never gets there.
  assert.equal(await forMouse('<div onClick={() => setOpen(!isOpen)} onKeyDown={onKey}>Menu</div>'), true);
  assert.equal(await forMouse('<div tabIndex={0} onClick={() => setOpen(!isOpen)}>Menu</div>'), true);
});

test('a server file with an example of a page in quotes is not browser code', async () => {
  const inBrowser = async (files) => rulesOf(await run(files, { pg: '^8.0.0', react: '^19.0.0' })).includes('database-in-browser-code');
  const example = "import pg from 'pg';\nconst PAGE = `import { useEffect } from 'react';\nexport function List() { useEffect(() => { document.title = 'List'; }, []); return <p>List</p>; }`;\nawait new pg.Pool().query('SELECT $1::text', [PAGE]);\n";
  assert.equal(await inBrowser({ 'scripts/warm-up.js': example }), false);
  assert.equal(await inBrowser({ 'src/list.jsx': "import pg from 'pg';\nimport { useState } from 'react';\nexport function List() {\n  const [rows, setRows] = useState([]);\n  return <button type=\"button\" onClick={() => new pg.Pool().query('SELECT 1').then((r) => setRows(r.rows))}>{rows.length}</button>;\n}\n" }), true);
});

test('a password change can ask for the old password in a function of its own', async () => {
  const asks = async (helper, step = '') => {
    const project = makeProject({ 'routes/account.js': `const bcrypt = require('bcrypt');\nconst jwt = require('jsonwebtoken');\nconst router = require('express').Router();\nconst { requireLogin } = require('../auth');\nconst User = require('../user');\n${helper}\nrouter.post('/account/password', requireLogin, ${step}async (req, res) => {\n  const user = ${step ? 'await User.findById(req.user.id)' : 'await askAgain(req)'};\n  user.password = await bcrypt.hash(req.body.newPassword, 12);\n  await user.save();\n  res.end();\n});\nmodule.exports = router;\n`, 'auth.js': "const jwt = require('jsonwebtoken');\nexports.requireLogin = (req, res, next) => { req.user = jwt.verify(req.headers.authorization, process.env.KEY); next(); };\n", 'server.js': "const express = require('express');\nconst app = express();\napp.use(require('./routes/account'));\napp.listen(process.env.PORT);\n" }, { pkg: { dependencies: { express: '^5.0.0', bcrypt: '^6.0.0', jsonwebtoken: '^9.0.0', mongoose: '^9.0.0' } } });
    await runCheck(js, project);
    await runCheck(api, project);
    return !rulesOf(await runCheck(decisions, project)).includes('password-change-no-check');
  };
  assert.equal(await asks("async function askAgain(req) {\n  const user = await User.findById(req.user.id);\n  if (!(await bcrypt.compare(req.body.password, user.password))) throw new Error('wrong');\n  return user;\n}"), true);
  assert.equal(await asks("const askAgain = async (req) => {\n  const user = await User.findById(req.user.id);\n  if (!(await isRightPassword(req.body.password, user.password))) throw new Error('wrong');\n  return user;\n};"), true);
  // The same as a step in front of it, from this file or from another one.
  assert.equal(await asks("async function askAgain(req, res, next) {\n  const user = await User.findById(req.user.id);\n  if (!(await bcrypt.compare(req.body.password, user.password))) return res.status(403).end();\n  next();\n}", 'askAgain, '), true);
  assert.equal(await asks("const { checkOldPassword } = require('../auth');", 'checkOldPassword, '), true);
  assert.equal(await asks("const { checkBody } = require('../auth');", 'checkBody, '), false);
  // This one only looks at the login.
  assert.equal(await asks("async function askAgain(req) {\n  const { id } = jwt.verify(req.headers.authorization, process.env.KEY);\n  return User.findById(id);\n}"), false);
});
