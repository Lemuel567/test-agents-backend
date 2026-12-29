import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import python from '../src/checks/text/python.js';
import api from '../src/checks/project/api.js';
import { makeProject, runCheck } from './helpers.js';

async function check(files, options) {
  const project = makeProject(files, options);
  if (js.applies(project)) await runCheck(js, project);
  if (python.applies(project)) await runCheck(python, project);
  const hits = await runCheck(api, project);
  return { endpoints: project.endpoints.map((e) => `${e.method} ${e.path} ${e.login}`), hits: hits.filter((h) => h.rule !== 'no-security-headers' && h.rule !== 'login-no-rate-limit').map((h) => `${h.rule} ${h.note} ${h.certainty}`), rules: hits.map((h) => h.rule) };
}
const pkg = { dependencies: { express: '^4.18.0', jsonwebtoken: '^9.0.0', mongoose: '^8.0.0' } };
const auth = "const jwt = require('jsonwebtoken');\nexports.protect = (req, res, next) => { req.user = jwt.verify(req.headers.authorization, process.env.S); next(); };\n";

test('routers in other files get their full address and the checks in front of them', async () => {
  const { endpoints, hits } = await check({
    'server.js': "const express = require('express');\nconst { protect } = require('./auth');\nconst app = express();\napp.use('/api/posts', require('./routes/posts'));\napp.use('/api/admin', protect, require('./routes/admin'));\napp.listen(3000);\n",
    'auth.js': auth,
    'routes/posts.js': "const router = require('express').Router();\nconst c = require('../controllers/posts');\nrouter.get('/', c.list);\nrouter.delete('/:id', c.remove);\nmodule.exports = router;\n",
    'routes/admin.js': "const router = require('express').Router();\nconst c = require('../controllers/posts');\nrouter.delete('/posts/:id', c.remove);\nmodule.exports = router;\n",
    'controllers/posts.js': "const Post = require('../post');\nexports.list = async (req, res, next) => { try { res.json(await Post.find().limit(10)); } catch (e) { next(e); } };\nexports.remove = async (req, res, next) => { try { await Post.deleteOne({ _id: String(req.params.id) }); res.end(); } catch (e) { next(e); } };\n",
    'post.js': "module.exports = require('mongoose').model('Post');\n",
  }, { pkg });
  assert.deepEqual(endpoints, ['DELETE /api/admin/posts/:id yes', 'GET /api/posts no', 'DELETE /api/posts/:id no']);
  assert.deepEqual(hits, ['no-login-check DELETE /api/posts/:id likely', 'admin-no-role-check DELETE /api/admin/posts/:id likely']);
});

test('router.use(protect) covers the routes after it, and ownership checks count', async () => {
  const { endpoints, hits } = await check({
    'server.js': "const express = require('express');\nconst app = express();\napp.use('/orders', require('./orders'));\n",
    'auth.js': auth,
    'orders.js': "const router = require('express').Router();\nconst { protect } = require('./auth');\nconst Order = require('./order');\nrouter.get('/ping', (req, res) => res.send('ok'));\nrouter.use(protect);\nrouter.get('/:id', async (req, res, next) => { try { res.json(await Order.findOne({ _id: String(req.params.id), owner: req.user.id })); } catch (e) { next(e); } });\nmodule.exports = router;\n",
    'order.js': "module.exports = require('mongoose').model('Order');\n",
  }, { pkg });
  assert.deepEqual(endpoints, ['GET /orders/:id yes', 'GET /orders/ping public']);
  assert.deepEqual(hits, []);
});

test('async handlers without a safety net are found in Express 4 only', async () => {
  const files = { 'server.js': "const express = require('express');\nconst Post = require('./post');\nconst app = express();\napp.get('/posts', async (req, res) => { res.json(await Post.find().limit(5)); });\napp.get('/safe', async (req, res, next) => { try { res.json(await Post.find().limit(5)); } catch (e) { next(e); } });\n", 'post.js': "module.exports = require('mongoose').model('Post');\n" };
  assert.deepEqual((await check(files, { pkg })).hits, ['async-route-crash GET /posts confirmed']);
  assert.deepEqual((await check(files, { pkg: { dependencies: { express: '^5.0.0' } } })).hits, []);
});

