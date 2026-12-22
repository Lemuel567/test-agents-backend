import assert from 'node:assert/strict';
import { test } from 'node:test';
import docs from '../src/checks/project/docs.js';
import tests from '../src/checks/project/tests.js';
import upkeep from '../src/checks/project/upkeep.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const list = async (check, files, options) => (await runCheck(check, makeProject(files, { pkg: null, ...options }))).map((h) => `${h.rule} ${h.file ?? ''}:${h.line ?? ''}`).sort();
const block = Array.from({ length: 14 }, (_, i) => `  total${i} += price${i} * amount${i};`).join('\n');

test('copied code is found once, with where the other copy is', async () => {
  const hits = await runCheck(upkeep, makeProject({ 'a.js': `function a() {\n${block}\n}\n`, 'b.js': `// second\n\nfunction b() {\n${block}\n}\n` }, { pkg: null }));
  assert.equal(hits.length, 1);
  assert.deepEqual([hits[0].rule, hits[0].file, hits[0].line], ['duplicate-code', 'b.js', 4]);
  assert.match(hits[0].note, /14 lines are the same as in a\.js, from line 2/);
  assert.deepEqual(await list(upkeep, { 'a.js': `function a() {\n${block}\n}\n`, 'b.js': `function b() {\n${block.replaceAll('price', 'cost')}\n}\n` }), []);
});

test('leftovers: merge markers, notes, commented-out code and skipped type checks', async () => {
  assert.deepEqual(await list(upkeep, { 'a.js': 'a();\n<<<<<<< HEAD\nb();\n=======\nc();\n>>>>>>> main\n' }), ['merge-conflict a.js:2']);
  assert.deepEqual(await list(upkeep, { 'a.js': 'a();\n// TODO: finish this\nb();\n' }), ['todo-notes a.js:2']);
  assert.deepEqual(await list(upkeep, { 'a.js': 'a();\nb();\nc();\n// const x = load();\n// if (x) {\n//   save(x);\n// }\nd();\n' }), ['commented-out-code a.js:4']);
  assert.deepEqual(await list(upkeep, { 'a.js': 'a();\nb();\nc();\n// This explains why the next part is needed.\n// It reads the file twice, because the first\n// time only gives the size.\nd();\n' }), []);
  assert.deepEqual(await list(upkeep, { 'a.ts': '// @ts-ignore\nconst a: any = 1;\nconst b = "any";\nconst f = (x: any): any => x;\n' }), ['type-checks-skipped a.ts:1', 'type-checks-skipped a.ts:2', 'type-checks-skipped a.ts:4', 'type-checks-skipped a.ts:4']);
});

test('apps with and without tests', async () => {
  const code = Array.from({ length: 120 }, (_, i) => `a${i}();`).join('\n');
  assert.deepEqual(await list(tests, { 'a.js': code }), ['no-tests :']);
  assert.deepEqual(await list(tests, { 'a.js': code, 'a.test.js': "test('a', () => { expect(1).toBe(1); });\n", '.github/workflows/test.yml': 'on: push' }), []);
  assert.deepEqual(await list(tests, { 'a.js': code, 'a.test.js': "test('a', () => { expect(1).toBe(1); });\n" }), ['no-ci :']);
});

test('tests that are switched off or check nothing', async () => {
  const files = { 'a.test.js': "describe('a', () => {\n  it.only('one', () => { expect(1).toBe(1); });\n  it.skip('two', () => { expect(1).toBe(1); });\n  it('three', async () => { await load(); });\n  it('four', async () => { await expectSaved(); });\n});\n", '.github/workflows/test.yml': 'on: push' };
  assert.deepEqual(await list(tests, files), ['focused-test a.test.js:2', 'skipped-test a.test.js:3', 'test-no-check a.test.js:4']);
  assert.deepEqual(await list(tests, { 'b.test.js': `const sample = "\\n  it.only('one', () => { go(); });";\ntest('uses it', () => { expect(sample).toBe(1); });\n`, '.github/workflows/test.yml': 'on: push' }), []);
  assert.deepEqual(await list(tests, { 'test_a.py': 'def test_a():\n    load()\n\ndef test_b():\n    assert load() == 1\n', '.github/workflows/test.yml': 'on: push' }), ['test-no-check test_a.py:1']);
});

test('docs and setup', async () => {
  const good = { 'README.md': '# Shop\n\nA small shop.\n\n```bash\nnpm install\nnpm start\n```\n\nSet `API_KEY` first.\n', '.gitignore': '.env\n', LICENSE: 'MIT', 'package.json': '{ "scripts": { "start": "node a.js" }, "dependencies": { "express": "^5" } }', 'a.js': 'process.env.API_KEY;\nprocess.env.PORT;\n' };
  assert.deepEqual(await list(docs, good), []);
  const { 'README.md': _r, LICENSE: _l, '.gitignore': _g, ...bad } = good;
  assert.deepEqual(rulesOf(await runCheck(docs, makeProject(bad, { pkg: null }))), ['no-gitignore', 'no-licence', 'no-readme', 'settings-not-documented']);
  assert.deepEqual(await list(docs, { ...good, 'b.js': "const example = 'const url = process.env.SHOP_URL';\n" }), []);
  assert.deepEqual(await list(docs, { ...good, 'README.md': '# Getting Started with Create React App\n\nThis project was bootstrapped with it. API_KEY' }), ['template-readme README.md:1']);
  assert.deepEqual(await list(docs, { ...good, 'package.json': '{ "dependencies": { "express": "^5" } }' }), ['no-start-command package.json:1']);
  assert.deepEqual(await list(docs, good, { assets: [{ path: 'public/hero.png', size: 4_200_000, kind: 'image' }, { path: 'public/small.png', size: 90_000, kind: 'image' }] }), ['large-image public/hero.png:']);
});
