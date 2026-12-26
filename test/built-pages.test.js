// Pages that a server puts together in its code, and addresses that a visitor chooses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import check from '../src/checks/js/index.js';
import archives from '../src/checks/text/archives.js';
import { makeProject, runCheck } from './helpers.js';

const EXPRESS = { pkg: { dependencies: { express: '^5.0.0' } } };
const pages = async (files, options = EXPRESS) => (await runCheck(check, makeProject(files, options))).filter((h) => /^(?:xss-from-input|html-from-variable)$/.test(h.rule)).map((h) => `${h.rule} ${h.certainty} ${h.line}`);
const route = (...lines) => ({ 'server.js': `const express = require('express');\nconst db = require('./db');\nconst app = express();\napp.get('/people/:id', async (req, res) => {\n  const user = await db.users.findById(req.params.id);\n${lines.map((l) => `  ${l}`).join('\n')}\n});\n` });
const stored = (line) => [`html-from-variable likely ${line}`];

test('text from the database that is written into a page as HTML', async () => {
  const flawed = {
    'in a template text': [route('res.send(`<h1>${user.name}</h1>`);'), 6],
    'joined with +': [route("res.send('<h1>' + user.name + '</h1>');"), 6],
    'in a list': [route("res.send(`<ul>${user.friends.map((f) => `<li>${f.name}</li>`).join('')}</ul>`);"), 6],
    'built step by step': [route("let html = '<ul>';", 'for (const c of user.comments) html += `<li>${c.text}</li>`;', "html += '</ul>';", 'res.end(html);'), 9],
    'collected in a list': [route('const rows = [];', 'user.comments.forEach((c) => rows.push(`<li>${c.text}</li>`));', "res.send(`<ul>${rows.join('')}</ul>`);"), 8],
    'with line ends as HTML': [route("res.send(`<p>${user.bio.replace(/\\n/g, '<br>')}</p>`);"), 6],
    'unpacked': [route('const { bio } = user;', 'res.send(`<p>${bio}</p>`);'), 7],
    'by a function of the file': [{ 'server.js': `${route('res.send(card(user));')['server.js']}function card(person) {\n  return \`<div>\${person.name}</div>\`;\n}\n` }, 6],
    'a list, by a function of the file': [{ 'server.js': `${route("res.send(`<ul>${user.friends.map(row).join('')}</ul>`);")['server.js']}const row = (friend) => \`<li>\${friend.name}</li>\`;\n` }, 6],
    'a callback': [{ 'server.js': "const express = require('express');\nconst db = require('./db');\nconst app = express();\napp.get('/', (req, res) => {\n  db.query('SELECT name FROM people', (err, rows) => {\n    res.send(`<ul>${rows.map((r) => `<li>${r.name}</li>`).join('')}</ul>`);\n  });\n});\n" }, 6],
    'Koa': [{ 'server.js': "const Koa = require('koa');\nconst db = require('./db');\nconst app = new Koa();\napp.use(async (ctx) => {\n  const user = await db.users.findOne({ id: 1 });\n  ctx.body = `<h1>${user.name}</h1>`;\n});\n" }, 6],
    'Hono': [{ 'server.js': "import { Hono } from 'hono';\nimport { db } from './db';\nconst app = new Hono();\napp.get('/', async (c) => {\n  const user = await db.users.findFirst();\n  return c.html(`<h1>${user.name}</h1>`);\n});\n" }, 6],
    'a web answer': [{ 'src/index.js': "import { db } from './db';\nexport default {\n  async fetch(request) {\n    const user = await db.users.findFirst();\n    return new Response(`<h1>${user.name}</h1>`, { headers: { 'content-type': 'text/html' } });\n  },\n};\n" }, 5],
  };
  for (const [about, [files, line]] of Object.entries(flawed)) assert.deepEqual(await pages(files), stored(line), about);
});

test('a page that is safe, or no page at all', async () => {
  const safe = {
    'cleaned': route('res.send(`<h1>${escapeHtml(user.name)}</h1>`);'),
    'a number': route('res.send(`<h1>Person ${user.id}</h1>`);'),
    'plain text': route("res.type('text').send(`<b>${user.name}</b>`);"),
    'data': route('res.json({ name: user.name });'),
    'no HTML': route('res.send(`Hello ${user.name}`);'),
    'a text of the app': route('res.send(`<title>${config.title}</title>`);'),
    'a list with cleaned names': route("res.send(`<ul>${user.friends.map((f) => `<li>${escapeHtml(f.name)}</li>`).join('')}</ul>`);"),
  };
  for (const [about, files] of Object.entries(safe)) assert.deepEqual(await pages(files), [], about);
  // Its writer cleans some values, so the others may be left out on purpose.
  assert.deepEqual(await pages(route('res.send(`<h1>${escapeHtml(user.name)}</h1><p>${user.bio}</p>`);')), ['html-from-variable potential 6']);
  // Where the value comes from can't be seen here.
  assert.deepEqual(await pages({ 'server.js': "const http = require('http');\nconst { layout } = require('./layout');\nhttp.createServer((req, res) => {\n  const list = album.files.map((file) => `<li>${file.name}</li>`).join('');\n  res.end(layout(`<ol>${list}</ol>`));\n}).listen(80);\n", 'layout.js': 'exports.layout = (body) => `<!DOCTYPE html><html><body>${body}</body></html>`;\n' }, {}), ['html-from-variable potential 5']);
});

