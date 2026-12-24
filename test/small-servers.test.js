// Servers without a framework of their own: one function that answers every address, hapi, tRPC and cloud functions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

const DB = { 'db.js': "module.exports = new (require('pg').Pool)();\n" };
const REMOVE = "await db.query('DELETE FROM orders');";
const LOGIN = 'jwt.verify(req.headers.authorization, process.env.K)';
const http = (body, top = '') => ({
  ...DB, 'server.js': `const http = require('http');\nconst jwt = require('jsonwebtoken');\nconst db = require('./db');\n${top}\nconst server = http.createServer(async (req, res) => {\n${body}\n});\nserver.listen(3000);\n`,
});

// The addresses of an app with what SENTINEL says about the login, and what it reports about them.
async function look(files, { pkg = { dependencies: { jsonwebtoken: '^9.0.0' } } } = {}) {
  const project = makeProject(files, { pkg });
  const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(notes.filter((n) => /stopped|could not be read/.test(n.text ?? '')), []);
  const open = hits.filter((h) => h.rule === 'no-login-check' || h.rule === 'admin-no-role-check').map((h) => `${h.certainty} ${/[A-Z]+ [^ .,]\S*/.exec(h.note ?? '')?.[0].replace(/[.,]$/, '') ?? h.note}`);
  return { addresses: (project.endpoints ?? []).map((e) => `${e.method} ${e.path} ${e.login}`), open, hits, project };
}

