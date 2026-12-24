import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pageLibraries } from '../src/checks/packages/page-libraries.js';
import problems from '../src/checks/packages/problems.js';
import versions from '../src/checks/packages/versions.js';
import { beginsAsLibrary, librariesInAddresses, librariesInFile } from '../src/engine/libraries.js';
import { projectFromFolder } from '../src/engine/source.js';
import { makeProject, runCheck } from './helpers.js';

const short = (list) => list.map((x) => `${x.name} ${x.range ?? x.version}`).join(', ');

test('addresses of public file hosts name the library and its version', () => {
  const cases = [
    ['https://code.jquery.com/jquery-3.3.1.slim.min.js', 'jquery 3.3.1'],
    ['//code.jquery.com/ui/1.12.1/jquery-ui.min.js', 'jquery-ui 1.12.1'],
    ['https://cdnjs.cloudflare.com/ajax/libs/twitter-bootstrap/4.3.1/js/bootstrap.min.js', 'bootstrap 4.3.1'],
    ['https://cdnjs.cloudflare.com/ajax/libs/angular.js/1.5.8/angular.min.js', 'angular 1.5.8'],
    ['https://cdnjs.cloudflare.com/ajax/libs/moment.js/2.18.1/moment-with-locales.min.js', 'moment 2.18.1'],
    ['https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', 'three 0.128.0'],
    ['https://ajax.googleapis.com/ajax/libs/jquery/1.11.0/jquery.min.js', 'jquery 1.11.0'],
    ['https://ajax.googleapis.com/ajax/libs/angularjs/1.2.0/angular.min.js', 'angular 1.2.0'],
    ['https://maxcdn.bootstrapcdn.com/bootstrap/3.3.7/js/bootstrap.min.js', 'bootstrap 3.3.7'],
    ['https://ajax.aspnetcdn.com/ajax/jQuery/jquery-1.9.1.min.js', 'jquery 1.9.1'],
    ['https://cdn.datatables.net/1.10.16/js/jquery.dataTables.min.js', 'datatables.net 1.10.16'],
    ['https://cdn.ckeditor.com/4.16.0/standard/ckeditor.js', 'ckeditor4 4.16.0'],
    ['https://cdn.socket.io/socket.io-2.0.4.js', 'socket.io-client 2.0.4'],
    ['https://cdn.plot.ly/plotly-1.52.2.min.js', 'plotly.js 1.52.2'],
    ['https://cdn.jsdelivr.net/npm/vue@2.5.17/dist/vue.min.js', 'vue 2.5.17'],
    ['https://cdn.jsdelivr.net/npm/vue@2', 'vue 2'],
    ['https://cdn.jsdelivr.net/npm/@popperjs/core@2.11.8/dist/umd/popper.min.js', '@popperjs/core 2.11.8'],
    ['https://cdn.jsdelivr.net/combine/npm/jquery@3.2.1,npm/bootstrap@3.3.7/dist/js/bootstrap.min.js', 'jquery 3.2.1, bootstrap 3.3.7'],
    ['https://unpkg.com/react@16/umd/react.production.min.js', 'react 16'],
    ['https://unpkg.com/lodash@4.17.4', 'lodash 4.17.4'],
    // These sound new, and stay what they were.
    ['http://code.jquery.com/jquery-latest.min.js', 'jquery 1.11.1'],
    ['https://ajax.googleapis.com/ajax/libs/jquery/1/jquery.min.js', 'jquery 1.11.1'],
    ['https://cdn.plot.ly/plotly-latest.min.js', 'plotly.js 1.58.5'],
    // Nothing can be said about these.
    ['https://cdn.jsdelivr.net/npm/vue', ''],
    ['https://unpkg.com/vue@next', ''],
    ['https://maxcdn.bootstrapcdn.com/bootstrap/3.3.7/css/bootstrap.min.css', ''],
    ['https://cdnjs.cloudflare.com/ajax/libs/some-small-plugin/1.0.0/plugin.min.js', ''],
    ['https://cdn.jsdelivr.net/gh/someone/something@1.0.0/x.js', ''],
    ['https://shop.example/jquery-1.0.0.js', ''],
  ];
  for (const [address, expected] of cases) assert.equal(short(librariesInAddresses(`<script src="${address}"></script>`)), expected, address);
});

