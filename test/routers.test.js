// The addresses of apps that are not made with Express in the usual way: Fastify, Hono, Koa, Elysia, NestJS, classes,
// and frameworks in which a file is an address (SvelteKit, Nuxt, Remix, Astro, Next.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import { routesOfFile } from '../src/checks/js/file-routes.js';
import api from '../src/checks/project/api.js';
import { makeProject, runCheck } from './helpers.js';

const db = { 'src/lib/db.ts': 'export const db: any = {};\n' };
const APPS = {
  'fastify plugin files with prefix, hook in the parent': {
    'server.js': "import Fastify from 'fastify';\nimport jwt from '@fastify/jwt';\nimport orders from './orders.js';\nimport login from './login.js';\nconst app = Fastify({ logger: true });\napp.register(jwt, { secret: process.env.S });\napp.register(login);\napp.register(async (api) => {\n  api.addHook('onRequest', async (request, reply) => { await request.jwtVerify(); });\n  api.register(orders, { prefix: '/orders' });\n}, { prefix: '/api' });\nawait app.listen({ port: 3000 });\n",
    'orders.js': "import { db } from './db.js';\nexport default async function orders(fastify, opts) {\n  fastify.get('/', async (request) => db.order.findMany({ where: { userId: request.user.id } }));\n  fastify.delete('/:id', async (request, reply) => { await db.order.delete({ where: { id: request.params.id } }); return reply.code(204).send(); });\n}\n",
    'login.js': "export default async function login(fastify) {\n  fastify.post('/login', async (request, reply) => reply.send({ token: fastify.jwt.sign({ id: 1 }) }));\n}\n",
    'db.js': 'export const db = {};\n',
  },
  'fastify without a check': {
    'server.js': "const fastify = require('fastify')();\nfastify.register(require('@fastify/jwt'), { secret: process.env.S });\nfastify.register(require('./routes/orders'), { prefix: '/orders' });\nfastify.post('/login', async (request, reply) => ({ token: fastify.jwt.sign({ id: 1 }) }));\nfastify.listen({ port: 3000 });\n",
    'routes/orders.js': "const db = require('../db');\nmodule.exports = async function (instance, opts) {\n  instance.delete('/:id', async (request, reply) => { await db.order.delete({ where: { id: request.params.id } }); });\n  instance.route({ method: 'PUT', url: '/:id', handler: async (request) => db.order.update({ where: { id: request.params.id }, data: { note: request.body.note } }) });\n};\n",
    'db.js': 'module.exports = {};\n',
  },
  'fastify route object with preHandler': {
    'server.js': "const fastify = require('fastify')();\nconst db = require('./db');\nfastify.decorate('authenticate', async (request, reply) => { try { await request.jwtVerify(); } catch (err) { reply.send(err); } });\nfastify.route({ method: 'DELETE', url: '/orders/:id', onRequest: [fastify.authenticate], handler: async (request) => db.order.deleteMany({ where: { id: request.params.id, userId: request.user.id } }) });\nfastify.put('/orders/:id', { preHandler: fastify.auth([fastify.verifyJWT]) }, async (request) => db.order.updateMany({ where: { id: request.params.id, userId: request.user.id }, data: { note: request.body.note } }));\nfastify.post('/login', async () => ({ token: fastify.jwt.sign({ id: 1 }) }));\nfastify.listen({ port: 3000 });\n",
    'db.js': 'module.exports = {};\n',
  },
  'hono sub-apps': {
    'src/index.ts': "import { Hono } from 'hono';\nimport { jwt } from 'hono/jwt';\nimport { logger } from 'hono/logger';\nimport orders from './orders';\nimport { notes } from './notes';\nimport login from './login';\nconst app = new Hono();\napp.use('*', logger());\napp.use('/api/orders/*', jwt({ secret: process.env.S! }));\napp.route('/api/orders', orders);\napp.route('/api/notes', notes);\napp.route('/', login);\nexport default app;\n",
    'src/orders.ts': "import { Hono } from 'hono';\nimport { db } from './db';\nconst app = new Hono();\napp.delete('/:id', async (c) => { await db.order.delete({ where: { id: c.req.param('id'), userId: c.get('jwtPayload').sub } }); return c.body(null, 204); });\nexport default app;\n",
    'src/notes.ts': "import { Hono } from 'hono';\nimport { db } from './db';\nexport const notes = new Hono();\nnotes.delete('/:id', async (c) => { await db.note.delete({ where: { id: c.req.param('id') } }); return c.body(null, 204); });\n",
    'src/login.ts': "import { Hono } from 'hono';\nimport { sign } from 'hono/jwt';\nconst login = new Hono().post('/login', async (c) => c.json({ token: await sign({ sub: 1 }, process.env.S!) }));\nexport default login;\n",
    'src/db.ts': 'export const db: any = {};\n',
  },
  'hono exact path': {
    'src/index.ts': "import { Hono } from 'hono';\nimport { jwt, sign } from 'hono/jwt';\nimport { db } from './db';\nconst app = new Hono();\napp.use('/orders', jwt({ secret: process.env.S! }));\napp.delete('/orders/:id', async (c) => { await db.order.delete({ where: { id: c.req.param('id') } }); return c.body(null, 204); });\napp.post('/login', async (c) => c.json({ token: await sign({ sub: 1 }, process.env.S!) }));\nexport default app;\n",
    'src/db.ts': 'export const db: any = {};\n',
  },
  'koa router with prefix': {
    'server.js': "const Koa = require('koa');\nconst Router = require('@koa/router');\nconst jwt = require('koa-jwt');\nconst orders = require('./orders');\nconst notes = require('./notes');\nconst app = new Koa();\nconst open = new Router();\nopen.post('/login', async (ctx) => { ctx.body = { token: sign({ id: 1 }) }; });\napp.use(open.routes());\napp.use(notes.routes()).use(notes.allowedMethods());\napp.use(jwt({ secret: process.env.S }));\napp.use(orders.routes());\napp.listen(3000);\n",
    'orders.js': "const Router = require('@koa/router');\nconst db = require('./db');\nconst router = new Router({ prefix: '/orders' });\nrouter.delete('/:id', async (ctx) => { await db.order.delete({ where: { id: ctx.params.id, userId: ctx.state.user.id } }); ctx.status = 204; });\nmodule.exports = router;\n",
    'notes.js': "const Router = require('@koa/router');\nconst db = require('./db');\nconst router = new Router({ prefix: '/notes' });\nrouter.delete('/:id', async (ctx) => { await db.note.delete({ where: { id: ctx.params.id } }); ctx.status = 204; });\nmodule.exports = router;\n",
    'db.js': 'module.exports = {};\n',
  },
  'elysia': {
    'src/index.ts': "import { Elysia } from 'elysia';\nimport { db } from './db';\nnew Elysia()\n  .post('/login', () => 'ok')\n  .delete('/orders/:id', async ({ params }) => { await db.order.delete({ where: { id: params.id } }); })\n  .listen(3000);\n",
    'src/db.ts': 'export const db: any = {};\n',
  },
  'express passport by id': {
    'server.js': "const express = require('express');\nconst passport = require('passport');\nconst Order = require('./order');\nconst app = express();\napp.use(passport.initialize());\napp.post('/login', (req, res) => res.json({ token: sign({ id: 1 }) }));\napp.delete('/orders/:id', passport.authenticate('jwt', { session: false }), async (req, res, next) => { try { await Order.findByIdAndDelete(req.params.id); res.end(); } catch (e) { next(e); } });\napp.listen(3000);\n",
    'order.js': "module.exports = require('mongoose').model('Order');\n",
  },
  'express checks by address': {
    'server.js': "const express = require('express');\nconst { requireLogin } = require('./auth');\nconst api = require('./api');\nconst app = express();\napp.use(['/api/orders', '/api/users'], requireLogin);\napp.use('/api', api);\napp.listen(3000);\n",
    'auth.js': "const jwt = require('jsonwebtoken');\nexports.requireLogin = (req, res, next) => { try { req.user = jwt.verify(req.headers.authorization, process.env.S); next(); } catch { res.sendStatus(401); } };\n",
    'api.js': "const router = require('express').Router();\nconst db = require('./db');\nrouter.post('/login', (req, res) => res.json({ token: 1 }));\nrouter.delete('/orders/:id', async (req, res) => { await db.order.delete({ where: { id: req.params.id, userId: req.user.id } }); res.end(); });\nrouter.delete('/notes/:id', async (req, res) => { await db.note.delete({ where: { id: req.params.id } }); res.end(); });\nmodule.exports = router;\n",
    'db.js': 'module.exports = {};\n',
  },
  sveltekit: { ...db,
    'src/routes/api/orders/[id]/+server.ts': "import { db } from '$lib/db';\nimport { error, json } from '@sveltejs/kit';\nexport async function DELETE({ params }) {\n  await db.order.delete({ where: { id: params.id } });\n  return new Response(null, { status: 204 });\n}\nexport const PUT = async ({ params, locals, request }) => {\n  if (!locals.user) throw error(401);\n  const { note } = await request.json();\n  await db.order.updateMany({ where: { id: params.id, userId: locals.user.id }, data: { note } });\n  return json({});\n};\n",
    'src/routes/(app)/login/+server.ts': "export async function POST({ request, cookies }) {\n  cookies.set('session', await makeSession(await request.json()), { path: '/' });\n  return new Response(null);\n}\n" },
  nuxt: { ...db,
    'server/api/orders/[id].delete.ts': "export default defineEventHandler(async (event) => {\n  const id = getRouterParam(event, 'id');\n  await db.order.delete({ where: { id } });\n  return null;\n});\n",
    'server/api/orders/index.get.ts': "export default defineEventHandler(async (event) => {\n  const { user } = await requireUserSession(event);\n  return db.order.findMany({ where: { userId: user.id } });\n});\n",
    'server/api/login.post.ts': "export default defineEventHandler(async (event) => {\n  const body = await readBody(event);\n  await setUserSession(event, { user: await check(body) });\n});\n" },
  remix: { ...db,
    'app/routes/orders.$id.tsx': "import { db } from '~/lib/db';\nexport async function action({ params, request }) {\n  await db.order.delete({ where: { id: params.id } });\n  return null;\n}\nexport default function Order() { return <p>Order</p>; }\n",
    'app/routes/notes.$id.tsx': "import { db } from '~/lib/db';\nimport { requireUserId } from '~/session.server';\nexport async function action({ params, request }) {\n  const userId = await requireUserId(request);\n  await db.note.deleteMany({ where: { id: params.id, userId } });\n  return null;\n}\nexport default function Note() { return <p>Note</p>; }\n",
    'app/routes/_auth.login.tsx': "export async function action({ request }) {\n  const form = await request.formData();\n  return createUserSession(form.get('email'), form.get('password'));\n}\nexport default function Login() { return <p>Login</p>; }\n",
    'app/session.server.ts': "import { redirect } from '@remix-run/node';\nexport async function requireUserId(request: Request) {\n  const session = await getSession(request.headers.get('Cookie'));\n  if (!session.get('userId')) throw redirect('/login');\n  return session.get('userId');\n}\n" },
  astro: { ...db,
    'src/pages/api/orders/[id].ts': "import type { APIRoute } from 'astro';\nimport { db } from '../../../lib/db';\nexport const DELETE: APIRoute = async ({ params }) => {\n  await db.order.delete({ where: { id: params.id } });\n  return new Response(null, { status: 204 });\n};\n",
    'src/pages/api/login.ts': "export const POST = async ({ request, cookies }) => { cookies.set('session', await make(await request.json())); return new Response(null); };\n" },
  'next pages with a wrapper': { ...db,
    'pages/api/orders/[id].ts': "import { db } from '../../../src/lib/db';\nimport { withAuth } from '../../../src/lib/auth';\nasync function handler(req, res) {\n  await db.order.delete({ where: { id: req.query.id, userId: req.user.id } });\n  res.end();\n}\nexport default withAuth(handler);\n",
    'pages/api/notes/[id].ts': "import { db } from '../../../src/lib/db';\nconst handler = async (req, res) => {\n  await db.note.delete({ where: { id: req.query.id } });\n  res.end();\n};\nexport default handler;\n",
    'pages/api/login.ts': "export default async function handler(req, res) { res.setHeader('Set-Cookie', await make(req.body)); res.end(); }\n",
    'src/lib/auth.ts': "import jwt from 'jsonwebtoken';\nexport const withAuth = (handler) => async (req, res) => { try { req.user = jwt.verify(req.cookies.t, process.env.S!); } catch { return res.status(401).end(); } return handler(req, res); };\n" },
  'class-based express': { ...db,
    'src/app.ts': "import express from 'express';\nimport { OrderRoute } from './orders.route';\nexport class App {\n  public app: express.Application;\n  constructor(routes: any[]) {\n    this.app = express();\n    this.app.use(express.json());\n    routes.forEach((route) => { this.app.use('/', route.router); });\n    this.app.listen(3000);\n  }\n}\nnew App([new OrderRoute()]);\n",
    'src/orders.route.ts': "import { Router } from 'express';\nimport { OrderController } from './orders.controller';\nimport { AuthMiddleware } from './auth.middleware';\nexport class OrderRoute {\n  public path = '/orders';\n  public router = Router();\n  public order = new OrderController();\n  constructor() { this.initializeRoutes(); }\n  private initializeRoutes() {\n    this.router.get(`${this.path}/:id`, AuthMiddleware, this.order.show);\n    this.router.delete(`${this.path}/:id`, this.order.remove);\n    this.router.post('/login', this.order.login);\n  }\n}\n",
    'src/orders.controller.ts': "import { db } from './lib/db';\nexport class OrderController {\n  public show = async (req, res, next) => { try { res.json(await db.order.findFirst({ where: { id: req.params.id, userId: req.user.id } })); } catch (e) { next(e); } };\n  public remove = async (req, res, next) => { try { await db.order.delete({ where: { id: req.params.id } }); res.end(); } catch (e) { next(e); } };\n  public login = async (req, res) => { res.json({ token: 1 }); };\n}\n",
    'src/auth.middleware.ts': "import { verify } from 'jsonwebtoken';\nexport const AuthMiddleware = async (req, res, next) => { try { req.user = verify(req.cookies.t, process.env.S!); next(); } catch { next(new Error('401')); } };\n" },
  nestjs: { ...db,
    'src/orders.controller.ts': "import { Controller, Delete, Param, Post, UseGuards } from '@nestjs/common';\nimport { AuthGuard } from '@nestjs/passport';\nimport { db } from './lib/db';\n@Controller({ path: 'orders', version: '1' })\nexport class OrdersController {\n  @Delete(':id')\n  async remove(@Param('id') id: string) { await db.order.delete({ where: { id } }); }\n  @UseGuards(AuthGuard('jwt'))\n  @Delete(':id/notes')\n  async removeNotes(@Param('id') id: string) { await db.note.deleteMany({ where: { orderId: id } }); }\n}\n@Controller('auth')\nexport class AuthController {\n  @Post('login')\n  login() { return { token: 1 }; }\n}\n" },
};