test('calls to a server are not taken for addresses of one', async () => {
  const { endpoints } = await check({
    'src/lib/client.js': "import axios from 'axios';\nexport const api = axios.create({ baseURL: '/api' });\n",
    'src/lib/auth.js': "import { api } from './client.js';\nexport const login = (data) => api.post('/auth/login', data);\nexport async function me() { const r = await api.get('/auth/me'); return r.data; }\nexport const remove = (id) => { api.delete(`/users/${id}`).then(() => {}).catch(console.error); };\n",
    'server.js': "const express = require('express');\nconst app = express();\nconst PREFIX = '/v1';\n['a', 'b'].forEach((page) => app.get(`${PREFIX}/help/${page}`, (req, res) => res.end()));\n",
  }, { pkg: { dependencies: { express: '^4.0.0', axios: '^1.0.0' } } });
  assert.deepEqual(endpoints, ['GET /v1/help/:page no']);
});

test('a login check counts whatever its name is', async () => {
  const app = (guard) => ({
    'app.js': `const express = require('express');\nconst { gate } = require('./gate');\nconst { orderRoutes } = require('./orders');\nconst sessions = require('./sessions');\nconst app = express();\nconst inside = (req, res, next) => { req.user = sessions.userOf(req); next(req.user ? undefined : new HttpError(401, 'Sign in')); };\napp.use('/orders', ${guard}orderRoutes({ db }));\n`,
    'gate.js': 'exports.gate = (req, res, next) => { if (!req.session.user) return res.status(401).end(); next(); };\nexports.slow = (req, res, next) => { setTimeout(next, 5); };\n',
    'orders.js': "const express = require('express');\nexports.orderRoutes = ({ db }) => {\n  const router = express.Router();\n  router.delete('/all', async (req, res) => { await db.orders.deleteMany(); res.end(); });\n  return router;\n};\n",
    'sessions.js': "exports.userOf = (req) => require('jsonwebtoken').verify(req.cookies.t, process.env.S);\n",
  });
  const fast = { dependencies: { ...pkg.dependencies, express: '^5.0.0' } };
  assert.deepEqual((await check(app(''), { pkg: fast })).hits, ['no-login-check DELETE /orders/all likely']);
  assert.deepEqual((await check(app('gate, '), { pkg: fast })).hits, []);
  assert.deepEqual((await check(app('inside, '), { pkg: fast })).hits, []);
});

test('an ID that comes from the form needs an owner check too', async () => {
  const app = (body) => ({
    'server.js': `const express = require('express');\nconst { protect } = require('./auth');\nconst User = require('./user');\nconst app = express();\napp.post('/profile/edit', protect, async (req, res, next) => { try {\n${body}\n} catch (e) { next(e); } });\n`,
    'auth.js': auth, 'user.js': "module.exports = require('mongoose').model('User');\n",
  });
  const save = "user.name = req.body.name;\nawait user.save();\nres.render('edit', { id: req.user.id });";
  assert.deepEqual((await check(app(`const user = await User.findOne({ where: { id: req.body.id } });\n${save}`), { pkg })).hits, ['no-owner-check POST /profile/edit. The visitor sends the ID likely']);
  assert.deepEqual((await check(app(`const user = await User.findOne({ where: { id: req.user.id } });\n${save}`), { pkg })).hits, []);
  assert.deepEqual((await check(app(`const user = await User.findOne({ where: { id: req.body.id } });\nif (user.id !== req.user.id) return res.sendStatus(403);\n${save}`), { pkg })).hits, []);
});