test('a copy is known by what stands at the top of it', () => {
  const cases = [
    ['jquery.min.js', '/*! jQuery v1.9.1 | (c) 2005, 2012 jQuery Foundation, Inc. | jquery.org/license */', 'jquery 1.9.1'],
    ['jquery.min.js', '/*! jQuery v1.7 jquery.com | jquery.org/license */', 'jquery 1.7.0'],
    ['jq.js', '/*!\n * jQuery JavaScript Library v1.4.2\n * http://jquery.com/\n *\n * Copyright 2010, John Resig', 'jquery 1.4.2'],
    ['a.js', '/*!\n * jQuery JavaScript Library v3.5.1 -ajax,-ajax/jsonp\n * https://jquery.com/\n */', 'jquery 3.5.1'],
    ['a.js', '/*! jQuery UI - v1.10.4 - 2014-02-16\n* http://jqueryui.com', 'jquery-ui 1.10.4'],
    ['a.js', '/*!\n * Bootstrap v3.3.7 (http://getbootstrap.com)\n * Copyright 2011-2016 Twitter, Inc.', 'bootstrap 3.3.7'],
    ['a.js', '/* ========================\n * Bootstrap: affix.js v3.1.1\n * http://getbootstrap.com', 'bootstrap 3.1.1'],
    ['a.js', '/* ========================\n * bootstrap-transition.js v2.2.2\n * http://twitter.github.com', 'bootstrap 2.2.2'],
    ['a.js', '/*\n AngularJS v1.2.0\n (c) 2010-2012 Google, Inc. http://angularjs.org\n License: MIT\n*/', 'angular 1.2.0'],
    ['a.js', '/**\n * @license\n * Lo-Dash 2.4.1 (Custom Build) lodash.com/license', 'lodash 2.4.1'],
    ['lodash.min.js', '/**\n * @license\n * Lodash lodash.com/license | Underscore.js 1.8.3 underscorejs.org/LICENSE\n */\n;(function(){var T,Q="4.17.4",R=200;', 'lodash 4.17.4'],
    ['a.js', '//     Underscore.js 1.8.3\n//     http://underscorejs.org', 'underscore 1.8.3'],
    ['a.js', '//! moment.js\n//! version : 2.18.1\n//! authors : Tim Wood', 'moment 2.18.1'],
    ['a.js', '/*!\n * Chart.js\n * http://chartjs.org/\n * Version: 2.7.2\n', 'chart.js 2.7.2'],
    ['a.js', '/** @license React v16.8.6\n * react-dom.production.min.js\n *\n * Copyright (c) Facebook', 'react-dom 16.8.6'],
    ['a.js', '/*!\n * Vue.js v2.6.10\n * (c) 2014-2019 Evan You', 'vue 2.6.10'],
    ['app.js', '/*! jQuery v3.4.1 | (c) JS Foundation and other contributors */\nvar a;\n/*!\n  * Bootstrap v4.3.1 (https://getbootstrap.com/)\n */', 'jquery 3.4.1, bootstrap 4.3.1'],
    // The name of the file, and what the code says about itself
    ['js/jquery-1.8.3.min.js', 'eval(1)', 'jquery 1.8.3'],
    ['js/toastr.min.js', '!function(e){var t={success:i,version:"2.1.4",warning:a}}', 'toastr 2.1.4'],
    ['js/vue.global.prod.js', 'const Fr="3.0.0",Tr="http:/";', 'vue 3.0.0'],
    ['js/ckeditor.js', 'f={timestamp:"L0QA",version:"4.16.0 (Standard)",revision:"1"}', 'ckeditor4 4.16.0'],
    ['js/dropzone.js', '{version:"3.6.5",mode:"global"};{version:"5.7.0"}', 'dropzone 5.7.0'],
    ['js/prism.js', 'var Prism={}', ''],
    ['js/quill.js', '{version:"1.0.0"};{version:"2.0.0"}', ''],
    // Not the library itself
    ['jquery.form-helper.js', '/*!\n * Form helper 1.0. Needs jQuery v1.7 or later. (c) 2012 Ann */', ''],
    ['a.js', '/* jQuery v1.7+ is needed for this plug-in */', ''],
    ['a.js', '/**\n * lodash 3.0.0 (Custom Build) <https://lodash.com/>\n * Build: `lodash modularize modern exports="npm"`', ''],
    ['a.js', '/** @license React v16.8.6\n * react-is.production.min.js\n', ''],
    ['jquery.js', '/*!\n * jQuery JavaScript Library v1.12.4-wp\n * http://jquery.com/', ''],
    ['jquery.ui.widget.js', '/*! jQuery UI - v1.12.1+CommonJS - 2018-02-10\n * http://jqueryui.com', ''],
  ];
  for (const [file, text, expected] of cases) assert.equal(short(librariesInFile(file, text)), expected, `${file}: ${text.slice(0, 70)}`);
  // Somebody's own file with such a name says nothing about the library.
  assert.equal(short(librariesInFile('src/lib/axios.js', 'export const client = { version: "1.0.0" };', { isCopy: false })), '');
  assert.equal(beginsAsLibrary('/*!\n * jQuery JavaScript Library v1.4.2\n * http://jquery.com/'), true);
  assert.equal(beginsAsLibrary('// Loads the pictures\n/*! jQuery v1.9.1 | (c) 2005 */'), false);
});

