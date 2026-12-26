// Where the input of visitors comes in: what counts as a request in JavaScript and TypeScript, and what only has the same name.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../src/checks/js/index.js';
import { makeProject, runCheck } from './helpers.js';

const WATCHED = /^(path-traversal|sql-injection|command-injection|ssrf|xss-from-input|command-string-building)$/;
const found = async (files) => (await runCheck(check, makeProject(files))).filter((h) => WATCHED.test(h.rule)).map((h) => h.rule);
const server = (code) => ({ 'server.js': code });

test('a type of the app that only sounds like a request', async () => {
  const client = (types) => ({ 'src/send.ts': `import axios from 'axios';\nimport { SavedRequest } from './types';\nexport const send = (request: SavedRequest) => axios.get(request.url);\n`, 'src/types.ts': types });
  assert.deepEqual(await found(client('export interface SavedRequest {\n  id: string;\n  url: string;\n}\n')), []);
  assert.deepEqual(await found(client('const shape = {};\nexport type SavedRequest = Shape<typeof shape>;\n')), []);
  assert.deepEqual(await found({ 'src/send.ts': `import axios from 'axios';\nexport const send = (request: string) => axios.get(request.url);\n` }), []);
});

test('a type of the app that is a request with more fields', async () => {
  const route = (types) => ({ 'src/route.ts': `import axios from 'axios';\nimport type { AppRequest } from './types';\nexport const preview = async (req: AppRequest, res: any) => res.json((await axios.get(req.query.url)).data);\n`, 'src/types.ts': types });
  assert.deepEqual(await found(route(`import type { Request } from 'express';\nexport interface AppRequest extends Request {\n  userId: string;\n}\n`)), ['ssrf']);
  assert.deepEqual(await found(route(`import type { Request } from 'express';\nexport type AppRequest = Request & { userId: string };\n`)), ['ssrf']);
  assert.deepEqual(await found(route(`import type { Request } from 'express';\ninterface BaseRequest extends Partial<Request> { a: string }\nexport interface AppRequest extends BaseRequest {\n  userId: string;\n}\n`)), ['ssrf']);
  assert.deepEqual(await found(route('')), ['ssrf'], 'not found in the upload');
});

test('a request with a capital letter', async () => {
  assert.deepEqual(await found(server(`const http = require('http');\nconst fs = require('fs');\nconst url = require('url');\nhttp.createServer(function (Request, Response) {\n  const { pathname } = url.parse(Request.url);\n  fs.readFile('files' + pathname, (err, data) => Response.end(data));\n}).listen(process.env.PORT);\n`)), ['path-traversal']);
  assert.deepEqual(await found(server(`const http = require('http');\nconst page = new Request('/a');\nconst fs = require('fs');\nfs.readFile('files' + Request.name, () => {});\n`)), []);
});

test('a body that arrives in pieces', async () => {
  const app = (collect, use) => server(`const http = require('http');\nconst { exec } = require('child_process');\nhttp.createServer((req, res) => {\n${collect}\n${use}\n}).listen(process.env.PORT);\n`);
  const run = `  req.on('end', () => {\n    const order = JSON.parse(body);\n    exec('convert ' + order.name, () => res.end('ok'));\n  });`;
  assert.deepEqual(await found(app(`  let body = '';\n  req.on('data', (chunk) => { body += chunk; });`, run)), ['command-injection']);
  assert.deepEqual(await found(app(`  let body = '';\n  req.on('data', (chunk) => { body += chunk.toString(); });`, run)), ['command-injection']);
  assert.deepEqual(await found(app(`  const parts = [];\n  req.on('data', (part) => parts.push(part));`, run.replace('JSON.parse(body)', 'JSON.parse(Buffer.concat(parts).toString())'))), ['command-injection']);
  assert.deepEqual(await found(app(`  let body = '';\n  req.on('data', (chunk) => { body += chunk; });`, run.replace(`'convert ' + order.name`, `'convert ' + Number(order.name)`))), []);
  // What another server answers is not what a visitor sends.
  assert.deepEqual(await found(server(`const https = require('https');\nconst { exec } = require('child_process');\nhttps.get('https://example.com/a', (answer) => {\n  let body = '';\n  answer.on('data', (chunk) => { body += chunk; });\n  answer.on('end', () => console.log(body));\n});\n`)), []);
});

test('a body that is read in a loop', async () => {
  const app = (name) => server(`const http = require('http');\nconst { exec } = require('child_process');\nhttp.createServer(async (req, res) => {\n  const parts = [];\n  for await (const part of req) parts.push(part);\n  const order = JSON.parse(Buffer.concat(parts).toString());\n  exec('convert ' + ${name}, () => res.end('ok'));\n}).listen(process.env.PORT);\n`);
  assert.deepEqual(await found(app('order.name')), ['command-injection']);
  assert.deepEqual(await found(app('Number(order.name)')), []);
});

test('things that are put on a list and taken off again', async () => {
  const app = (value) => server(`const express = require('express');\nconst { exec } = require('child_process');\nconst app = express();\napp.get('/pack', (req, res) => {\n  const names = [];\n  for (const name of req.query.names) names.push(${value});\n  exec('zip out.zip ' + names.join(' '), () => res.end('ok'));\n});\n`);
  assert.deepEqual(await found(app('name')), ['command-injection']);
  assert.deepEqual(await found(app(`'files/' + name.trim()`)), ['command-injection']);
  assert.deepEqual(await found(app('Number(name)')), []);
});

test('a field that is filled in later', async () => {
  const app = (value) => server(`const express = require('express');\nconst fs = require('fs');\nconst app = express();\napp.get('/file', (req, res) => {\n  const options = {};\n  options.file = ${value};\n  options.folder = req.query.folder;\n  fs.readFile('files/' + options.file, (err, data) => res.send(data));\n});\n`);
  assert.deepEqual(await found(app('req.query.name')), ['path-traversal']);
  assert.deepEqual(await found(app('Number(req.query.name)')), []);
  assert.deepEqual(await found(app('options.file || options.folder')), ['path-traversal'], 'a field that is made from itself');
});
