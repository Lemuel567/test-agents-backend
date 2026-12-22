import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReport } from '../src/engine/report.js';
import { scanApp, tidy } from '../src/engine/scan.js';
import { toMarkdown } from '../src/report/markdown.js';
import { makeProject } from './helpers.js';

const PASSWORD = ['Tr0ub4dor', 'and', '3'].join('-');
const KEY = `sk_${'live'}_${'a1B2c3D4e5F6g7H8i9J0k1L2'}`;
async function reportOn(files, options = {}) {
  const project = makeProject(files, { pkg: null, ...options });
  const result = await scanApp({ project }, { online: false });
  return buildReport({ name: 'Shop', project, ...result });
}
const field = (report, id) => report.fields.find((f) => f.id === id);

test('a flawed app gets a clear verdict, a clean one a good score', async () => {
  const bad = await reportOn({ 'server.js': "const app = require('express')();\napp.get('/x', (req, res) => { eval(req.query.code); res.end(); });\n" });
  assert.equal(bad.verdict.level, 'stop');
  assert.ok(bad.verdict.score < 40);
  assert.match(bad.findings[0].id, /^SENTINEL-001$/);
  const good = await reportOn({ 'add.js': 'export const add = (a, b) => a + b;\n' });
  assert.equal(field(good, 'security').score, 100);
});

test('secrets never reach the report', async () => {
  const report = await reportOn({ 'pay.js': `export const key = '${KEY}';\n`, 'config.yml': `database:\n  password: ${PASSWORD}\n` });
  assert.ok(report.findings.some((f) => f.rule === 'leaked-key'));
  assert.ok(!JSON.stringify(report).includes(KEY));
  assert.ok(!JSON.stringify(report).includes(PASSWORD));
  assert.ok(!toMarkdown(report).includes(KEY));
});

test('a field without its most important check gets no score', async () => {
  const report = await reportOn({ 'package.json': '{"dependencies":{"express":"4.0.0"}}' });
  assert.equal(field(report, 'dependencies').score, null);
  assert.equal(field(report, 'dependencies').status, 'partial');
  assert.match(field(report, 'dependencies').why, /switched off/);
  assert.equal(field(report, 'web').status, 'not-checked');
});

test('accessibility is only scored when something on a screen was checked', async () => {
  const server = await reportOn({ 'server.js': "import express from 'express';\nexpress().listen(3000);\n" });
  assert.deepEqual([field(server, 'accessibility').status, field(server, 'accessibility').score], ['not-checked', null]);
  const page = await reportOn({ 'Card.jsx': "export const Card = ({ name }) => <h2>{name}</h2>;\n" });
  assert.equal(field(page, 'accessibility').status, 'checked');
});

test('the checked app cannot change the Markdown report', async () => {
  const name = 'x`](https://evil.example)\n# Fake heading <img src=x>.js';
  const report = await reportOn({ [name]: "const app = require('express')();\napp.get('/x', (req, res) => { eval(req.query.code); /* ``` */ res.end(); });\n" });
  const text = toMarkdown({ ...report, app: { ...report.app, name: '# Hi <script>alert(1)</script> [a](b)' } });
  assert.ok(!/^# Fake/m.test(text));
  assert.match(text, /^# Report: \\# Hi \\<script\\>/);
  const fences = text.split('\n').filter((l) => /^`{3,}$/.test(l));
  assert.equal(fences.length % 2, 0);
});

test('tests and examples do not count like the app itself', () => {
  const project = makeProject({ 'test/a.test.js': 'x', 'examples/a.js': 'x', 'src/a.js': 'x' });
  const at = (rule, file) => ({ rule, file, line: 1, certainty: 'confirmed' });
  const kept = tidy([at('code-from-input', 'test/a.test.js'), at('leaked-key', 'test/a.test.js'), at('code-from-input', 'examples/a.js'), at('long-function', 'examples/a.js'), at('code-from-input', 'src/a.js'), at('code-from-input', 'src/a.js'), at('code-from-text', 'src/a.js')], project);
  assert.deepEqual(kept.map((h) => `${h.rule} ${h.file} ${h.certainty}`), ['leaked-key test/a.test.js potential', 'code-from-input examples/a.js potential', 'code-from-input src/a.js confirmed']);
});