test('what a visitor sent is still the worst case, also after some steps', async () => {
  assert.deepEqual(await pages(route("let html = '<h1>Results</h1>';", 'html += `<p>Nothing found for ${req.query.q}</p>`;', 'res.send(html);')), ['xss-from-input likely 8']);
  assert.deepEqual(await pages(route("let html = '<h1>Results</h1>';", 'html += `<p>Nothing found for ${escapeHtml(req.query.q)}</p>`;', 'res.send(html);')), []);
});

const opened = async (code, deps = {}) => (await runCheck(check, makeProject({ 'server.js': `import express from 'express';\nconst app = express();\n${code}` }, { pkg: { type: 'module', dependencies: { express: '^5.0.0', ...deps } } }))).filter((h) => h.rule === 'ssrf').map((h) => h.certainty);

test('every usual way to open an address that a visitor chose', async () => {
  const ways = {
    'WebSocket from ws': ["import WebSocket from 'ws';", (a) => `new WebSocket(${a});`],
    'socket.io client': ["import { io } from 'socket.io-client';", (a) => `io(${a});`],
    'a plain connection': ["import net from 'node:net';", (a) => `net.connect(80, ${a});`],
    'a socket that connects later': ["import net from 'node:net';", (a) => `const s = new net.Socket();\n  s.connect({ port: 80, host: ${a} });`],
    'a page as PDF': ["import wkhtmltopdf from 'wkhtmltopdf';", (a) => `wkhtmltopdf(${a}).pipe(res);`],
    'a picture for drawing': ["import { loadImage } from 'canvas';", (a) => `await loadImage(${a});`],
    'a picture to change': ["import Jimp from 'jimp';", (a) => `await Jimp.read(${a});`],
    'a news feed': ["import Parser from 'rss-parser';\nconst parser = new Parser();", (a) => `res.json(await parser.parseURL(${a}));`],
    'a preview of a link': ["import { getLinkPreview } from 'link-preview-js';", (a) => `res.json(await getLinkPreview(${a}));`],
    'needle with the method first': ["import needle from 'needle';", (a) => `await needle('get', ${a});`],
    'a proxy': ["import httpProxy from 'http-proxy';\nconst proxy = httpProxy.createProxyServer({});", (a) => `proxy.web(req, res, { target: ${a} });`],
    'a proxy as a step of Express': ["import { createProxyMiddleware } from 'http-proxy-middleware';", (a) => `createProxyMiddleware({ target: ${a} })(req, res, next);`],
  };
  const inRoute = (head, line) => `${head}\napp.get('/open', async (req, res, next) => {\n  ${line}\n});\n`;
  for (const [about, [head, line]] of Object.entries(ways)) {
    assert.deepEqual(await opened(inRoute(head, line('req.query.url'))), ['likely'], about);
    assert.deepEqual(await opened(inRoute(head, line("'https://api.example.com/a'"))), [], `${about}: always the same address`);
    assert.deepEqual(await opened(inRoute(head, `if (!ALLOWED.includes(req.query.url)) return res.status(400).end();\n  ${line('req.query.url')}`)), [], `${about}: one of a list`);
  }
});

test('files that a library unpacks and the app writes itself', async () => {
  const unpack = (line) => makeProject({ 'index.js': `const path = require('path');\nconst fs = require('fs').promises;\nconst decompressUnzip = require('decompress-unzip');\nmodule.exports = async (input, output) => {\n  const files = await decompressUnzip()(input);\n  return Promise.all(files.map((x) => {\n    const dest = path.join(output, x.path);\n    ${line}\n    return fs.writeFile(dest, x.data);\n  }));\n};\n` });
  assert.deepEqual((await runCheck(archives, unpack(''))).map((h) => `${h.rule} ${h.line}`), ['archive-path 7']);
  assert.deepEqual(await runCheck(archives, unpack("if (!dest.startsWith(output + path.sep)) throw new Error('No');")), []);
});