const PACKAGES = {
  express: '^5.0.0', fastify: '^5.0.0', '@fastify/jwt': '^10.0.0', hono: '^4.0.0', koa: '^3.0.0', '@koa/router': '^14.0.0', 'koa-jwt': '^4.0.0', elysia: '^1.0.0', jsonwebtoken: '^9.0.0', mongoose: '^9.0.0', passport: '^0.7.0',
  '@sveltejs/kit': '^2.0.0', nuxt: '^4.0.0', '@remix-run/node': '^2.0.0', astro: '^5.0.0', next: '^16.0.0', react: '^19.0.0', '@nestjs/common': '^11.0.0', '@nestjs/passport': '^11.0.0',
};

// Each address with what SENTINEL knows about the login, and the flaws about who may do what.
async function read(files) {
  const project = makeProject(files, { pkg: { dependencies: PACKAGES } });
  await runCheck(js, project);
  const hits = await runCheck(api, project);
  return [...project.endpoints.map((e) => `${e.method} ${e.path} ${e.login}`), ...hits.filter((h) => /login-check|owner|role/.test(h.rule)).map((h) => `${h.rule} ${h.certainty} ${h.note}`)];
}

const EXPECTED = {
  'fastify plugin files with prefix, hook in the parent': ['GET /api/orders yes', 'DELETE /api/orders/:id yes', 'POST /login public', 'no-owner-check likely DELETE /api/orders/:id'],
  'fastify without a check': ['POST /login public', 'DELETE /orders/:id no', 'PUT /orders/:id no', 'no-login-check likely DELETE /orders/:id', 'no-login-check likely PUT /orders/:id'],
  'fastify route object with preHandler': ['POST /login public', 'DELETE /orders/:id yes', 'PUT /orders/:id yes'],
  'hono sub-apps': ['DELETE /api/notes/:id no', 'DELETE /api/orders/:id yes', 'POST /login public', 'no-login-check likely DELETE /api/notes/:id'],
  'hono exact path': ['POST /login public', 'DELETE /orders/:id no', 'no-login-check likely DELETE /orders/:id'],
  'koa router with prefix': ['POST /login public', 'DELETE /notes/:id no', 'DELETE /orders/:id yes', 'no-login-check likely DELETE /notes/:id'],
  elysia: ['POST /login public', 'DELETE /orders/:id no', 'no-login-check likely DELETE /orders/:id'],
  'express passport by id': ['POST /login public', 'DELETE /orders/:id yes', 'no-owner-check likely DELETE /orders/:id'],
  'express checks by address': ['POST /api/login public', 'DELETE /api/notes/:id no', 'DELETE /api/orders/:id yes', 'no-login-check likely DELETE /api/notes/:id'],
  sveltekit: ['DELETE /api/orders/[id] no', 'PUT /api/orders/[id] yes', 'POST /login public', 'no-login-check likely DELETE /api/orders/[id]'],
  nuxt: ['POST /api/login public', 'GET /api/orders yes', 'DELETE /api/orders/[id] no', 'no-login-check likely DELETE /api/orders/[id]'],
  remix: ['POST /login public', 'POST /notes/:id yes', 'POST /orders/:id no', 'no-login-check likely POST /orders/:id'],
  astro: ['POST /api/login public', 'DELETE /api/orders/[id] no', 'no-login-check likely DELETE /api/orders/[id]'],
  'next pages with a wrapper': ['ALL /api/login public', 'ALL /api/notes/[id] no', 'ALL /api/orders/[id] yes', 'no-login-check likely ALL /api/notes/[id]'],
  'class-based express': ['POST /login public', 'DELETE /orders/:id no', 'GET /orders/:id yes', 'no-login-check likely DELETE /orders/:id'],
  nestjs: ['POST /auth/login public', 'DELETE /orders/:id no', 'DELETE /orders/:id/notes yes', 'no-login-check likely DELETE /orders/:id', 'no-owner-check likely DELETE /orders/:id/notes'],
};

