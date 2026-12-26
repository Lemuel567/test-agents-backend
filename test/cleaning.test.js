// What a replacement takes out of a text, and for which use that is enough: a file name, a page, a query or a command.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/js/index.js';
import { makeProject, runCheck } from './helpers.js';

const WATCHED = /^(path-traversal|sql-injection|command-injection|xss-from-input|command-string-building|html-from-variable|sql-string-building)$/;
const found = async (files) => (await runCheck(check, makeProject(typeof files === 'string' ? { 'server.js': files } : files, { pkg: { dependencies: { express: '^4.18.0' } } }))).filter((h) => WATCHED.test(h.rule)).map((h) => `${h.rule} ${h.certainty}`);
const route = (...lines) => `const express = require('express');\nconst fs = require('fs');\nconst path = require('path');\nconst { exec } = require('child_process');\nconst db = require('./db');\nconst app = express();\nconst DIR = path.join(__dirname, 'files');\napp.get('/a/:name', (req, res) => {\n  ${lines.join('\n  ')}\n});\n`;
const file = (value, ...before) => route(...before, `fs.readFile(path.join(DIR, ${value}), (err, data) => res.end(data));`);
const page = (value, ...before) => route(...before, `res.send(${value});`);
const command = (value, ...before) => route(...before, `exec(${value}, () => res.end());`);
const query = (value, ...before) => route(...before, `db.query(${value}, (err, rows) => res.json(rows));`);

test('a value that is only asked about does not become the result', async () => {
  const goTo = (code) => ({ 'src/go.js': `export function go(box) {\n  const next = new URLSearchParams(location.search).get('next');\n  ${code}\n}\n` });
  const sent = async (code) => (await runCheck(check, makeProject(goTo(code), { pkg: { dependencies: { react: '^19.0.0' } } }))).filter((h) => /open-redirect|xss-from-input|html-from/.test(h.rule)).map((h) => `${h.rule} ${h.certainty}`);
  assert.deepEqual(await sent('location.href = next;'), ['open-redirect likely']);
  assert.deepEqual(await sent("location.href = next && '/start';"), []);
  assert.deepEqual(await sent("location.href = next || '/start';"), ['open-redirect likely']);
  assert.deepEqual(await sent("location.href = '?next=' + next;"), []);
  assert.deepEqual(await sent('box.innerHTML = next && `<b>${next}</b>`;'), ['xss-from-input likely']);
  assert.deepEqual(await sent("box.innerHTML = next && '<b>Go on</b>';"), []);
});

test('a page that is put together piece by piece', async () => {
  const pageOf = (lines) => ({ 'src/list.js': `const escapeHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');\nexport function draw(box, names, colorOf) {\n  const html = [];\n  for (const name of names) {\n    ${lines}\n  }\n  box.innerHTML = html.join('');\n}\n` });
  const drawn = async (lines) => (await runCheck(check, makeProject(pageOf(lines), { pkg: { dependencies: { react: '^19.0.0' } } }))).filter((h) => /xss-from-input|html-from/.test(h.rule)).map((h) => `${h.rule} ${h.certainty} ${h.note}`);
  assert.deepEqual(await drawn('html.push(`<li>${escapeHtml(name)}</li>`);'), []);
  assert.deepEqual(await drawn('html.push(`<li>${name}</li>`);'), ['html-from-variable likely name is put into innerHTML']);
  assert.deepEqual(await drawn('html.push(`<li style="${colorOf(name)}">${escapeHtml(name)}</li>`);'), ['html-from-variable potential colorOf(name) is put into innerHTML, next to values that are cleaned']);
});

test('file names', async () => {
  const flawed = ['path-traversal likely'];
  assert.deepEqual(await found(file(`req.params.name`)), flawed);
  assert.deepEqual(await found(file(`req.params.name.replace(/[^\\w-]/g, '')`)), []);
  assert.deepEqual(await found(file(`req.params.name.replace(/[^\\w-]/, '')`)), flawed, 'only the first one');
  assert.deepEqual(await found(file(`req.params.name.replace(/\\s+/g, '-')`)), flawed, 'only spaces');
  assert.deepEqual(await found(file(`req.params.name.replace(/\\.\\./g, '')`)), []);
  assert.deepEqual(await found(file(`req.params.name.replaceAll('..', '')`)), []);
  assert.deepEqual(await found(file(`req.params.name.replace('../', '')`)), flawed);
  assert.deepEqual(await found(file(`req.params.name.replace(/\\.\\.\\//g, '')`)), flawed, 'can form again');
  assert.deepEqual(await found(file(`req.params.name.replace(/[/\\\\]/g, '_')`)), []);
  assert.deepEqual(await found(file(`req.params.name.split('/').pop()`)), []);
  assert.deepEqual(await found(file(`path.normalize(req.params.name).replace(/^(\\.\\.[/\\\\])+/, '')`)), []);
  assert.deepEqual(await found(file(`path.join('/', req.params.name)`)), []);
});

