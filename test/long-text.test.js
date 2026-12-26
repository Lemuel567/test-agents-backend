import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import { makeProject, runCheck } from './helpers.js';

const APP = { name: 'shop', private: true, scripts: { start: 'node server.js' }, dependencies: { express: '^5.0.0' } };
const PACKAGE = { name: 'trim-ends', version: '1.2.0', files: ['index.js'], license: 'MIT' };
const found = async (code, pkg = APP, name = 'server.js') => (await runCheck(js, makeProject({ [name]: code }, { pkg }))).filter((f) => f.rule === 'slow-on-long-text').map((f) => `${f.line} ${f.certainty}`);
const route = (body) => `import express from 'express';\nconst app = express();\napp.use(express.json());\nconst EDGES = /^\\s+|\\s+$/g;\napp.post('/names', (req, res) => {\n${body}\n});\n`;

test('long text from visitors goes into a pattern that gets slow', async () => {
  assert.deepEqual(await found(route("  res.json({ name: req.body.name.replace(/\\s+$/, '') });")), ['6 likely']);
  assert.deepEqual(await found(route("  const { name } = req.body;\n  if (!/^[^@]+@[^@]*[^@.]+$/.test(name)) return res.status(400).end();\n  res.json({ name });")), ['7 likely']);
  assert.deepEqual(await found(route("  const text = String(req.body.text);\n  res.json({ text: text.replace(EDGES, '') });")), ['7 likely'], 'a pattern with a name');
});

test('text that cannot be long, or a pattern that stays quick', async () => {
  assert.deepEqual(await found(route("  if (req.body.name.length > 200) return res.status(400).end();\n  res.json({ name: req.body.name.replace(/\\s+$/, '') });")), []);
  assert.deepEqual(await found(route("  res.json({ name: req.body.name.slice(0, 100).replace(/\\s+$/, '') });")), []);
  assert.deepEqual(await found(route("  res.json({ name: req.query.name.replace(/\\s+$/, '') });")), [], 'an address is short');
  assert.deepEqual(await found(route("  res.json({ name: req.body.name.replace(/\\s+/g, ' ') });")), []);
  assert.deepEqual(await found(route("  res.json({ name: 'fixed text  '.replace(/\\s+$/, '') });")), []);
  assert.deepEqual(await found("export const clean = (text) => text.replace(/\\s+$/, '');\n", APP, 'clean.js'), [], 'nobody knows what an own function gets');
});

test('a text that was cut before it was handed to another file', async () => {
  const files = (cut) => ({
    'server.js': `import express from 'express';\nimport { tidy } from './tidy.js';\nconst app = express();\napp.post('/names', (req, res) => {\n  res.json({ name: tidy(req.body.name${cut}) });\n});\n`,
    'tidy.js': "export function tidy(text) {\n  return text.replace(/\\s+$/, '');\n}\n",
  });
  const hits = async (cut) => (await runCheck(js, makeProject(files(cut), { pkg: APP }))).filter((h) => h.rule === 'slow-on-long-text').map((h) => `${h.file}:${h.line} ${h.certainty}`);
  assert.deepEqual(await hits(''), ['tidy.js:2 likely']);
  assert.deepEqual(await hits('.slice(0, 200)'), []);
});

test('an address is long enough for a pattern that is slower still', async () => {
  assert.deepEqual(await found(route("  res.json({ name: req.query.name.replace(/^\\s*(.*?)\\s*$/, '$1') });")), ['6 likely']);
});

test('a package that lies next to the app that uses it', async () => {
  const hits = async (folder, pattern = '/\\s+$/') => (await runCheck(js, makeProject({
    'packages/tidy/package.json': JSON.stringify(PACKAGE), 'packages/tidy/index.js': `export const tidy = (text) => text.replace(${pattern}, '');\n`,
    [`${folder}/package.json`]: JSON.stringify(APP), [`${folder}/server.js`]: "import express from 'express';\nexport const app = express();\n",
  }, { pkg: { name: 'all', private: true } }))).filter((h) => h.rule === 'slow-on-long-text').map((h) => `${h.file} ${h.certainty}`);
  assert.deepEqual(await hits('packages/shop'), []);
  assert.deepEqual(await hits('packages/shop', '/^\\s*(.*?)\\s*$/'), ['packages/tidy/index.js potential'], 'slow with short text too');
  assert.deepEqual(await hits('examples/shop'), ['packages/tidy/index.js potential'], 'only an example of how to use it');
});

test('a package that others build into their apps', async () => {
  const code = "const LIST = / *, */;\nmodule.exports = function names(header) {\n  return header.split(LIST);\n};\n";
  assert.deepEqual(await found(code, PACKAGE, 'index.js'), ['1 potential']);
  assert.deepEqual(await found(code, APP, 'index.js'), []);
  assert.deepEqual(await found("module.exports = () => process.version.split(/ *, */);\n", PACKAGE, 'index.js'), []);
  assert.deepEqual(await found("const STRICT = /^([^=;]+)\\s*=/;\nconst LOOSE = /^=/;\nexports.parse = (text, options) => {\n  const pattern = options.loose ? LOOSE : STRICT;\n  return pattern.exec(text);\n};\n", PACKAGE, 'index.js'), ['1 potential'], 'one of two patterns');
  assert.deepEqual(await found("class Hash {\n  constructor(text) {\n    this.source = text.trim();\n    const parts = this.source.match(/^([^-]+)-([^?]+)([?\\S*]*)$/);\n    this.kind = parts[1];\n  }\n}\nmodule.exports = Hash;\n", PACKAGE, 'index.js'), ['4 potential'], 'a field of the object');
  assert.deepEqual(await found("exports.type = (path) => {\n  const last = path.replace(/.*[/\\\\]/, '');\n  return last.length < path.length ? last : null;\n};\n", PACKAGE, 'index.js'), ['2 potential'], 'two lengths are no limit');
  assert.deepEqual(await found("const KINDS = [\n  { pattern: /^(\\d+)\\s*(\\d*)%$/, make: one },\n  { pattern: /^x$/, make: two },\n];\nexports.read = (text) => KINDS.find((kind) => kind.pattern.test(text));\n", PACKAGE, 'index.js'), ['2 potential'], 'patterns in a list');
  assert.deepEqual(await found("exports.type = (path) => {\n  if (path.length > MOST) return null;\n  return path.replace(/.*[/\\\\]/, '');\n};\n", PACKAGE, 'index.js'), []);
});