const JQUERY = '/*! jQuery v1.11.1 | (c) 2005, 2014 jQuery Foundation, Inc. | jquery.org/license */\n!function(a,b){}(this);\n';
const found = (files, options) => {
  const { packages, unknown } = pageLibraries(makeProject(files, { pkg: null, ...options }));
  return { packages: packages.map((p) => `${p.name} ${p.range ?? p.version} ${p.use} ${p.file}:${p.line}`), unknown };
};

test('pages, scripts and lists of an app', () => {
  assert.deepEqual(found({
    'index.html': '<html>\n<!-- <script src="https://code.jquery.com/jquery-1.0.4.js"></script> -->\n<script src="https://code.jquery.com/jquery-3.3.1.min.js"></script></html>',
    'views/old.blade.php': '{{-- <script src="https://code.jquery.com/jquery-1.0.3.js"></script> --}}\n<!--[if lt IE 9]><script src="https://code.jquery.com/jquery-1.0.5.js"></script><![endif]-->',
    'views/top.php': '<?php\n?>\n<script src="//maxcdn.bootstrapcdn.com/bootstrap/3.3.7/js/bootstrap.min.js"></script>',
    'app.py': 'PAGE = """\n<script src="https://unpkg.com/vue@2.5.17"></script>\n"""',
    'static/js/jquery.min.js': JQUERY,
    'static/js/all.js': `var start = 1;\n${JQUERY}`,
    'static/js/jq.js': '/*! jQuery v1.9.1 | (c) 2005, 2012 jQuery Foundation, Inc. | jquery.org/license */\n!function(){}();',
    'static/js/prism.min.js': 'var Prism={}',
    'src/axios.js': "import axios from 'axios';\nexport default axios.create({ version: '1.0.0' });",
    'test/page.html': '<script src="https://code.jquery.com/jquery-1.0.1.js"></script>',
    'docs/index.html': '<script src="https://code.jquery.com/jquery-1.0.2.js"></script>',
    'wp-includes/js/jquery/jquery.min.js': JQUERY,
    'staticfiles/admin/js/vendor/jquery/jquery.js': JQUERY,
  }), {
    packages: ['jquery 3.3.1 link index.html:3', 'bootstrap 3.3.7 link views/top.php:3', 'vue 2.5.17 link app.py:2', 'jquery 1.11.1 copy static/js/jquery.min.js:1', 'jquery 1.11.1 part static/js/all.js:2', 'jquery 1.9.1 copy static/js/jq.js:1'],
    unknown: ['static/js/prism.min.js'],
  });
});

test('what a tool built from the package list is not named twice', () => {
  const pkg = { dependencies: { jquery: '^1.11.0' } };
  // One large script holds the packages of the list. A file of its own can be an old copy that nobody updates.
  assert.deepEqual(found({ 'public/app.js': JQUERY, 'public/jquery.js': JQUERY }, { pkg }).packages, ['jquery 1.11.1 copy public/jquery.js:1']);
  assert.deepEqual(found({ 'public/jquery.js': JQUERY }, { pkg: { dependencies: { jquery: '1.11.1' } } }).packages, []);
});