test('file names that are compared with something', async () => {
  const flawed = ['path-traversal likely'];
  assert.deepEqual(await found(file('req.params.name', `if (req.params.name.includes('..')) return res.sendStatus(400);`)), []);
  assert.deepEqual(await found(file('req.params.name', `if (req.params.name.indexOf('../') !== -1) return res.sendStatus(400);`)), []);
  assert.deepEqual(await found(file('req.params.name', `if (/\\.\\./.test(req.params.name)) return res.sendStatus(400);`)), []);
  assert.deepEqual(await found(file('req.params.name', `if (req.params.name.split('/').some((part) => part === '..')) return res.sendStatus(400);`)), []);
  // Neither of these keeps anyone inside the folder.
  assert.deepEqual(await found(file('req.params.name', `const links = ['a'];`, `links.unshift('..');`)), flawed);
  assert.deepEqual(await found(file('req.params.name', `if (req.params.name.startsWith('.')) return res.sendStatus(400);`)), flawed);
  assert.deepEqual(await found(route(`const full = path.resolve(DIR, req.params.name);`, `if (full.indexOf(DIR) !== 0) return res.sendStatus(400);`, `fs.readFile(full, (err, data) => res.end(data));`)), []);
  assert.deepEqual(await found(route(`const full = path.resolve(DIR, req.params.name);`, `if (full.indexOf('/') !== 0) return res.sendStatus(400);`, `fs.readFile(full, (err, data) => res.end(data));`)), ['path-traversal likely']);
  assert.deepEqual(await found(route(`const full = path.resolve(DIR, req.params.name);`, `if (!full.startsWith(DIR + path.sep)) return res.sendStatus(400);`, `fs.readFile(full, (err, data) => res.end(data));`)), []);
});

test('a switch lets only its own cases through', async () => {
  const flawed = ['path-traversal likely'];
  const read = "return fs.readFile(path.join(DIR, req.params.name), (err, data) => res.end(data));";
  assert.deepEqual(await found(route('switch (req.params.name) {', "  case 'terms.html':", "  case 'privacy.html':", `    ${read}`, '  default:', '    res.sendStatus(404);', '}')), []);
  assert.deepEqual(await found(route('switch (req.params.name) {', "  case 'terms.html':", "    return res.redirect('/terms');", '  default:', `    ${read}`, '}')), flawed, 'everything else');
  assert.deepEqual(await found(route('switch (req.params.name) {', "  case 'terms.html':", "  case 'privacy.html':", '    break;', '  default:', '    return res.sendStatus(404);', '}', read)), [], 'everything else has left');
  assert.deepEqual(await found(route('switch (req.params.name) {', "  case 'terms.html':", "    console.log('terms');", '    break;', '}', read)), flawed, 'nothing leaves');
});

test('the path of an address', async () => {
  assert.deepEqual(await found(file(`new URL(req.url, 'http://localhost').pathname`)), [], 'the browser rules for addresses take ".." out');
  assert.deepEqual(await found(file(`decodeURIComponent(new URL(req.url, 'http://localhost').pathname)`)), ['path-traversal likely']);
  assert.deepEqual(await found(file(`require('url').parse(req.url).pathname`)), ['path-traversal likely']);
});

test('text in a page', async () => {
  const flawed = ['xss-from-input likely'];
  assert.deepEqual(await found(page(`'<p>' + req.query.q + '</p>'`)), flawed);
  assert.deepEqual(await found(page(`'<p>' + req.query.q.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>'`)), []);
  assert.deepEqual(await found(page(`'<p>' + req.query.q.replace(/[<>&]/g, (c) => SIGNS[c]) + '</p>'`)), []);
  assert.deepEqual(await found(page(`'<p>' + req.query.q.replace(/\\n/g, '<br>') + '</p>'`)), flawed);
  assert.deepEqual(await found(page(`'<p>' + req.query.q.replace('<', '&lt;') + '</p>'`)), flawed, 'only the first one');
  assert.deepEqual(await found(page(`'<p>' + text + '</p>'`, `let text = req.query.q;`, `text = text.replace(/&/g, '&amp;');`, `text = text.replace(/</g, '&lt;');`)), []);
  assert.deepEqual(await found(page(`'<p>' + text + '</p>'`, `let text = req.query.q;`, `if (req.query.short) text = text.replace(/</g, '&lt;');`)), flawed, 'only sometimes');
});