test('messages from a payment service need proof of who sent them', async () => {
  const app = (body) => ({ 'server.js': `const express = require('express');\nconst Order = require('./order');\nconst app = express();\napp.post('/stripe/webhook', async (req, res, next) => { try {\n${body}\nawait Order.updateOne({ _id: String(event.data.id) }, { paid: true });\nres.end(); } catch (e) { next(e); } });\n`, 'order.js': "module.exports = require('mongoose').model('Order');\n" });
  assert.deepEqual((await check(app('const event = req.body;'), { pkg })).hits, ['webhook-not-verified POST /stripe/webhook likely']);
  assert.deepEqual((await check(app("const event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.WHSEC);"), { pkg })).hits, []);
});

test('sign-up without any rule for passwords', async () => {
  const app = (rule) => ({ 'server.js': `const express = require('express');\nconst bcrypt = require('bcrypt');\nconst User = require('./user');\nconst app = express();\napp.post('/api/users', async (req, res, next) => { try { ${rule} const password = await bcrypt.hash(req.body.password, 12); await User.create({ email: String(req.body.email), password }); res.end(); } catch (e) { next(e); } });\n`, 'user.js': "module.exports = require('mongoose').model('User');\n" });
  assert.ok((await check(app(''), { pkg })).rules.includes('no-password-rule'));
  assert.ok(!(await check(app('if (req.body.password.length < 12) return res.sendStatus(400);'), { pkg })).rules.includes('no-password-rule'));
});

test('forms with a login cookie need a one-time code or a SameSite cookie', async () => {
  const app = (cookie, extra = '') => ({ 'server.js': `const express = require('express');\nconst session = require('express-session');\n${extra}const app = express();\napp.use(express.urlencoded({ extended: false }));\napp.use(session({ secret: process.env.S, ${cookie} }));\napp.post('/profile', (req, res) => { res.end(); });\n` });
  assert.ok((await check(app(''), { pkg })).rules.includes('csrf-off'));
  assert.ok(!(await check(app("cookie: { sameSite: 'lax' }"), { pkg })).rules.includes('csrf-off'));
  assert.ok(!(await check(app('', "const csrf = require('csrf-csrf');\n"), { pkg })).rules.includes('csrf-off'));
});

test('a protection package that is listed but never used does not count', async () => {
  const listed = { dependencies: { ...pkg.dependencies, helmet: '^8.0.0', 'react-helmet-async': '^2.0.0' } };
  const files = (line) => ({ 'server.js': `const express = require('express');\n${line}\nconst app = express();\n`, 'src/App.jsx': "import { HelmetProvider } from 'react-helmet-async';\nexport default () => <HelmetProvider />;\n" });
  assert.ok((await check(files("// const helmet = require('helmet');"), { pkg: listed })).rules.includes('no-security-headers'));
  assert.ok(!(await check(files("const helmet = require('helmet');"), { pkg: listed })).rules.includes('no-security-headers'));
});

test('login without a limit, and an app without protective headers', async () => {
  const code = (extra) => ({ 'server.js': `const express = require('express');\n${extra}const app = express();\napp.post('/login', (req, res) => { res.end(); });\n` });
  assert.deepEqual((await check(code(''), { pkg })).rules, ['login-no-rate-limit', 'no-security-headers']);
  const good = await check(code("const helmet = require('helmet');\nconst rateLimit = require('express-rate-limit');\n"), { pkg: { dependencies: { ...pkg.dependencies, helmet: '^8.0.0', 'express-rate-limit': '^8.0.0' } } });
  assert.deepEqual(good.rules, []);
});

test('Flask and FastAPI addresses are listed with their checks', async () => {
  const { endpoints, hits } = await check({
    'app.py': "from flask import Flask\nfrom flask_login import login_required, current_user\napp = Flask(__name__)\n\n@app.route('/items/<int:item_id>', methods=['DELETE'])\ndef remove(item_id):\n    db.session.delete(Item.query.get(item_id))\n    db.session.commit()\n    return ''\n\n@app.route('/orders/<int:order_id>')\n@login_required\ndef order(order_id):\n    return Order.query.filter_by(id=order_id, user_id=current_user.id).first()\n",
  }, { pkg: null });
  assert.deepEqual(endpoints, ['DELETE /items/<int:item_id> no', 'GET /orders/<int:order_id> yes']);
  assert.deepEqual(hits, ['no-login-check DELETE /items/<int:item_id> likely']);
});

