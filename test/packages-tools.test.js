// Which copy of a package an app gets, who brings it in, and which packages only help to make the app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportProblems } from '../src/checks/packages/findings.js';
import { pythonPackages } from '../src/checks/packages/python.js';
import { npmPackages } from '../src/checks/packages/read.js';
import { makeProject } from './helpers.js';

// "semver@6.3.1 < babel (tool)": the package, what brings it in, and whether the running app does without it
const show = (p) => `${p.name}@${p.version}${p.direct ? '' : ` < ${p.via}`}${p.dev ? ' (tool)' : ''}`;
const npm = (files) => npmPackages(makeProject(files, { pkg: null })).map(show).sort();
const python = (files) => pythonPackages(makeProject(files, { pkg: null })).map(show).sort();
const list = (own, dev = {}, more = {}) => JSON.stringify({ name: 'app', ...more, dependencies: own, devDependencies: dev });

// The app lists semver 7 itself. The package "old" gets a copy of semver 5.
const TWO = ['old@1.0.0', 'semver@5.7.1 < old', 'semver@7.5.4'];
const OWN = { old: '^1.0.0', semver: '^7.0.0' };

test('two versions of one package are told apart in every lock file', () => {
  const app = { 'package.json': list(OWN) };
  assert.deepEqual(npm({ ...app, 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/old': { version: '1.0.0', dependencies: { semver: '^5.0.0' } }, 'node_modules/semver': { version: '7.5.4' }, 'node_modules/old/node_modules/semver': { version: '5.7.1' } } }) }), TWO);
  assert.deepEqual(npm({ ...app, 'package-lock.json': JSON.stringify({ lockfileVersion: 1, dependencies: { old: { version: '1.0.0', requires: { semver: '^5.0.0' }, dependencies: { semver: { version: '5.7.1' } } }, semver: { version: '7.5.4' } } }) }), TWO);
  assert.deepEqual(npm({ ...app, 'yarn.lock': '# yarn lockfile v1\n\nold@^1.0.0:\n  version "1.0.0"\n  dependencies:\n    semver "^5.0.0"\n\nsemver@^5.0.0:\n  version "5.7.1"\n\n"semver@^7.0.0", semver@^7.3.2:\n  version "7.5.4"\n' }), TWO);
  assert.deepEqual(npm({ ...app, 'yarn.lock': '__metadata:\n  version: 8\n\n"old@npm:^1.0.0":\n  version: 1.0.0\n  resolution: "old@npm:1.0.0"\n  dependencies:\n    semver: "npm:^5.0.0"\n\n"semver@npm:^5.0.0":\n  version: 5.7.1\n\n"semver@npm:^7.0.0, semver@npm:^7.3.2":\n  version: 7.5.4\n' }), TWO);
  assert.deepEqual(npm({ ...app, 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n\npackages:\n\n  old@1.0.0:\n    resolution: {integrity: x}\n\n  semver@5.7.1:\n    resolution: {integrity: x}\n\n  semver@7.5.4:\n    resolution: {integrity: x}\n\nsnapshots:\n\n  old@1.0.0:\n    dependencies:\n      semver: 5.7.1\n\n  semver@5.7.1: {}\n\n  semver@7.5.4: {}\n" }), TWO);
  assert.deepEqual(npm({ ...app, 'bun.lock': '{ "packages": { "old": ["old@1.0.0", "", { "dependencies": { "semver": "^5.0.0" } }, "x"], "semver": ["semver@7.5.4", "", {}, "x"], "old/semver": ["semver@5.7.1", "", {}, "x"] } }' }), TWO);
});

test('pnpm says which version each app gets', () => {
  const copies = "packages:\n\n  semver@7.0.0:\n    resolution: {integrity: x}\n\n  semver@7.5.4:\n    resolution: {integrity: x}\n\n  old@1.0.0:\n    resolution: {integrity: x}\n\nsnapshots:\n\n  old@1.0.0:\n    dependencies:\n      semver: 7.5.4\n";
  const expected = ['old@1.0.0', 'semver@7.0.0', 'semver@7.5.4 < old'];
  const app = { 'package.json': list({ old: '^1.0.0', semver: '^7.0.0' }) };
  assert.deepEqual(npm({ ...app, 'pnpm-lock.yaml': `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      old:\n        specifier: ^1.0.0\n        version: 1.0.0(react@19.0.0)\n      semver:\n        specifier: ^7.0.0\n        version: 7.0.0\n\n${copies}` }), expected);
  assert.deepEqual(npm({ ...app, 'pnpm-lock.yaml': `lockfileVersion: '6.0'\n\ndependencies:\n  old:\n    specifier: ^1.0.0\n    version: 1.0.0\n  semver:\n    specifier: ^7.0.0\n    version: 7.0.0\n\n${copies}` }), expected);
  assert.deepEqual(npm({ ...app, 'pnpm-lock.yaml': `lockfileVersion: 5.4\n\nspecifiers:\n  old: ^1.0.0\n  semver: ^7.0.0\n\ndependencies:\n  old: 1.0.0\n  semver: 7.0.0\n\n${copies}` }), expected);
});

test('each app of a project gets its own copy, and other names lead to the real package', () => {
  const lock = { lockfileVersion: 3, packages: { '': {}, 'node_modules/semver': { version: '7.5.4' }, 'apps/web/node_modules/semver': { version: '6.3.1' }, 'node_modules/web': { resolved: 'apps/web', link: true }, 'node_modules/short': { name: 'string-width', version: '4.2.3' } } };
  assert.deepEqual(npm({ 'package.json': list({ short: 'npm:string-width@^4.0.0' }), 'apps/api/package.json': list({ semver: '^7.0.0' }), 'apps/web/package.json': list({ semver: '^6.0.0' }), 'package-lock.json': JSON.stringify(lock) }), ['semver@6.3.1', 'semver@7.5.4', 'string-width@4.2.3']);
  assert.deepEqual(npm({ 'package.json': list({ short: 'npm:string-width@^4.0.0' }), 'yarn.lock': '"short@npm:string-width@^4.0.0":\n  version "4.2.3"\n  dependencies:\n    strip-ansi "^6.0.0"\n\nstrip-ansi@^6.0.0:\n  version "6.0.1"\n' }), ['string-width@4.2.3', 'strip-ansi@6.0.1 < short']);
});

test('tools count as tools, whichever list they are in', () => {
  const lock = JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/react': { version: '19.0.0' }, 'node_modules/react-scripts': { version: '5.0.1', dependencies: { svgo: '1' } }, 'node_modules/svgo': { version: '1.3.2' }, 'node_modules/prettier': { version: '3.0.0', dependencies: { inner: '1' } }, 'node_modules/inner': { version: '1.0.0' } } });
  const own = { react: '19.0.0', 'react-scripts': '5.0.1', prettier: '3.0.0' };
  const app = { 'package.json': list(own), 'package-lock.json': lock, 'src/App.jsx': "import { useState } from 'react';\nexport const App = () => useState(1);\n" };
  assert.deepEqual(npm({ ...app, 'scripts/tidy.js': "import prettier from 'prettier';\nprettier.format('x');\n" }), ['inner@1.0.0 < prettier (tool)', 'prettier@3.0.0 (tool)', 'react-scripts@5.0.1 (tool)', 'react@19.0.0', 'svgo@1.3.2 < react-scripts (tool)']);
  // An app that tidies the code of its visitors really uses this one.
  assert.deepEqual(npm({ ...app, 'src/tidy.js': "import prettier from 'prettier';\nexport const tidy = (text) => prettier.format(text);\n" }), ['inner@1.0.0 < prettier', 'prettier@3.0.0', 'react-scripts@5.0.1 (tool)', 'react@19.0.0', 'svgo@1.3.2 < react-scripts (tool)']);
  assert.deepEqual(npm({ 'package.json': list({ react: '19.0.0', nodemon: '^3.0.0' }) }), ['nodemon@3.0.0 (tool)', 'react@19.0.0']);
});

test('a package on the list for development is still needed when the app itself takes it in', () => {
  const app = { 'package.json': list({}, { svelte: '5.0.0', vite: '6.0.0', express: '4.0.0', zod: '3.0.0', plop: '4.0.0' }), 'vite.config.js': "import { defineConfig } from 'vite';\nexport default defineConfig({});\n" };
  const code = { 'src/main.js': "import { mount } from 'svelte';\nmount();\n", 'src/about.ts': "import type { Infer } from 'zod';\nexport type A = Infer<string>;\n", 'mock-server.js': "import express from 'express';\nexpress().listen(1);\n", 'src/make.js': "/** @param {import('plop').Api} plop */\nexport const make = (plop) => plop;\n", 'examples/a.js': "import 'express';\n" };
  assert.deepEqual(npm({ ...app, ...code }), ['express@4.0.0 (tool)', 'plop@4.0.0 (tool)', 'svelte@5.0.0', 'vite@6.0.0 (tool)', 'zod@3.0.0 (tool)']);
});

test('a package that the app needs can bring in tools', () => {
  const lock = JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/bcrypt': { version: '5.0.0', dependencies: { '@mapbox/node-pre-gyp': '1', small: '1' } }, 'node_modules/@mapbox/node-pre-gyp': { version: '1.0.0', dependencies: { tar: '6', small: '1' } }, 'node_modules/tar': { version: '6.0.0' }, 'node_modules/small': { version: '1.0.0' } } });
  const files = { 'package.json': list({ bcrypt: '5.0.0' }), 'package-lock.json': lock };
  assert.deepEqual(npm(files), ['@mapbox/node-pre-gyp@1.0.0 < bcrypt (tool)', 'bcrypt@5.0.0', 'small@1.0.0 < bcrypt', 'tar@6.0.0 < bcrypt (tool)']);
  const problem = (id, severity) => ({ id, title: `Trouble ${id}`, severity, isRated: true, isHarmful: false, score: null, vector: null, url: null, fix: null });
  const all = npmPackages(makeProject(files, { pkg: null }));
  const hits = [];
  reportProblems([['tar', 'critical'], ['small', 'medium']].map(([name, severity]) => ({ ecosystem: 'npm', package: all.find((p) => p.name === name), list: [problem(name, severity)] })), (hit) => hits.push(hit));
  assert.deepEqual(hits.map((h) => [h.title, h.severity]).sort(), [
    ['bcrypt brings in small, which has 1 known security problem', 'low'],
    ['bcrypt brings in tar, which has 1 known security problem, in tools for making or installing the app', 'low'],
  ]);
  assert.notEqual(hits[0].group, hits[1].group);
  assert.match(hits.find((h) => /tar/.test(h.title)).why, /rated low here, because the running app does not use the package\.$/);
});

test('Python: lists and groups for the makers of an app', () => {
  assert.deepEqual(python({ 'requirements.txt': 'flask==2.0.1\nblack==22.1.0\n', 'requirements-dev.txt': 'pytest==7.0.0\nflask==2.0.1\nfaker==1.0\n', 'docs/requirements.txt': 'myst==1.0\n' }), ['black@22.1.0 (tool)', 'faker@1.0 (tool)', 'flask@2.0.1', 'myst@1.0 (tool)', 'pytest@7.0.0 (tool)']);
  // An app that tidies the code of its visitors really uses this one.
  assert.deepEqual(python({ 'requirements.txt': 'black==22.1.0\n', 'app.py': 'import black\n\nprint(black.format_str("x", mode=black.Mode()))\n' }), ['black@22.1.0']);
  assert.deepEqual(python({ 'pyproject.toml': '[build-system]\nrequires = ["setuptools==61.0", "wheel"]\n\n[project]\nname = "app"\nclassifiers = ["Programming Language :: Python"]\ndependencies = ["flask==2.0.1", "requests>=2"]\n\n[project.optional-dependencies]\npdf = [\n  "pypdf==3.0.0",\n]\ntest = ["faker==1.0"]\n\n[dependency-groups]\ndev = [\n    "ipython==8.0.0",  # shell\n]\n' }), ['faker@1.0 (tool)', 'flask@2.0.1', 'ipython@8.0.0 (tool)', 'pypdf@3.0.0', 'setuptools@61.0 (tool)']);
  assert.deepEqual(python({ 'pyproject.toml': '[tool.poetry.dependencies]\npython = "^3.11"\nflask = "2.0.1"\nrequests = "^2.0"\n\n[tool.poetry.group.dev.dependencies]\nfaker = "1.0"\n' }), ['faker@1.0 (tool)', 'flask@2.0.1']);
});

test('Python: lock files say what only the tools bring in', () => {
  const uv = '[[package]]\nname = "app"\nversion = "0.1.0"\nsource = { virtual = "." }\ndependencies = [\n    { name = "flask" },\n]\n\n[[package]]\nname = "flask"\nversion = "2.0.1"\nsource = { registry = "x" }\ndependencies = [\n    { name = "click" },\n]\n\n[[package]]\nname = "click"\nversion = "8.0.0"\n\n[[package]]\nname = "faker"\nversion = "1.0"\ndependencies = [\n    { name = "click" },\n    { name = "text-unidecode" },\n]\n\n[[package]]\nname = "text-unidecode"\nversion = "1.3"\n';
  const project = '[project]\nname = "app"\ndependencies = [\n  "flask",\n]\n\n[dependency-groups]\ndev = ["faker"]\n';
  const EXPECTED = ['click@8.0.0 < click', 'faker@1.0 (tool)', 'flask@2.0.1', 'text-unidecode@1.3 < text-unidecode (tool)'];
  const nested = (files) => pythonPackages(makeProject(files, { pkg: null })).map((p) => show({ ...p, via: p.name })).sort();
  assert.deepEqual(nested({ 'pyproject.toml': project, 'uv.lock': uv }), EXPECTED);
  const poetry = '[[package]]\nname = "flask"\nversion = "2.0.1"\ndescription = "x"\n\n[package.dependencies]\nclick = ">=8.0"\n\n[[package]]\nname = "click"\nversion = "8.0.0"\ndescription = "x"\n\n[[package]]\nname = "faker"\nversion = "1.0"\ndescription = "x"\n\n[package.dependencies]\ntext-unidecode = "1.3"\n\n[[package]]\nname = "text-unidecode"\nversion = "1.3"\ndescription = "x"\n';
  assert.deepEqual(nested({ 'pyproject.toml': '[tool.poetry.dependencies]\nflask = "^2.0"\n\n[tool.poetry.group.test.dependencies]\nfaker = "*"\n', 'poetry.lock': poetry }), EXPECTED);
  assert.deepEqual(nested({ 'poetry.lock': '[[package]]\nname = "faker"\nversion = "1.0"\ncategory = "dev"\n\n[[package]]\nname = "flask"\nversion = "2.0.1"\ngroups = ["main", "dev"]\n\n[[package]]\nname = "sure"\nversion = "2.0"\ngroups = ["dev"]\n' }).map((x) => x.replace(/ < [\w-]+/, '')), ['faker@1.0 (tool)', 'flask@2.0.1', 'sure@2.0 (tool)']);
});
