// Packages whose licence asks for the source code of the app, or for money.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLicence } from '../src/checks/packages/licences.js';
import lists from '../src/checks/packages/lists.js';
import { makeProject, runCheck } from './helpers.js';

const lock = (packages, root = {}) => JSON.stringify({ name: 'app', lockfileVersion: 3, packages: { '': { dependencies: root }, ...packages } }, null, 2);
const app = (packages, dependencies, files = {}, extra = {}) => ({ files: { 'package-lock.json': lock(packages, dependencies), ...files }, pkg: { dependencies, ...extra } });
const strict = async ({ files, pkg = null }) => (await runCheck(lists, makeProject(files, { pkg }))).filter((h) => h.rule === 'strict-licence');
const said = async (made) => (await strict(made)).map((h) => `${h.severity} ${h.group}: ${h.note}`);

test('what licences ask for', () => {
  const kinds = {
    network: ['AGPL-3.0-or-later', 'GNU AGPLv3', 'SSPL-1.0', 'Dual Licensed - GNU AFFERO GPL 3.0 or Artifex Commercial License', ['AGPL-3.0', 'License :: OSI Approved :: GNU Affero General Public License v3 or later (AGPLv3+)']],
    copy: ['GPL-3.0', 'GPL', '(GPL-3.0-only OR LicenseRef-Commercial)', 'MIT AND GPL-3.0', 'GPL version 2 or (at your option) any later version', { type: 'GPL-2.0', url: '' }, 'http://www.gnu.org/licenses/gpl-3.0.html'],
    paid: ['CC-BY-NC-SA-4.0', 'Commercial', 'free for non-commercial use only'],
  };
  for (const [kind, texts] of Object.entries(kinds)) for (const text of texts) assert.equal(readLicence(text)?.kind, kind, JSON.stringify(text));
  const fine = ['MIT', 'Apache2', '(MIT OR GPL-3.0-or-later)', 'LGPLv3', 'LGPL-3.0-only OR GPL-2.0-only', 'GPL-2.0-only WITH Classpath-exception-2.0', 'GNU GPLv2 (with FOSS License Exception)', [{ type: 'MIT' }, { type: 'GPL' }], ['BSD-3-Clause', 'GPL-2.0-only'], 'SEE LICENSE IN LICENSE.md', 'UNLICENSED', 'free for commercial and non-commercial use', null, undefined, 7, { type: 7 }];
  for (const text of fine) assert.equal(readLicence(text), null, JSON.stringify(text));
});

test('packages in a lock file', async () => {
  const agpl = { 'node_modules/pdf-kit': { version: '1.0.0', license: 'MIT', dependencies: { mupdf: '^1.0.0' } }, 'node_modules/mupdf': { version: '1.28.6', license: 'AGPL-3.0-or-later' } };
  const [hit, ...more] = await strict(app(agpl, { 'pdf-kit': '^1.0.0' }, { 'server.js': "import { read } from 'pdf-kit/read';\nread('a.pdf');\n" }));
  assert.equal(more.length, 0);
  assert.deepEqual([hit.group, hit.severity, hit.certainty, hit.note, hit.file], ['mupdf', 'medium', 'potential', 'mupdf 1.28.6, which comes with pdf-kit', 'package-lock.json']);
  assert.match(hit.why, /AGPL-3\.0-or-later/);

  // The GPL asks for nothing as long as the code stays on the server.
  const gpl = { 'node_modules/isotope-layout': { version: '3.0.6', license: 'GPL-3.0' } };
  const needs = { 'isotope-layout': '^3.0.6' };
  assert.deepEqual(await said(app(gpl, needs, { 'server.js': "const Isotope = require('isotope-layout');\nrequire('express')();\n" })), []);
  assert.deepEqual(await said(app(gpl, needs, { 'src/Grid.jsx': "import React from 'react';\nimport Isotope from 'isotope-layout';\nexport default () => <div ref={(el) => new Isotope(el)} />;\n" })), ['low isotope-layout: isotope-layout 3.0.6']);
  assert.deepEqual(await said(app(gpl, { ...needs, electron: '^40.0.0' }, { 'main.js': "const Isotope = require('isotope-layout');\n" })), ['low isotope-layout: isotope-layout 3.0.6']);
  // pm2 starts the app, but is no part of it.
  assert.deepEqual(await said(app({ 'node_modules/pm2': { version: '6.0.0', license: 'AGPL-3.0' } }, { pm2: '^6.0.0' }, { 'server.js': "require('express')();\n" }, { scripts: { start: 'pm2 start server.js' } })), []);

  assert.deepEqual(await said(app({ 'node_modules/ag-grid-enterprise': { version: '37.0.0', license: 'Commercial' }, 'node_modules/highcharts': { version: '13.1.1', license: 'https://www.highcharts.com/license' } }, { 'ag-grid-enterprise': '^37.0.0', highcharts: '^13.0.0' }, { 'src/table.ts': "import 'ag-grid-enterprise';\nimport Highcharts from 'highcharts';\n" })), ['low ag-grid-enterprise: ag-grid-enterprise 37.0.0', 'low highcharts: highcharts 13.1.1']);
});

test('nothing to give when only the tools are strict, or when the app is open itself', async () => {
  const agpl = { 'node_modules/mupdf': { version: '1.28.6', license: 'AGPL-3.0-or-later' } };
  const needs = { mupdf: '^1.28.6' };
  const code = { 'server.js': "import * as mupdf from 'mupdf';\n" };
  assert.equal((await strict(app(agpl, needs, code))).length, 1);
  assert.deepEqual(await said({ files: { 'package-lock.json': lock({ 'node_modules/mupdf': { ...agpl['node_modules/mupdf'], dev: true } }), 'scripts/print.js': code['server.js'] }, pkg: { devDependencies: needs } }), []);
  assert.deepEqual(await said(app(agpl, needs, code, { license: 'AGPL-3.0' })), []);
  assert.deepEqual(await said(app(agpl, needs, { ...code, LICENSE: '                    GNU AFFERO GENERAL PUBLIC LICENSE\n                       Version 3, 19 November 2007\n' })), []);
  assert.equal((await strict(app(agpl, needs, { ...code, LICENSE: 'MIT License\n\nCopyright (c) 2026\n' }))).length, 1);
});

test('other languages', async () => {
  const composer = (license) => ({ files: { 'composer.json': '{ "require": { "acme/pdf": "^2.0" } }', 'composer.lock': JSON.stringify({ packages: [{ name: 'acme/pdf', version: 'v2.1.0', license }] }, null, 2) } });
  assert.deepEqual(await said(composer(['AGPL-3.0-or-later'])), ['medium acme/pdf: acme/pdf 2.1.0']);
  assert.deepEqual(await said(composer(['MIT', 'AGPL-3.0-or-later'])), []);
  assert.deepEqual(await said({ files: { 'requirements.txt': 'flask==3.1.0\nultralytics==8.3.0\n' } }), ['medium ultralytics: ultralytics 8.3.0']);
  assert.deepEqual(await said({ files: { 'requirements.txt': 'PyQt6==6.9.0\n', 'main.py': 'from PyQt6.QtWidgets import QApplication\n' } }), ['low pyqt6: pyqt6 6.9.0']);
  assert.deepEqual(await said({ files: { 'pom.xml': '<project>\n<dependencies>\n<dependency>\n<groupId>com.itextpdf</groupId>\n<artifactId>itextpdf</artifactId>\n<version>5.5.13.3</version>\n</dependency>\n</dependencies>\n</project>' } }), ['medium com.itextpdf:itextpdf: com.itextpdf:itextpdf 5.5.13.3']);
});