test('bower.json, libman.json and WebJars', () => {
  const bower = JSON.stringify({ dependencies: { angular: '~1.2.0', jquery: '1.9.1', 'my-own-thing': '1.0.0', moment: '*', lodash: 'someone/lodash#1.0.0' } }, null, 2);
  assert.deepEqual(found({ 'bower.json': bower }).packages, ['angular ~1.2.0 list bower.json:3', 'jquery 1.9.1 list bower.json:4']);
  // The installed copy says which version it is.
  assert.deepEqual(found({ 'bower.json': bower, 'js/angular.js': '/**\n * @license AngularJS v1.2.9\n * (c) 2010-2014 Google' }).packages, ['angular 1.2.9 copy js/angular.js:1', 'jquery 1.9.1 list bower.json:4']);
  const libman = JSON.stringify({ defaultProvider: 'cdnjs', libraries: [{ library: 'twitter-bootstrap@4.1.0', destination: 'wwwroot/lib' }, { library: 'tiny-thing@1.0.0' }, { provider: 'unpkg', library: '@acme/thing@2.0.0' }, null, 'x'] }, null, 2);
  assert.deepEqual(found({ 'libman.json': libman }).packages, ['bootstrap 4.1.0 list libman.json:5', '@acme/thing 2.0.0 list libman.json:13']);
  const pom = '<project>\n<dependencies>\n<dependency>\n<groupId>org.webjars</groupId>\n<artifactId>jquery</artifactId>\n<version>3.4.1-1</version>\n</dependency>\n</dependencies>\n</project>';
  assert.deepEqual(found({ 'pom.xml': pom }).packages.map((p) => p.replace(/:\d+$/, '')), ['jquery 3.4.1 list pom.xml']);
  for (const [name, text] of [['bower.json', '[1]'], ['bower.json', '{"dependencies":3}'], ['libman.json', 'null'], ['libman.json', '{"libraries":{"library":5}}'], ['libman.json', '{']]) assert.deepEqual(found({ [name]: text, 'a.html': '<p>x</p>' }).packages, [], text);
});