test('text inside the quotes of a page', async () => {
  const flawed = ['xss-from-input likely'];
  assert.deepEqual(await found(page(`'<a title="' + req.query.q.replace(/</g, '&lt;') + '">a</a>'`)), flawed);
  assert.deepEqual(await found(page(`'<a title="' + req.query.q.replace(/"/g, '&quot;') + '">a</a>'`)), []);
  assert.deepEqual(await found(page('`<a title="${req.query.q.replace(/[<>"]/g, \'\')}">a</a>`')), []);
  assert.deepEqual(await found(page('`<a title=\'${req.query.q.replace(/[<>"]/g, \'\')}\'>a</a>`')), flawed, 'the other kind of quotes');
});

test('commands', async () => {
  const flawed = ['command-injection likely'];
  assert.deepEqual(await found(command(`'convert ' + req.query.name`)), flawed);
  assert.deepEqual(await found(command(`'convert ' + req.query.name.replace(/;/g, '')`)), flawed);
  assert.deepEqual(await found(command(`'convert ' + req.query.name.replace(/[^\\w.-]/g, '')`)), []);
  assert.deepEqual(await found(command(`'convert ' + req.query.name.replace(OTHERS, '')`, `const OTHERS = /[^a-z0-9]/gi;`)), []);
});

test('queries', async () => {
  assert.deepEqual(await found(query(`"SELECT * FROM users WHERE name = '" + req.query.name + "'"`)), ['sql-injection likely']);
  assert.deepEqual(await found(query(`"SELECT * FROM users WHERE name = '" + req.query.name.replace(/\\W/g, '') + "'"`)), []);
  // A backslash before the quote gets around this in MySQL.
  assert.deepEqual(await found(query(`"SELECT * FROM users WHERE name = '" + req.query.name.replace(/'/g, "''") + "'"`)), ['sql-injection potential']);
  assert.deepEqual(await found(query(`"SELECT * FROM users WHERE id = " + req.query.id.replace(/'/g, "''")`)), ['sql-injection likely'], 'no quotes around it');
});

test('a function of the app that cleans', async () => {
  const own = (body) => `${page(`'<p>' + tidy(req.query.q) + '</p>'`)}\nfunction tidy(text) {\n  ${body}\n}\n`;
  assert.deepEqual(await found(own(`return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');`)), []);
  assert.deepEqual(await found(own(`return String(text).replace(/\\s+/g, ' ');`)), ['xss-from-input likely']);
  const split = (body) => ({ 'server.js': `const express = require('express');\nconst { tidy } = require('./tidy');\nconst app = express();\napp.get('/', (req, res) => {\n  res.send('<p>' + tidy(req.query.q) + '</p>');\n});\n`, 'tidy.js': `exports.tidy = (text) => {\n  ${body}\n};\n` });
  assert.deepEqual(await found(split(`return text.replace(/[<>]/g, '');`)), []);
  assert.deepEqual(await found(split(`return text.replace(/[\\n]/g, '');`)), ['xss-from-input likely']);
});

test('pages in the browser', async () => {
  const pageOf = (value) => ({ 'src/page.js': `import { list } from './list.js';\nexport function show(name) {\n  document.querySelector('#name').innerHTML = ${value};\n}\n` });
  assert.deepEqual(await found(pageOf('name')), ['html-from-variable likely']);
  assert.deepEqual(await found(pageOf(`name.replace(/&/g, '&amp;').replace(/</g, '&lt;')`)), []);
  assert.deepEqual(await found(pageOf(`location.hash.slice(1)`)), ['xss-from-input likely']);
  assert.deepEqual(await found(pageOf(`location.hash.slice(1).replace(/[^\\w ]/g, '')`)), []);
});

test('calls inside calls inside calls are read quickly', async () => {
  const wrapped = `${'wrap('.repeat(14)}req.body.name${')'.repeat(14)}`;
  const code = `const wrap = (text) => \`\${text} \`.replace('(', '');\napp.post('/a', (req, res) => {\n  res.send('<b>' + ${wrapped} + '</b>');\n});\n`;
  const started = performance.now();
  await runCheck(check, makeProject({ 'server.js': code }));
  assert.ok(performance.now() - started < 3000, `took ${Math.round(performance.now() - started)} ms`);
});
