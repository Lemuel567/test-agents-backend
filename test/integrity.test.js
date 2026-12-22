// Data that is trusted without protection: weak encryption, cookies that say who someone is, and copies that change every object.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import others from '../src/checks/text/others.js';
import php from '../src/checks/text/php.js';
import python from '../src/checks/text/python.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const node = (body, head = '') => `const express = require('express');\nconst crypto = require('crypto');\n${head}\nconst app = express();\n${body}\n`;
const go = (body) => `package main\n\nfunc run() {\n${body}\n}\n`;
const java = (body) => `class A {\n  void run() throws Exception {\n${body}\n  }\n}\n`;

// rule, name, file, check, flawed code, clean code
const CASES = [
  ['weak-encryption', 'old cipher', 'a.js', js, node("exports.hide = (text, key, iv) => crypto.createCipheriv('des-ede3-cbc', key, iv).update(text);"), node("exports.hide = (text, key) => crypto.createCipheriv('aes-256-gcm', key, crypto.randomBytes(12)).update(text);")],
  ['weak-encryption', 'ECB mode', 'a.js', js, node("exports.hide = (text, key) => crypto.createCipheriv('aes-256-ecb', key, null).update(text);"), node("exports.hide = (text, key, iv) => crypto.createCipheriv('aes-256-cbc', key, iv).update(text);")],
  ['weak-encryption', 'the same start every time', 'a.js', js, node("const iv = Buffer.from('1234567890123456');\nexports.hide = (text, key) => crypto.createCipheriv('aes-256-cbc', key, iv).update(text);"), node("exports.hide = (text, key) => {\n  const iv = Buffer.alloc(12);\n  crypto.randomFillSync(iv);\n  return crypto.createCipheriv('aes-256-gcm', key, iv).update(text);\n};")],
  ['weak-encryption', 'crypto-js', 'a.js', js, "import CryptoJS from 'crypto-js';\nexport const hide = (text, key) => CryptoJS.AES.encrypt(text, key, { mode: CryptoJS.mode.ECB }).toString();\n", "import CryptoJS from 'crypto-js';\nexport const hide = (text, key) => CryptoJS.AES.encrypt(text, key).toString();\n"],
  ['weak-encryption', 'Python', 'a.py', python, "from Crypto.Cipher import AES\n\ndef hide(key, text):\n    return AES.new(key, AES.MODE_ECB).encrypt(text)\n", "from Crypto.Cipher import AES\n\ndef hide(key, text):\n    return AES.new(key, AES.MODE_GCM).encrypt(text)\n"],
  ['weak-encryption', 'PHP', 'a.php', php, "<?php\n$x = openssl_encrypt($text, 'aes-128-ecb', $key);", "<?php\n$x = openssl_encrypt($text, 'aes-256-gcm', $key, 0, $iv, $tag);"],
  ['weak-encryption', 'Java, where "AES" means ECB', 'A.java', others, java('    Cipher c = Cipher.getInstance("AES");'), java('    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");')],
  ['weak-encryption', 'C#', 'a.cs', others, 'class A { void Run() { var d = DES.Create(); } }\n', 'class A { void Run() { var d = Aes.Create(); } }\n'],
  ['weak-encryption', 'Go', 'a.go', others, go('  c, _ := des.NewCipher(key)'), go('  c, _ := aes.NewCipher(key)')],
  ['weak-encryption', 'Ruby', 'a.rb', others, "c = OpenSSL::Cipher.new('aes-128-ecb')\n", "c = OpenSSL::Cipher.new('aes-256-gcm')\n"],

  ['login-cookie-not-signed', 'Express', 'a.js', js, node("app.post('/login', (req, res) => { res.cookie('user_id', user.id); res.end(); });\napp.get('/me', (req, res) => res.json(find(req.cookies.user_id)));"), node("app.post('/login', (req, res) => { res.cookie('user_id', user.id, { signed: true }); res.cookie('theme', req.body.theme); res.end(); });")],
  ['login-cookie-not-signed', 'a token is signed already', 'a.js', js, node("app.post('/login', (req, res) => { res.cookie('session', Buffer.from(JSON.stringify({ id: user.id })).toString('base64')); res.end(); });"), node("app.post('/login', (req, res) => { const value = jwt.sign({ id: user.id }, process.env.S, { expiresIn: '1h' }); res.cookie('user', value); res.end(); });")],
  ['login-cookie-not-signed', 'taking it away is fine', 'a.js', js, node("app.post('/login', (req, res) => { res.cookie('role', user.role); res.end(); });"), node("app.post('/logout', (req, res) => { res.cookie('role', '', { maxAge: 0 }); res.end(); });")],
  ['login-cookie-not-signed', 'Python, packed as base64', 'a.py', python, "import base64, json\n\ndef keep(response, name):\n    session = base64.b64encode(json.dumps({'name': name}).encode())\n    response.set_cookie('app_session', session)\n", "def keep(response, name):\n    session = serializer.dumps({'name': name})\n    response.set_cookie('app_session', session)\n"],
  ['login-cookie-not-signed', 'PHP', 'a.php', php, "<?php\nsetcookie('role', $user['role']);\nif ($_COOKIE['role'] == 'admin') { show(); }", "<?php\nsetcookie('role', '', 1);\nsetcookie('user', hash_hmac('sha256', $id, $key));"],
  ['login-cookie-not-signed', 'Java', 'A.java', others, java('    response.addCookie(new Cookie("role", user.getRole()));'), java('    response.addCookie(new Cookie("JSESSIONID", id));')],
  ['login-cookie-not-signed', 'Ruby', 'a.rb', others, 'cookies[:user_id] = user.id\n', 'cookies.signed[:user_id] = user.id\n'],
  ['password-in-browser-storage', 'in a cookie', 'a.php', php, "<?php\nsetcookie('password', $_POST['password'], time() + 86400);", "<?php\nsetcookie('password', '', 1);"],

  ['prototype-pollution', 'a copy written by hand', 'a.js', js, node("function merge(target, source) {\n  for (const key in source) {\n    if (typeof source[key] === 'object') merge(target[key], source[key]);\n    else target[key] = source[key];\n  }\n}\napp.post('/s', (req, res) => { merge(settings, req.body); res.end(); });"), node("function merge(target, source) {\n  for (const key of Object.keys(source)) {\n    if (key === '__proto__' || key === 'constructor') continue;\n    if (typeof source[key] === 'object') merge(target[key], source[key]);\n    else target[key] = source[key];\n  }\n}\nfunction copy(target, source) { for (const key in source) target[key] = source[key]; }\napp.post('/s', (req, res) => { merge(settings, req.body); copy(own, req.body); res.end(); });")],
  ['prototype-pollution', 'two sent keys', 'a.js', js, node("app.post('/s', (req, res) => { settings[req.body.group][req.body.key] = req.body.value; res.end(); });"), node("app.post('/s', (req, res) => { settings.colors[req.body.key] = req.body.value; res.end(); });")],

  ['open-redirect', 'location()', 'a.js', js, node("app.get('/go', (req, res) => { res.location(req.query.to); res.status(302).end(); });"), node("app.get('/go', (req, res) => { res.location('/home'); res.status(302).end(); });")],
  ['open-redirect', 'the Location header', 'a.js', js, node("app.get('/go', (req, res) => { res.set('Location', req.query.to).status(302).end(); });"), node("app.get('/go', (req, res) => { res.set('X-Next', req.query.to).status(204).end(); });")],
];