const SERVERS = {
  'a switch on the method inside a path': [
    http(`  const { pathname } = new URL(req.url, 'http://x');\n  if (pathname === '/orders') {\n    switch (req.method) {\n      case 'GET': res.end(JSON.stringify(await db.query('SELECT * FROM orders'))); break;\n      case 'DELETE': ${REMOVE} res.end(); break;\n    }\n  }`),
    ['DELETE /orders no', 'GET /orders no'], ['likely DELETE /orders', 'potential GET /orders'],
  ],
  'a switch on the path': [
    http(`  switch (req.url) {\n    case '/':\n    case '/home': return res.end('hi');\n    case '/orders/delete': ${REMOVE} return res.end('ok');\n    default: res.statusCode = 404; res.end();\n  }`),
    ['ALL / no', 'ALL /home no', 'ALL /orders/delete no'], ['likely ALL /orders/delete'],
  ],
  'method and path in one text': [
    http("  const key = `${req.method} ${req.url}`;\n  switch (key) {\n    case 'POST /orders': await db.query('INSERT INTO orders VALUES (1)'); return res.end('ok');\n  }"),
    ['POST /orders no'], ['likely POST /orders'],
  ],
  'a pattern for the path': [
    http("  const match = req.url.match(/^\\/orders\\/(\\d+)$/);\n  if (match && req.method === 'DELETE') { await db.query('DELETE FROM orders WHERE id = $1', [match[1]]); return res.end(); }"),
    ['DELETE /orders/:id no'], ['likely DELETE /orders/:id'],
  ],
  'a login in one branch only': [
    http(`  if (req.url === '/me') { const user = ${LOGIN}; return res.end(user.name); }\n  if (req.url === '/orders' && req.method === 'DELETE') { ${REMOVE} return res.end(); }`),
    ['ALL /me yes', 'DELETE /orders no'], ['likely DELETE /orders'],
  ],
  'a login ahead of everything': [
    http("  const user = whoIs(req);\n  if (!user) { res.writeHead(401); return res.end(); }\n  if (req.url === '/orders' && req.method === 'DELETE') { await db.query('DELETE FROM orders WHERE owner = $1', [user.id]); return res.end(); }", `function whoIs(req) { return ${LOGIN}; }`),
    ['DELETE /orders yes'], [],
  ],
  'a function for every address': [
    http("  if (req.url === '/orders' && req.method === 'DELETE') return removeOrders(req, res);\n  if (req.url === '/users' && req.method === 'DELETE') return removeUsers(req, res);", `async function removeOrders(req, res) { ${REMOVE} res.end(); }\nasync function removeUsers(req, res) { const user = ${LOGIN}; await db.query('DELETE FROM users WHERE id = $1', [user.id]); res.end(); }`),
    ['DELETE /orders no', 'DELETE /users yes'], ['likely DELETE /orders'],
  ],
  'a table of functions': [
    http("  const answer = routes[req.url];\n  if (!answer) { res.statusCode = 404; return res.end(); }\n  answer(req, res);", `const routes = { '/': (req, res) => res.end('hi'), '/orders/clear': async (req, res) => { ${REMOVE} res.end(); } };`),
    ['ALL / no', 'ALL /orders/clear no'], ['likely ALL /orders/clear'],
  ],
  'Bun with routes': [
    { 'index.ts': "import { verify } from 'jsonwebtoken';\nBun.serve({ port: 3000, routes: { '/orders/:id': { GET: async (req) => Response.json(await db.query('SELECT 1')), DELETE: async (req) => { await db.run('DELETE FROM orders WHERE id = 1'); return new Response(); } }, '/health': new Response('ok') }, fetch(req) { return new Response('no', { status: 404 }); } });\n" },
    ['ALL / no', 'ALL /health unknown', 'DELETE /orders/:id no', 'GET /orders/:id no'], ['likely DELETE /orders/:id', 'potential GET /orders/:id'],
  ],
  'a Supabase function that only answers POST': [
    { 'supabase/functions/pay/index.ts': "Deno.serve(async (req) => {\n  if (req.method === 'OPTIONS') return new Response('ok');\n  if (req.method !== 'POST') return new Response('no', { status: 405 });\n  try {\n    const { id } = await req.json();\n    await db.from('orders').update({ paid: true }).eq('id', id);\n    return new Response('ok');\n  } catch (e) { return new Response('error', { status: 500 }); }\n});\n" },
    ['POST /functions/v1/pay no'], ['potential POST /functions/v1/pay'],
  ],
  'a Cloudflare Worker with a function around everything': [
    { 'src/index.js': "import { verify } from 'jsonwebtoken';\nexport default {\n  async fetch(request, env) {\n    return await handleErrors(request, async () => {\n      const url = new URL(request.url);\n      const path = url.pathname.slice(1).split('/');\n      if (path[0] === 'orders' && request.method === 'DELETE') { await env.DB.prepare('DELETE FROM orders').run(); return new Response(); }\n      return new Response('no', { status: 404 });\n    });\n  },\n};\n" },
    ['DELETE /orders no'], ['likely DELETE /orders'],
  ],
  'Cloudflare Pages': [
    { 'functions/api/orders/[id].ts': "export const onRequestDelete = async ({ env, params }) => { await env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(params.id).run(); return new Response(); };\nexport const onRequestGet = async ({ env }) => new Response('x');\n" },
    ['DELETE /api/orders/[id] no', 'GET /api/orders/[id] no'], ['potential DELETE /api/orders/[id]'],
  ],
  'a file for Vercel': [
    { 'api/orders/[id].js': "import { db } from '../../db.js';\nexport default async function handler(req, res) {\n  if (req.method === 'GET') return res.json(await db.query('SELECT 1'));\n  if (req.method === 'DELETE') { await db.query('DELETE FROM orders WHERE id = $1', [req.query.id]); return res.end(); }\n  res.status(405).end();\n}\n", 'db.js': 'export const db = {};\n' },
    ['DELETE /api/orders/[id] no', 'GET /api/orders/[id] no'], ['potential DELETE /api/orders/[id]'],
  ],
  'a Netlify function': [
    { ...DB, 'netlify/functions/remove.js': `const db = require('../../db');\nexports.handler = async (event) => {\n  if (event.httpMethod !== 'DELETE') return { statusCode: 405 };\n  ${REMOVE}\n  return { statusCode: 200 };\n};\n` },
    ['DELETE /.netlify/functions/remove no'], ['potential DELETE /.netlify/functions/remove'],
  ],
};

for (const [name, [files, addresses, open]] of Object.entries(SERVERS)) {
  test(`addresses: ${name}`, async () => {
    const found = await look(files);
    assert.deepEqual(found.addresses, addresses);
    assert.deepEqual(found.open.sort(), open);
  });
}

test('addresses: other code that starts a server or answers "fetch" is left alone', async () => {
  const express = await look({ 'server.js': "const http = require('http');\nconst express = require('express');\nconst app = express();\napp.get('/x', (req, res) => res.send('hi'));\nhttp.createServer(app).listen(3000);\n" }, { pkg: { dependencies: { express: '^5.0.0' } } });
  assert.deepEqual(express.addresses, ['GET /x no']);
  const net = await look({ ...DB, 'server.js': "const net = require('net');\nconst db = require('./db');\nnet.createServer((socket) => { db.query('DELETE FROM orders'); socket.end(); }).listen(3000);\n" });
  assert.deepEqual(net.addresses, []);
  const worker = await look({ 'sw.js': "self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('fetch', (event) => { event.respondWith(caches.match(event.request)); });\n" });
  assert.deepEqual(worker.addresses, []);
  const client = await look({ 'src/api/orders.js': "import axios from 'axios';\nexport default async function (request) { return axios.delete('/orders'); }\n", 'index.html': '<html></html>' });
  assert.deepEqual(client.addresses, []);
});