test('other ways of plugging in routes: factories, lists, controllers made with new, and a handed-in app', async () => {
  const { endpoints, hits } = await check({
    'server.js': "const express = require('express');\nconst app = express();\napp.use('/app', require('./routes/app')());\nrequire('./routes/extra')(app);\n[{ path: '/v1/users', route: require('./routes/users') }].forEach((r) => app.use(r.path, r.route));\napp.listen(3000);\n",
    'auth.js': auth,
    'routes/app.js': "const router = require('express').Router();\nmodule.exports = function () {\n  router.get('/home', (req, res) => res.end());\n  return router;\n};\n",
    'routes/users.js': "const router = require('express').Router();\nrouter.get('/list', (req, res) => res.end());\nmodule.exports = router;\n",
    'routes/extra.js': "const Allocations = require('../allocations');\nconst { protect } = require('../auth');\nmodule.exports = (app, db) => {\n  const allocations = new Allocations(db);\n  app.get('/allocations/:userId', protect, allocations.show);\n};\n",
    'allocations.js': "function Allocations(db) {\n  this.show = (req, res, next) => {\n    /* safe version: const { userId } = req.session; */\n    const { userId } = req.params;\n    db.getByUserId(userId, (err, list) => { if (err) return next(err); res.json(list); });\n  };\n}\nmodule.exports = Allocations;\n",
  }, { pkg });
  assert.deepEqual(endpoints, ['GET /allocations/:userId yes', 'GET /app/home no', 'GET /v1/users/list no']);
  assert.deepEqual(hits, ['no-owner-check GET /allocations/:userId potential']);
});

test('addresses such as /gettodo and /getAllUsers are about private things as well', async () => {
  const app = (path, { guard = '', model = 'Entry', code = `res.json(await ${model}.find({ owner: req.params.id }).limit(20))` } = {}) => check({
    'server.js': `const express = require('express');\nconst { protect } = require('./auth');\nconst ${model} = require('./entry');\nconst app = express();\napp.post('/entries', protect, async (req, res, next) => { try { res.json(await ${model}.create({ text: String(req.body.text), owner: req.user.id })); } catch (e) { next(e); } });\napp.get('${path}', ${guard}async (req, res, next) => { try { ${code}; } catch (e) { next(e); } });\napp.listen(3000);\n`,
    'auth.js': auth,
    'entry.js': `module.exports = require('mongoose').model('${model}');\n`,
  }, { pkg });
  const about = async (...args) => (await app(...args)).hits.filter((h) => /^no-(?:login|owner)-check/.test(h));
  for (const path of ['/gettodo/:id', '/getAllUsers', '/get-orders', '/fetchMyTasks', '/userDetails/:id', '/getexpenses', '/allorders', '/getUserOrders/:id', '/api/getOrdersByUserId/:id', '/wishlist/:id']) {
    assert.deepEqual(await about(path), [`no-login-check GET ${path} potential`], path);
  }
  for (const path of ['/getAllProducts', '/fetchBlogs', '/getcategories', '/getUserCount', '/readme', '/checkusername/:id', '/home', '/theme']) assert.deepEqual(await about(path), [], path);
  // With a login check, a product is still for everybody, and a task is not.
  const one = (model) => ({ guard: 'protect, ', model, code: `res.json(await ${model}.findById(String(req.params.id)))` });
  assert.deepEqual(await about('/getproduct/:id', one('Product')), []);
  assert.deepEqual(await about('/gettask/:id', one('Task')), ['no-owner-check GET /gettask/:id potential']);
});
