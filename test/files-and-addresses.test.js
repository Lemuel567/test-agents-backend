// Files, addresses, certificates and sessions in JavaScript and PHP.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/js/index.js';
import php from '../src/checks/text/php.js';
import { makeProject, runCheck } from './helpers.js';

const node = (body, imports = '') => `const express = require('express');\n${imports}const app = express();\n${body}\n`;
const route = (body, imports) => node(`app.get('/a', async (req, res) => {\n  ${body}\n});`, imports);
const HTTPS = "const https = require('https');\n";
const FS = "const fs = require('fs');\nconst path = require('path');\n";

// rule, what it is about, flawed code, correct code, how sure
const CASES = [
  ['path-traversal', 'a file that is opened first', route("fs.open('files/' + req.query.name, 'r', (err, file) => res.end());", FS), route("fs.open('files/' + Number(req.query.name), 'r', (err, file) => res.end());", FS), 'likely'],
  ['path-traversal', 'a new folder', route("fs.mkdirSync(path.join('files', req.query.name));\n  res.end();", FS), route("fs.mkdirSync(path.join('files', path.basename(req.query.name)));\n  res.end();", FS), 'likely'],
  ['path-traversal', 'the package "send"', route("send(req, 'files/' + req.query.name).pipe(res);", "const send = require('send');\n"), route("send(req, req.query.name, { root: 'files' }).pipe(res);", "const send = require('send');\n"), 'likely'],
  ['ssrf', 'the name of another server', route("https.get({ host: req.query.host, path: '/a' }, (answer) => answer.pipe(res));", HTTPS), route("https.get({ host: 'example.com', path: '/a?q=' + encodeURIComponent(req.query.q) }, (answer) => answer.pipe(res));", HTTPS), 'likely'],
  ['ssrf', 'the name of another server in a variable', route("const options = { hostname: req.query.host, port: 443 };\n  https.request(options, (answer) => answer.pipe(res)).end();", HTTPS), route("const options = { hostname: process.env.API_HOST, port: 443 };\n  https.request(options, (answer) => answer.pipe(res)).end();", HTTPS), 'likely'],
  ['ssrf', 'a connection of its own', route("const socket = net.connect({ host: req.query.host, port: 80 });\n  socket.pipe(res);", "const net = require('net');\n"), route("const socket = net.connect({ host: 'example.com', port: 80 });\n  socket.pipe(res);", "const net = require('net');\n"), 'likely'],
  ['ssrf', 'a browser on the server', route("const { Page } = await browser;\n  await Page.navigate({ url: req.query.url });\n  res.end();", "const browser = require('chrome-remote-interface')();\n"), route("const { Page } = await browser;\n  await Page.navigate({ url: 'https://example.com/a?id=' + Number(req.query.id) });\n  res.end();", "const browser = require('chrome-remote-interface')();\n"), 'likely'],
  ['tls-check-off', 'a setting that is filled in later', node("const options = {};\noptions.rejectUnauthorized = false;\nhttps.get(options);", HTTPS), node("const options = {};\noptions.rejectUnauthorized = true;\nhttps.get(options);", HTTPS), 'confirmed'],
  ['tls-check-off', 'the package "request"', node("request({ url: 'https://example.com', strictSSL: false }, () => {});", "const request = require('request');\n"), node("request({ url: 'https://example.com', strictSSL: true }, () => {});", "const request = require('request');\n"), 'confirmed'],
  ['tls-check-off', 'a name that is not compared', node("https.get({ host: 'example.com', checkServerIdentity: () => undefined }, () => {});", HTTPS), node("https.get({ host: 'example.com', checkServerIdentity: (host, cert) => tls.checkServerIdentity(host, cert) }, () => {});", `${HTTPS}const tls = require('tls');\n`), 'confirmed'],
  ['tls-check-off', 'a function that does nothing', node("https.get({ host: 'example.com', checkServerIdentity() {} }, () => {});", HTTPS), node("https.get({ host: 'example.com', checkServerIdentity(host, cert) { if (cert.fingerprint256 !== process.env.PRINT) return new Error('other'); } }, () => {});", HTTPS), 'confirmed'],
  ['session-entry-from-input', 'an entry of the session', route('req.session[req.query.name] = req.query.value;\n  res.end();'), route("if (!['lang', 'theme'].includes(req.query.name)) return res.sendStatus(400);\n  req.session[req.query.name] = req.query.value;\n  res.end();"), 'likely'],
  ['cookie-not-secure', 'a cookie of the app', route("res.cookie('lang', 'en', { secure: false });\n  res.end();"), route("res.cookie('lang', 'en', { secure: process.env.NODE_ENV === 'production' });\n  res.end();"), 'confirmed'],
  ['html-from-variable', 'an element without JSX', "import React from 'react';\nexport const Note = ({ html }) => React.createElement('p', { dangerouslySetInnerHTML: { __html: html } });\n", "import React from 'react';\nexport const Note = ({ text }) => React.createElement('p', { className: 'note' }, text);\n", 'likely', 'src/Note.js'],
  ['html-from-variable', 'an editor', "export function insert(text) {\n  document.execCommand('insertHTML', false, text);\n}\n", "export function insert(text) {\n  document.execCommand('insertText', false, text);\n}\n", 'likely', 'src/editor.js'],
];

