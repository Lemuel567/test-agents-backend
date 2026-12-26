// What the functions of a JavaScript app give back: input that they were handed, or input that they read themselves.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/js/index.js';
import { makeProject, runCheck } from './helpers.js';

const HEAD = `const express = require('express');\nconst fs = require('fs');\nconst path = require('path');\nconst mysql = require('mysql2');\nconst db = mysql.createPool({});\nconst app = express();\n`;
const READ = `app.get('/file', async (req, res) => {\n  fs.readFile(FILE, (err, data) => res.send(data));\n});\n`;
const FIND = `app.get('/find', async (req, res) => {\n  db.query("SELECT id FROM items WHERE name = '" + NAME + "'", (err, rows) => res.json(rows));\n});\n`;
const read = (file) => READ.replace('FILE', () => file);
const find = (name) => FIND.replace('NAME', () => name);
const WATCHED = /^(path-traversal|sql-injection|open-redirect|command-injection|xss-from-input)$/;
const found = async (files) => (await runCheck(check, makeProject(typeof files === 'string' ? { 'server.js': HEAD + files } : files))).filter((h) => WATCHED.test(h.rule)).map((h) => h.rule);

// [rule, what it is about, flawed code, clean code]
const CASES = [
  ['path-traversal', 'a function that joins what it gets', `function fileOf(name) { return path.join('files', name.trim()); }\n${read('fileOf(req.query.name)')}`, `function fileOf(name) { return path.join('files', path.basename(name)); }\n${read('fileOf(req.query.name)')}`],
  ['path-traversal', 'a function that looks at the value first', `function fileOf(name) { console.log(name); return path.join('files', name); }\n${read('fileOf(req.query.name)')}`, `function fileOf(name) { if (name.includes('..')) throw new Error('no'); return path.join('files', name); }\n${read('fileOf(req.query.name)')}`],
  ['path-traversal', 'the second of two values', `const fileOf = (folder, name) => \`\${folder}/\${name}\`;\n${read("fileOf('files', req.query.name)")}`, `const fileOf = (folder, name) => \`files/\${folder.length}\`;\n${read("fileOf('files', req.query.name)")}`],
  ['path-traversal', 'an answer that comes later', `async function fileOf(name) { const full = path.join('files', name); return full; }\n${read('await fileOf(req.query.name)')}`, `async function fileOf(name) { const full = path.join('files', String(name.length)); return full; }\n${read('await fileOf(req.query.name)')}`],
  ['path-traversal', 'a method', `class Files {\n  fileOf(name) { return 'files/' + name; }\n  read(name) { return name; }\n}\nconst files = new Files();\n${read('files.fileOf(req.query.name)')}`, `class Files {\n  fileOf(name) { return 'files/' + Number(name); }\n  read(name) { return name; }\n}\nconst files = new Files();\n${read('files.fileOf(req.query.name)')}`],
  ['sql-injection', 'a function that reads the request', `const nameOf = (req) => req.query.name;\n${find('nameOf(req)')}`, `const nameOf = (req) => Number(req.query.name);\n${find('nameOf(req)')}`],
  ['sql-injection', 'one part of an answer', `function filters(req) { return { name: req.query.name, size: Number(req.query.size) }; }\n${find('filters(req).name')}`, `function filters(req) { return { name: req.query.name, size: Number(req.query.size) }; }\n${find('filters(req).size')}`],
  ['sql-injection', 'one part of an answer that is unpacked', `function filters(req) { return { name: req.query.name, size: Number(req.query.size) }; }\n${find('name').replace('  db.', '  const { name } = filters(req);\n  db.')}`, `function filters(req) { return { name: req.query.name, size: Number(req.query.size) }; }\n${find('size').replace('  db.', '  const { size } = filters(req);\n  db.')}`],
  ['sql-injection', 'a function that calls another one', `const first = (list) => list[0];\nconst nameOf = (text) => first(text.split(','));\n${find('nameOf(req.query.names)')}`, `const count = (list) => list.length;\nconst nameOf = (text) => count(text.split(','));\n${find('nameOf(req.query.names)')}`],
  ['sql-injection', 'an answer for one case', `function nameOf(value) { if (!value) return 'all'; return value; }\n${find('nameOf(req.query.name)')}`, `function nameOf(value) { if (!value) return 'all'; return 'some'; }\n${find('nameOf(req.query.name)')}`],
  ['sql-injection', 'a value that is looked up in a list', `const NAMES = { a: 'x' };\nfunction nameOf(value) { return NAMES[value] || value; }\n${find('nameOf(req.query.name)')}`, `const NAMES = { a: 'x' };\nfunction nameOf(value) { return NAMES[value] || 'x'; }\n${find('nameOf(req.query.name)')}`],
];
for (const [rule, about, flawed, clean] of CASES) {
  test(`${rule}: ${about}`, async () => {
    assert.ok((await found(flawed)).includes(rule), 'missed');
    assert.deepEqual(await found(clean), [], 'false alarm');
  });
}

test('answers of functions in other files', async () => {
  const app = (lib, use) => ({ 'server.js': `${HEAD}const tools = require('./lib/tools');\n${use}`, 'lib/tools.js': lib });
  assert.deepEqual(await found(app(`const path = require('path');\nexports.fileOf = (name) => path.join('files', name);\n`, read('tools.fileOf(req.query.name)'))), ['path-traversal']);
  assert.deepEqual(await found(app(`const path = require('path');\nexports.fileOf = (name) => path.join('files', path.basename(name));\n`, read('tools.fileOf(req.query.name)'))), []);
  assert.deepEqual(await found(app(`function nameOf(req) { return req.body.name; }\nmodule.exports = { nameOf };\n`, find('tools.nameOf(req)'))), ['sql-injection']);
  assert.deepEqual(await found(app(`function nameOf(req) { return parseInt(req.body.name, 10); }\nmodule.exports = { nameOf };\n`, find('tools.nameOf(req)'))), []);
  // Through a third file
  const third = { ...app(`const { trimmed } = require('./text');\nexports.nameOf = (value) => trimmed(value);\n`, find('tools.nameOf(req.query.name)')), 'lib/text.js': 'exports.trimmed = (value) => value.trim();\n' };
  assert.deepEqual(await found(third), ['sql-injection']);
});

test('functions that call each other or themselves come to an end', async () => {
  assert.deepEqual(await found(`function a(x, n) { return n ? b(x, n - 1) : x; }\nfunction b(x, n) { return a(x, n); }\n${find('a(req.query.name, 3)')}`), ['sql-injection']);
  assert.deepEqual(await found(`function a(x, n) { return n ? b(x, n - 1) : 1; }\nfunction b(x, n) { return a(x, n); }\n${find('a(req.query.name, 3)')}`), []);
});

test('answers in the browser', async () => {
  const page = (next) => ({ 'src/login.js': `import { next } from './address';\nexport function done() { window.location.href = next(); }\ndocument.getElementById('x').onclick = done;\n`, 'src/address.js': next });
  assert.deepEqual(await found(page(`export const next = () => new URLSearchParams(window.location.search).get('next');\n`)), ['open-redirect']);
  assert.deepEqual(await found(page(`export const next = () => (new URLSearchParams(window.location.search).get('next') ? '/home' : '/');\n`)), []);
});
