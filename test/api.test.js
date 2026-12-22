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