test('only well-known libraries are read from a folder with code of others', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sentinel-copies-'));
  try {
    const files = {
      'index.html': '<script src="vendor/jquery/jquery.min.js"></script>',
      'vendor/jquery/jquery.min.js': JQUERY, 'vendor/jquery/notes.js': 'var x;', 'vendor/jquery/src/jquery.js': JQUERY,
      'bower_components/angular/angular.js': '/**\n * @license AngularJS v1.2.9\n * (c) 2010', 'node_modules/jquery/dist/jquery.js': JQUERY,
      'php/vendor/autoload.php': '<?php', 'php/vendor/some/tool/js/jquery.min.js': JQUERY, 'php/index.php': '<?php echo 1;',
    };
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.join(dir, path.dirname(name)), { recursive: true });
      await writeFile(path.join(dir, name), text);
    }
    const project = await projectFromFolder(dir);
    assert.deepEqual(project.copies.map((f) => f.path).sort(), ['bower_components/angular/angular.js', 'vendor/jquery/jquery.min.js']);
    assert.equal(project.all.some((f) => f.path.includes('vendor')), false);
    assert.deepEqual(pageLibraries(project).packages.map((p) => `${p.name} ${p.version}`).sort(), ['angular 1.2.9', 'jquery 1.11.1']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---- The lookup, with a local stand-in for the npm registry ----

const LATEST = { jquery: '4.0.0', bootstrap: '5.3.8', angular: '1.8.3', moment: '2.30.1', vue: '3.5.0' };
const KNOWN = {
  jquery: [['Runs text as code', '>=1.0.3 <3.5.0', 'medium'], ['Older trouble', '<1.9.0', 'medium']],
  bootstrap: [['Tooltip trouble', '<=3.4.1', 'medium'], ['Carousel trouble', '>=4.0.0 <4.3.1', 'medium']],
  angular: [['Slow pattern', '>=1.0.0 <=1.8.3', 'high']],
  moment: [['Slow dates', '<2.19.3', 'high'], ['Slow dates again', '>=2.18.0 <2.29.4', 'high']],
};
let server;
let services;
before(async () => {
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const send = (value, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (req.url.endsWith('/advisories/bulk')) return send(Object.fromEntries(Object.entries(KNOWN).filter(([name]) => name in JSON.parse(body)).map(([name, list]) => [name, list.map(([title, range, severity], i) => ({ id: `${name}${i}`, url: `https://github.com/advisories/GHSA-${name.slice(0, 4)}-000${i}`, title, severity, vulnerable_versions: range }))])));
    const tags = /^\/-\/package\/([^/]+)\/dist-tags$/.exec(req.url)?.[1];
    return LATEST[tags] ? send({ latest: LATEST[tags] }) : send('Not Found', 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  services = { npm: base, pypi: `${base}/none`, osv: `${base}/none`, osvFiles: `${base}/none` };
});
after(() => server.close());

async function lookUp(files) {
  const notes = [];
  const hits = await runCheck(problems, makeProject(files, { pkg: null }), { services, note: (text) => notes.push(text) });
  return { hits, notes };
}

test('a page that loads an old library', async () => {
  const { hits, notes } = await lookUp({ 'index.html': '<script src="https://code.jquery.com/jquery-1.11.1.min.js"></script>\n<script src="https://unpkg.com/vue@3"></script>' });
  assert.equal(hits.length, 1);
  const [hit] = hits;
  assert.deepEqual([hit.rule, hit.group, hit.title, hit.severity, hit.certainty, hit.file, hit.line], ['vulnerable-package', 'page:jquery', 'Your pages load jquery 1.11.1, which has 1 known security problem', 'medium', 'confirmed', 'index.html', 1]);
  assert.equal(hit.fix, 'Change the address so that it loads jquery 3.5.0 or later. If the tag has an integrity value, use the one that belongs to the new file. Some things work differently in version 3, so read its upgrade guide first. The plug-in jQuery Migrate shows what has to change in your code. Test the pages afterwards.');
  // "vue@3" always loads the newest one, and nothing was said about a lock file.
  assert.deepEqual(notes, []);
});

test('several old copies of one library are one finding', async () => {
  const { hits, notes } = await lookUp({ 'js/jquery-1.8.3.js': 'x()', 'js/jquery.min.js': JQUERY, 'js/plugins.js': `var a;\n${JQUERY}`, 'js/prism.min.js': 'var Prism={}' });
  assert.equal(new Set(hits.map((h) => h.group)).size, 1);
  assert.equal(hits[0].title, 'jquery 1.8.3 and 1.11.1 have 2 known security problems');
  assert.deepEqual(hits.map((h) => `${h.file} ${h.certainty}`).sort(), ['js/jquery-1.8.3.js likely', 'js/jquery.min.js confirmed', 'js/plugins.js confirmed']);
  assert.match(hits[0].fix, /^Replace the file in your app with jquery 3\.5\.0 or later\. Where jquery is part of a larger file, update it where that file is made: jquery 3\.5\.0 or later\. Then make the file again\./);
  assert.deepEqual(notes, ['Library files that do not say their version were not looked up: js/prism.min.js.']);
});

test('the version to go to has no known problems itself', async () => {
  const page = (address) => ({ 'index.html': `<script src="https://unpkg.com/${address}"></script>` });
  assert.match((await lookUp(page('bootstrap@3.3.7'))).hits[0].fix, /loads bootstrap 5\.3\.8, the newest version\./);
  assert.match((await lookUp(page('bootstrap@4.1.0'))).hits[0].fix, /loads bootstrap 4\.3\.1 or later\./);
  assert.match((await lookUp(page('moment@2.10.0'))).hits[0].fix, /loads moment 2\.30\.1, the newest version\./, '2.19.3 has another known problem');
  assert.match((await lookUp(page('angular@1.5.8'))).hits[0].fix, /^No fixed version of angular is listed\./);
  // The same for a package on the list
  const { hits } = await lookUp({ 'package.json': '{"dependencies":{"moment":"2.10.0"}}' });
  assert.match(hits.find((h) => h.rule === 'vulnerable-package').fix, /^Update moment to 2\.30\.1, the newest version: npm install moment@2\.30\.1\./);
});

test('a library that gets no more updates counts too', async () => {
  const project = makeProject({ 'index.html': '<script src="https://ajax.googleapis.com/ajax/libs/angularjs/1.5.8/angular.min.js"></script>', 'js/vue.js': '/*!\n * Vue.js v2.6.10\n * (c) 2014-2019 Evan You' }, { pkg: null });
  const hits = await runCheck(versions, project, { now: new Date('2026-12-01') });
  assert.deepEqual(hits.map((h) => `${h.group} ${h.file}`).sort(), ['AngularJS 1 index.html', 'Vue 2 js/vue.js']);
});