const HAPI = { pkg: { dependencies: { '@hapi/hapi': '^21.0.0', jsonwebtoken: '^9.0.0' } } };
const hapi = (settings, top = '') => ({
  ...DB, 'server.js': `const Hapi = require('@hapi/hapi');\nconst server = Hapi.server({ port: 3000 });\n${top}\nserver.route(require('./routes'));\n`,
  'routes.js': `const orders = require('./orders');\nmodule.exports = [{ method: 'DELETE', path: '/orders/{id}', ${settings} }];\n`,
  'orders.js': "const db = require('./db');\nexports.remove = async (request) => { await db.query('DELETE FROM orders WHERE id = $1', [request.params.id]); return 1; };\n",
});

test('hapi: its login settings stand in front of an address', async () => {
  const byDefault = "server.auth.default('jwt');";
  const answers = [
    [hapi('handler: orders.remove', byDefault), 'yes'],
    [hapi("options: { auth: 'jwt', handler: orders.remove }"), 'yes'],
    [hapi("config: { auth: { strategy: 'jwt', scope: ['admin'] }, handler: orders.remove }"), 'yes'],
    [hapi("options: { auth: false, handler: orders.remove }", byDefault), 'unknown'],
    [hapi("options: { auth: { mode: 'try', strategy: 'jwt' }, handler: orders.remove }", byDefault), 'no'],
    [hapi('handler: orders.remove', "server.auth.default({ strategy: 'jwt', mode: 'try' });"), 'no'],
  ];
  for (const [files, login] of answers) {
    const { addresses, hits } = await look(files, HAPI);
    assert.deepEqual(addresses, [`DELETE /orders/{id} ${login}`], files['routes.js']);
    assert.equal(hits.some((h) => h.rule === 'no-login-check'), login !== 'yes', files['routes.js']);
  }
});

test('tRPC: a procedure that nothing stands in front of', async () => {
  const pkg = { dependencies: { '@trpc/server': '^11.0.0' } };
  const app = (names, used) => ({
    'src/trpc.ts': `import { initTRPC } from '@trpc/server';\nconst t = initTRPC.create();\nexport const router = t.router;\n${names}\n`,
    'src/orders.ts': `import { ${used.includes('.') ? 't' : used}, router } from './trpc';\nexport const orders = router({\n  remove: ${used}.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => ctx.db.order.delete({ where: { id: input.id } })),\n});\n`,
  });
  const open = [app('export { t };', 't.procedure'), app('export const baseProcedure = t.procedure;', 'baseProcedure'), app('export const timedProcedure = t.procedure.use(timing);', 'timedProcedure'), app('export const publicProcedure = t.procedure;', 'publicProcedure')];
  for (const files of open) {
    const { hits } = await look(files, { pkg });
    assert.equal(hits.filter((h) => h.rule === 'no-login-check').length, 1, files['src/trpc.ts']);
  }
  const closed = [app('export const protectedProcedure = t.procedure.use(({ ctx, next }) => { if (!ctx.user) throw new TRPCError({ code: \'UNAUTHORIZED\' }); return next(); });', 'protectedProcedure'), app('export const staffProcedure = t.procedure.use(isStaff);', 'staffProcedure')];
  for (const files of closed) {
    const { hits } = await look(files, { pkg });
    assert.deepEqual(hits.filter((h) => h.rule === 'no-login-check'), [], files['src/trpc.ts']);
  }
});

const LAMBDA = "import { DeleteCommand } from '@aws-sdk/lib-dynamodb';\nexport const remove = async (event) => {\n  await db.send(new DeleteCommand({ TableName: 'orders', Key: { id: event.pathParameters.id } }));\n  return { statusCode: 204 };\n};\n";
const serverless = (event) => `service: shop\nprovider:\n  name: aws\nfunctions:\n  removeOrder:\n    handler: src/orders.remove\n    events:\n${event}\n  nightly:\n    handler: src/orders.remove\n    events:\n      - schedule: rate(1 day)\n`;

