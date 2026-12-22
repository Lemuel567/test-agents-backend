import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import structure from '../src/checks/project/structure.js';
import { makeProject, runCheck } from './helpers.js';

async function check(files, options) {
  const project = makeProject(files, options);
  await runCheck(js, project);
  return (await runCheck(structure, project)).map((h) => `${h.rule} ${h.file}:${h.line}`).sort();
}
const pkg = { dependencies: { express: '^4.0.0' } };
const none = { name: 'app' };

test('imports of missing files are found, working ones are not', async () => {
  const found = await check({
    'src/index.js': "import a from './a.js';\nimport b from './missing.js';\nimport c from './folder';\nimport './style.css';\nimport logo from './logo.png';\na(b, c, logo);\n",
    'src/a.js': 'export default () => 1;\n',
    'src/folder/index.js': 'export default () => 2;\n',
    'src/style.css': 'a{}',
  }, { pkg: none, assets: [{ path: 'src/logo.png', size: 10, kind: 'image' }] });
  assert.deepEqual(found, ['broken-import src/index.js:2']);
});

test('a wrong capital letter is found', async () => {
  const found = await check({ 'src/index.js': "import B from './button';\nB();\n", 'src/Button.js': 'export default () => 1;\n' }, { pkg: none });
  assert.deepEqual(found, ['wrong-case-import src/index.js:1']);
});

test('TypeScript names and shortcuts are followed', async () => {
  const found = await check({
    'tsconfig.json': '{\n // comment\n "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"], } }\n}',
    'src/index.ts': "import { a } from './a.js';\nimport { b } from '@/lib/b';\nimport { c } from '@/lib/none';\nconsole.info(a, b, c);\n",
    'src/a.ts': 'export const a = 1;\n',
    'src/lib/b.ts': 'export const b = 1;\n',
  }, { pkg: none });
  assert.deepEqual(found, ['broken-import src/index.ts:3']);
});

test('build output and ignored folders are not called missing', async () => {
  const found = await check({ '.gitignore': 'generated/\n', 'src/index.js': "import x from '../generated/client.js';\nimport y from '../dist/y.js';\nx(y);\n" }, { pkg: none });
  assert.deepEqual(found, []);
});

test('circles are found, with type-only imports left out', async () => {
  const circle = await check({ 'src/index.js': "import { a } from './a.js';\na();\n", 'src/a.js': "import { b } from './b.js';\nexport const a = () => b();\n", 'src/b.js': "import { a } from './a.js';\nexport const b = () => a();\n" }, { pkg: none });
  assert.deepEqual(circle, ['circular-imports src/a.js:1']);
  const types = await check({ 'src/index.ts': "import { a } from './a';\na();\n", 'src/a.ts': "import { b } from './b';\nexport type T = string;\nexport const a = () => b();\n", 'src/b.ts': "import type { T } from './a';\nexport const b = (): T => '';\n" }, { pkg: none });
  assert.deepEqual(types, []);
});

test('packages that are used but not listed are found', async () => {
  const found = await check({ 'src/index.js': "import express from 'express';\nimport cors from 'cors';\nimport fs from 'node:fs';\nimport path from 'path';\nexpress().use(cors());\nfs.existsSync(path.sep);\n" }, { pkg });
  assert.deepEqual(found, ['missing-dependency src/index.js:2']);
});

test('a package that only came along with another one is a small risk', async () => {
  const files = { 'src/index.js': "import express from 'express';\nimport qs from 'qs';\nexpress().use(qs);\n" };
  const lock = JSON.stringify({ packages: { 'node_modules/express': {}, 'node_modules/qs': {} } });
  assert.deepEqual(await check({ ...files, 'package-lock.json': lock }, { pkg }), ['borrowed-dependency src/index.js:2']);
  assert.deepEqual(await check({ ...files, 'yarn.lock': '"qs@npm:^6.0.0":\n  version: 6.0.0\n' }, { pkg }), ['borrowed-dependency src/index.js:2']);
  assert.deepEqual(await check({ ...files, 'pnpm-lock.yaml': 'packages:\n  qs@6.0.0: {}\n' }, { pkg }), ['missing-dependency src/index.js:2']);
});

test('packages that nothing uses are found, tools are not', async () => {
  const found = await check({ 'src/index.js': "import express from 'express';\nexpress();\n" }, { pkg: { dependencies: { express: '^4', 'left-pad': '^1', '@types/node': '^20', tailwindcss: '^3' } } });
  assert.deepEqual(found, ['unused-dependency package.json:4']);
});

test('Python files are followed as well', async () => {
  const circle = await check({ 'shop/__init__.py': '', 'shop/cart.py': 'import json\nfrom shop.prices import total\n\ndef add():\n    return total\n', 'shop/prices.py': 'from .cart import add\n\ntotal = 1\n' }, { pkg: null });
  assert.deepEqual(circle, ['circular-imports shop/cart.py:2']);
  const fine = await check({ 'shop/cart.py': 'from shop.prices import total\n', 'shop/prices.py': 'def later():\n    from .cart import add\n    return add\n\ntotal = 1\n', 'shop/json.py': 'from . import cart\n' }, { pkg: null });
  assert.deepEqual(fine, []);
});

test('one huge file is found in any language, and it is said when files cannot be followed', async () => {
  const notes = [];
  const php = makeProject({ 'index.php': `<?php\n${'$a = 1;\n'.repeat(700)}` }, { pkg: null });
  const hits = await runCheck(structure, php, { note: (text, how) => notes.push([text, how?.incomplete]) });
  assert.deepEqual(hits.map((h) => h.rule), ['one-big-file']);
  assert.match(notes[0][0], /cannot follow which PHP files/);
  assert.equal(notes[0][1], true);
});

test('files nobody loads are found, entry files are not', async () => {
  const found = await check({ 'src/index.js': "import { a } from './a.js';\na();\n", 'src/a.js': 'export const a = () => 1;\n', 'src/oldThing.js': 'export const z = () => 1;\n' }, { pkg: none });
  assert.deepEqual(found, ['unused-file src/oldThing.js:1']);
});