for (const [name, files] of Object.entries(APPS)) test(`addresses: ${name}`, async () => assert.deepEqual(await read(files), EXPECTED[name]));

test('names of files that are addresses', () => {
  const of = (path, name = 'GET') => { const r = routesOfFile(path); return r && r.methodOf(name) ? `${r.methodOf(name)} ${r.path}` : null; };
  assert.equal(of('app/(shop)/orders/[id]/route.ts', 'DELETE'), 'DELETE /orders/[id]');
  assert.equal(of('src/app/route.js'), 'GET /');
  assert.equal(of('src/app/orders/page.tsx', 'default'), null);
  assert.equal(of('pages/api/index.js', 'default'), 'ALL /api');
  assert.equal(of('pages/about.js', 'default'), null);
  assert.equal(of('src/pages/rss.xml.js'), 'GET /rss.xml');
  assert.equal(of('src/routes/+server.js', 'fallback'), 'ALL /');
  assert.equal(of('src/routes/orders/+page.server.ts', 'load'), null);
  assert.equal(of('server/routes/sitemap.get.ts', 'default'), 'GET /sitemap');
  assert.equal(of('server/api/orders.ts', 'default'), 'ALL /api/orders');
  assert.equal(of('app/routes/_index.tsx', 'loader'), 'GET /');
  assert.equal(of('app/routes/files.$.tsx', 'loader'), 'GET /files/*');
  assert.equal(of('app/routes/orders_.$id.edit/route.tsx', 'action'), 'POST /orders/:id/edit');
  assert.equal(of('server/index.js', 'default'), null);
});