test('AWS Lambda: serverless.yml says who may call a function', async () => {
  const pkg = { dependencies: { '@aws-sdk/lib-dynamodb': '^3.0.0' } };
  const answers = [
    ["      - httpApi: 'DELETE /orders/{id}'", 'no'],
    ['      - http:\n          path: orders/{id}\n          method: delete', 'no'],
    ['      - http:\n          path: orders/{id}\n          method: delete\n          authorizer: checkToken', 'yes'],
    ['      - httpApi:\n          path: /orders/{id}\n          method: delete\n          authorizer:\n            name: users', 'yes'],
    ['      - http:\n          path: orders/{id}\n          method: delete\n          private: true', 'yes'],
  ];
  for (const [event, login] of answers) {
    const { addresses, hits } = await look({ 'src/orders.js': LAMBDA, 'serverless.yml': serverless(event) }, { pkg });
    assert.deepEqual(addresses, [`DELETE /orders/{id} ${login}`], event);
    const [hit] = hits.filter((h) => h.rule === 'no-login-check');
    assert.equal(Boolean(hit), login === 'no', event);
    if (hit) assert.match(`${hit.file}:${hit.line} ${hit.note}`, /^src\/orders\.js:2 DELETE \/orders\/\{id\}, as serverless\.yml says in line 8/);
  }
});

test('AWS Lambda: a SAM template with a login for all addresses but one, in Python', async () => {
  const event = (name, path, more = '') => `        ${name}:\n          Type: Api\n          Properties:\n            Path: ${path}\n            Method: delete\n${more}`;
  const { addresses, open } = await look({
    'template.yaml': `Transform: AWS::Serverless-2016-10-31\nResources:\n  Api:\n    Type: AWS::Serverless::Api\n    Properties:\n      StageName: prod\n      Auth:\n        DefaultAuthorizer: Users\n  Remove:\n    Type: AWS::Serverless::Function\n    Properties:\n      CodeUri: src/\n      Handler: app.handler\n      Events:\n${event('Delete', '/orders/{id}', '            RestApiId: !Ref Api\n')}${event('Open', '/open/{id}', '            Auth:\n              Authorizer: NONE\n')}`,
    'src/app.py': "import boto3\ntable = boto3.resource('dynamodb').Table('orders')\n\ndef handler(event, context):\n    table.delete_item(Key={'id': event['pathParameters']['id']})\n    return {'statusCode': 204}\n",
  }, { pkg: null });
  assert.deepEqual(addresses, ['DELETE /open/{id} no', 'DELETE /orders/{id} yes']);
  assert.deepEqual(open, ['likely DELETE /open/{id}']);
});

test('AWS Lambda: a list that is broken or not about functions does no harm', async () => {
  for (const text of ['functions: [1, 2', 'functions:\n  a: null\nprovider: aws\n', 'a: &a [*a]\n', '- 1\n- 2\n', 'Resources:\n  X:\n    Type: AWS::Serverless::Function\n', '\u0000', '']) {
    const { addresses } = await look({ 'serverless.yml': text, 'template.yaml': text, 'src/orders.js': LAMBDA });
    assert.deepEqual(addresses, [], text);
  }
});

test('imports from the top folder of the app are found, as with NODE_PATH', async () => {
  const { addresses } = await look({
    'server.js': "const express = require('express');\nconst app = express();\nconst orders = require('src/orders');\napp.delete('/orders/:id', orders.remove);\n",
    'src/orders.js': "const jwt = require('jsonwebtoken');\nconst db = require('./db');\nexports.remove = async (req, res) => { const user = jwt.verify(req.headers.authorization, process.env.K); await db.query('DELETE FROM orders WHERE id = $1 AND owner = $2', [req.params.id, user.id]); res.end(); };\n",
    'src/db.js': 'module.exports = {};\n',
  }, { pkg: { dependencies: { express: '^5.0.0', jsonwebtoken: '^9.0.0' } } });
  assert.deepEqual(addresses, ['DELETE /orders/:id yes']);
});

test('other checks know the addresses of a function that answers several of them', async () => {
  const { project } = await look(http("  if (req.url === '/orders' && req.method === 'GET') return res.end('[]');\n  if (req.url === '/orders' && req.method === 'DELETE') { await db.query('DELETE FROM orders'); return res.end(); }"));
  const starts = new Set(project.routes.map((r) => r.handler.at));
  assert.equal(starts.size, 1);
  assert.ok(project.byPath.get('server.js').text.slice([...starts][0]).startsWith('async (req, res) =>'));
});