for (const [rule, about, flawed, clean, certainty, file = 'server.js'] of CASES) test(`${rule}: ${about}`, async () => {
  const project = (code) => makeProject({ [file]: code }, { pkg: { dependencies: { express: '^4.18.0', react: '^19.0.0' } } });
  const hits = (await runCheck(check, project(flawed))).filter((h) => h.rule === rule);
  assert.equal(hits.length, 1, 'missed, or more than one finding for one place');
  assert.equal(hits[0].certainty, certainty);
  assert.deepEqual((await runCheck(check, project(clean))).filter((h) => h.rule === rule), [], 'false alarm');
});

test('names of sessions and cookies in PHP', async () => {
  const rules = async (code) => (await runCheck(php, makeProject({ 'a.php': `<?php\nsession_start();\n${code}\n` }))).map((h) => h.rule).filter((r) => /^(session-entry-from-input|cookie-not-secure)$/.test(r));
  assert.deepEqual(await rules("$_SESSION[$_POST['name']] = $_POST['value'];"), ['session-entry-from-input']);
  assert.deepEqual(await rules("$name = $_POST['name'];\n$_SESSION[$name] = 1;"), ['session-entry-from-input']);
  assert.deepEqual(await rules("if (!in_array($_POST['name'], ['lang', 'theme'], true)) exit;\n$_SESSION[$_POST['name']] = $_POST['value'];"), []);
  assert.deepEqual(await rules("$_SESSION['lang'] = $_POST['lang'];"), []);
  assert.deepEqual(await rules("setcookie('lang', 'en', ['secure' => false]);"), ['cookie-not-secure']);
  assert.deepEqual(await rules("setcookie('lang', 'en', time() + 3600, '/', '', false);"), ['cookie-not-secure']);
  assert.deepEqual(await rules("setcookie('lang', 'en', ['secure' => true]);\nsetcookie('lang', 'en', time() + 3600, '/', '', true);"), []);
});

test('code with signs that only Babel knows is read too', async () => {
  const project = (code) => makeProject({ 'src/Note.jsx': code }, { pkg: { dependencies: { react: '^16.0.0' } } });
  const rules = async (code) => (await runCheck(check, project(code))).map((h) => h.rule).filter((r) => /^(syntax-error|html-from-variable)$/.test(r));
  assert.deepEqual(await rules("import React from 'react';\nexport default class Note extends React.Component {\n  save() { return this.props.text; }\n  render() {\n    return <p onClick={::this.save} dangerouslySetInnerHTML={{ __html: this.props.text }} />;\n  }\n}\n"), ['html-from-variable']);
  assert.deepEqual(await rules("export Note from './Note';\nexport Other, { more } from './Other';\n"), []);
  assert.deepEqual(await rules("const a = { b: 1\nconst c = 2;\n"), ['syntax-error']);
});