for (const [rule, name, file, check, flawed, clean] of CASES) {
  test(`${rule}: ${name}`, async () => {
    const pkg = check === js ? { dependencies: { express: '^5.0.0', 'crypto-js': '^4.2.0' } } : null;
    const bad = await runCheck(check, makeProject({ [file]: flawed }, { pkg }));
    assert.ok(rulesOf(bad).includes(rule), `missed in flawed code. Found: ${rulesOf(bad)}`);
    const good = await runCheck(check, makeProject({ [file]: clean }, { pkg }));
    assert.ok(!rulesOf(good).includes(rule), `false alarm in clean code: ${JSON.stringify(good.filter((h) => h.rule === rule))}`);
  });
}

test('only an old lodash can be tricked into changing every object', async () => {
  const code = node("app.put('/m', (req, res) => { const m = {}; _.merge(m, req.body.message); res.json({}); });", "const _ = require('lodash');");
  const found = async (lodash) => rulesOf(await runCheck(js, makeProject({ 'a.js': code }, { pkg: { dependencies: { express: '^5.0.0', lodash } } })));
  assert.ok((await found('^4.17.4')).includes('prototype-pollution'));
  assert.ok(!(await found('^4.17.21')).includes('prototype-pollution'));
});

test('a cookie that is shown on a page is only worth a look', async () => {
  const hits = await runCheck(php, makeProject({ 'a.php': "<?php\necho $_COOKIE['theme'];\necho $_GET['q'];" }, { pkg: null }));
  assert.deepEqual(hits.map((h) => `${h.rule} ${h.line} ${h.certainty}`), ['xss-from-input 2 potential', 'xss-from-input 3 likely']);
});
