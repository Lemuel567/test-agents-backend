// Input that is read in one place and does harm in another: the next function, the next file, or three files on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import php from '../src/checks/text/php.js';
import python from '../src/checks/text/python.js';
import { makeProject, runCheck } from './helpers.js';

const INJECTIONS = /injection|traversal|ssrf|xss|string-building|code-from/;
const PACKAGES = { express: '^5.0.0', mysql2: '^3.0.0', mongoose: '^9.0.0' };

async function find(check, files, more = {}) {
  const project = makeProject(files, { pkg: check === js ? { dependencies: { ...PACKAGES, ...more } } : null });
  return (await runCheck(check, project)).filter((h) => INJECTIONS.test(h.rule)).map((h) => `${h.rule} ${h.file}:${h.line} ${h.certainty} ${h.note}`);
}

const app = "const express = require('express');\nconst users = require('./routes/users');\nconst app = express();\napp.use('/users', users);\napp.listen(process.env.PORT);\n";

// name, check, files, what must be found, extra packages
const CASES = [
  ['JavaScript: route to model, also with named values', js, {
    'app.js': app,
    'routes/users.js': "const router = require('express').Router();\nconst { find } = require('../model/users');\nconst model = require('../model/users');\nrouter.get('/:name', async (req, res) => {\n  const { name } = req.params;\n  res.json(await find(name));\n});\nrouter.post('/login', async (req, res) => {\n  res.json(await model.login({ name: req.body.name, limit: 1 }));\n});\nmodule.exports = router;\n",
    'model/users.js': "const db = require('mysql2').createPool({});\nconst find = (name) => db.query(\"SELECT id FROM users WHERE name = '\" + name + \"'\");\nasync function login({ name, limit }) {\n  return db.query(`SELECT id FROM users WHERE name = '${name}' LIMIT ${limit}`);\n}\nmodule.exports = { find, login };\n",
  }, ['sql-injection model/users.js:2 likely req.params.name (sent by routes/users.js, line 6) goes into the query', 'sql-injection model/users.js:4 likely req.body.name (sent by routes/users.js, line 9) goes into the query']],
  ['JavaScript: controller, service and repository', js, {
    'app.js': app,
    'routes/users.js': "const router = require('express').Router();\nconst controller = require('../controllers/users');\nrouter.get('/', controller.search);\nmodule.exports = router;\n",
    'controllers/users.js': "const { userService } = require('../services');\nexports.search = async (req, res) => { const found = await userService.search(req.query.q, 10); res.json(found); };\n",
    'services/index.js': "module.exports.userService = require('./user.service');\n",
    'services/user.service.js': "const UserRepo = require('../repo/users');\nconst repo = new UserRepo();\nconst search = async (text, limit) => repo.search(text.trim(), limit);\nmodule.exports = { search };\n",
    'repo/users.js': "const db = require('mysql2').createPool({});\nmodule.exports = class UserRepo {\n  async search(text, limit) {\n    return db.query('SELECT id FROM users WHERE name LIKE \"%' + text + '%\" LIMIT ' + limit);\n  }\n};\n",
  }, ['sql-injection repo/users.js:4 likely req.query.q (sent by controllers/users.js, line 2) goes into the query']],
  ['TypeScript: a class that is handed in', js, {
    'src/users.controller.ts': "import { Controller, Get, Query } from '@nestjs/common';\nimport { UsersService } from './users.service';\n@Controller('users')\nexport class UsersController {\n  constructor(private readonly users: UsersService) {}\n  @Get()\n  find(@Query('q') q: string) { return this.users.find(q); }\n}\n",
    'src/users.service.ts': "import { DataSource } from 'typeorm';\nexport class UsersService {\n  constructor(private db: DataSource) {}\n  find(q: string) { return this.db.query(`SELECT id FROM users WHERE name = '${q}'`); }\n}\n",
  }, ['sql-injection src/users.service.ts:4 likely q (sent by src/users.controller.ts, line 7) goes into the query']],
  ['JavaScript: checked before it is handed over', js, {
    'app.js': app,
    'routes/users.js': "const router = require('express').Router();\nconst { find } = require('../model/users');\nconst COLUMNS = ['name', 'age'];\nrouter.get('/', async (req, res) => {\n  if (!COLUMNS.includes(req.query.by)) return res.status(400).end();\n  return res.json(await find(req.query.by, Number(req.query.page)));\n});\nmodule.exports = router;\n",
    'model/users.js': "const db = require('mysql2').createPool({});\nexports.find = (by, page) => db.query(`SELECT id FROM users ORDER BY ${by} LIMIT ${page}`);\n",
  }, []],
  ['JavaScript: a schema in front of the route protects the search behind it', js, {
    'app.js': "const express = require('express');\nconst app = express();\nconst validate = require('./validate');\nconst c = require('./controller');\nconst { open } = require('./open');\napp.post('/a', validate(c.schema), c.login);\napp.post('/b', open);\napp.listen(process.env.PORT);\n",
    'validate.js': "module.exports = (schema) => (req, res, next) => { const { error } = schema.validate(req.body); if (error) return res.status(400).end(); return next(); };\n",
    'controller.js': "const service = require('./service');\nexports.login = async (req, res) => { res.json(await service.byMail(req.body.email)); };\n",
    'open.js': "const service = require('./service2');\nexports.open = async (req, res) => { res.json(await service.byMail(req.body.email)); };\n",
    'service.js': "const User = require('./user');\nexports.byMail = (email) => User.findOne({ email });\n",
    'service2.js': "const User = require('./user');\nexports.byMail = (email) => User.findOne({ email });\n",
    'user.js': "const mongoose = require('mongoose');\nmodule.exports = mongoose.model('User', new mongoose.Schema({ email: String }));\n",
  }, ['nosql-injection service2.js:2 likely req.body.email (sent by open.js, line 2)'], { joi: '^18.0.0' }],
  ['JavaScript: an address with a fixed start is no way out', js, {
    'app.js': "const express = require('express');\nconst { load, any } = require('./client');\nconst app = express();\napp.get('/w/:city', async (req, res) => res.json(await load(`https://api.example.com/w/${req.params.city}`)));\napp.get('/x', async (req, res) => res.json(await any(req.query.url)));\napp.listen(process.env.PORT);\n",
    'client.js': "exports.load = async (url) => { const r = await fetch(url); return r.ok && r.json(); };\nexports.any = async (url) => { const r = await fetch(url); return r.ok && r.json(); };\n",
  }, ['ssrf client.js:2 likely req.query.url (sent by app.js, line 5)']],

  ['Python: view to module', python, {
    'views.py': "from flask import request\nimport users\n\n@app.route('/login', methods=['POST'])\ndef login():\n    name = request.form.get('name')\n    return users.login(name, request.form['password'])\n",
    'users.py': "def login(name, password):\n    return cursor.execute(\"SELECT id FROM users WHERE name = '{}'\".format(name)).fetchone()\n",
  }, ["sql-injection users.py:2 likely request.form.get('name') (sent by views.py, line 7) goes into the query"]],
  ['Python: static method with named values', python, {
    'app/views.py': "from flask import request\nfrom .models.user import User\n\n@app.route('/u/<name>')\ndef show(name):\n    return User.by_name(limit=5, name=name)\n",
    'app/models/user.py': "from app import db\n\nclass User(db.Model):\n    @staticmethod\n    def by_name(name, limit):\n        q = f\"SELECT * FROM users WHERE name = '{name}' LIMIT {limit}\"\n        return db.session.execute(text(q))\n",
  }, ['sql-injection app/models/user.py:6 likely name (sent by app/views.py, line 6) goes into the query']],
  ['Python: FastAPI service and repository', python, {
    'main.py': "from fastapi import FastAPI, Depends\nfrom services import UserService\n\napp = FastAPI()\n\n@app.get('/users')\ndef search(q: str, page: int = 1, service: UserService = Depends(UserService)):\n    return service.search(q, page)\n",
    'services/__init__.py': 'from .users import UserService\n',
    'services/users.py': "from repo.users import UserRepo\n\nclass UserService:\n    def __init__(self):\n        self.repo = UserRepo()\n\n    def search(self, text, page):\n        return self.repo.search_users(text.strip(), page)\n",
    'repo/users.py': "class UserRepo:\n    def search_users(self, text, page):\n        return self.db.execute(\"SELECT * FROM users WHERE name LIKE '%\" + text + \"%' OFFSET \" + str(page))\n",
  }, ['sql-injection repo/users.py:3 likely q (sent by main.py, line 8) goes into the query']],
  ['Python: checked or turned into a number before it is handed over', python, {
    'views.py': "from flask import request\nimport users\n\n@app.route('/list')\ndef show():\n    by = request.args.get('by')\n    if by not in ('name', 'age'):\n        return 'no', 400\n    return users.listed(by, int(request.args['page']))\n",
    'users.py': "def listed(by, page):\n    return db.execute(f'SELECT * FROM users ORDER BY {by} LIMIT {page}')\n",
  }, []],
  ['Python: a helper that hands the input back', python, {
    'views.py': "from flask import request\nfrom helpers import payload, tidy\n\n@app.route('/a', methods=['POST'])\ndef a():\n    data = payload()\n    db.execute(\"SELECT * FROM t WHERE a = '%s'\" % data['a'])\n    return 'ok'\n\n@app.route('/b')\ndef b():\n    fixed = tidy('x')\n    db.execute(\"SELECT * FROM t WHERE b = '%s'\" % int(fixed))\n    return 'ok'\n",
    'helpers.py': "from flask import request\n\ndef payload():\n    return request.get_json()\n\ndef tidy(value):\n    return value.strip().lower()\n",
  }, ['sql-injection views.py:7 likely request.get_json() (sent by helpers.py, line 4) goes into the query']],

  ['PHP: a function in another file', php, {
    'inc/db.php': "<?php\nfunction getUser($conn, $id) {\n  return mysqli_query($conn, \"SELECT * FROM users WHERE id = $id\");\n}\n",
    'user.php': "<?php\nrequire 'inc/db.php';\n$u = getUser($conn, $_GET['id']);\n",
  }, ["sql-injection inc/db.php:3 likely $_GET['id'] (sent by user.php, line 3) goes into the query"]],
  ['PHP: turned into a number before it is handed over', php, {
    'inc/db.php': "<?php\nfunction getUser($conn, $id) {\n  return mysqli_query($conn, \"SELECT * FROM users WHERE id = $id\");\n}\n",
    'user.php': "<?php\nrequire 'inc/db.php';\n$u = getUser($conn, (int) $_GET['id']);\n",
  }, []],
  ['PHP: a method, called on an object', php, {
    'models/User.php': "<?php\nclass User {\n  public function find($name) {\n    return $this->db->query(\"SELECT * FROM users WHERE name = '$name'\");\n  }\n}\n",
    'login.php': "<?php\n$m = new User();\n$r = $m->find($_POST['name']);\n",
  }, ["sql-injection models/User.php:4 likely $_POST['name'] (sent by login.php, line 3) goes into the query"]],
  ['PHP: a cleaning helper is safe in a page, not in a query', php, {
    'a.php': "<?php\n$name = test_input($_POST['name']);\necho \"<p>$name</p>\";\n$conn->query(\"INSERT INTO t (n) VALUES ('$name')\");\nfunction test_input($data) {\n  $data = trim($data);\n  $data = htmlspecialchars($data);\n  return $data;\n}\n",
  }, ["sql-injection a.php:4 likely $_POST['name'] goes into the query"]],
  ['PHP: a helper that escapes for queries', php, {
    'a.php': "<?php\nfunction tidy($c, $v) { return mysqli_real_escape_string($c, trim($v)); }\n$n = tidy($conn, $_POST['n']);\n$conn->query(\"INSERT INTO t (n) VALUES ('$n')\");\n",
  }, []],
  ['PHP: a page that is included sees the values too', php, {
    'index.php': "<?php\n$q = $_GET['q'];\n$safe = htmlspecialchars($_GET['q']);\ninclude __DIR__ . '/views/list.php';\n",
    'views/list.php': '<p>You searched for <?= $q ?></p>\n<p>Not here: <?= $safe ?></p>',
  }, ["xss-from-input views/list.php:1 likely $_GET['q'] (sent by index.php, line 4) is written into the page"]],
  ['PHP: two functions on, and one that calls itself', php, {
    'a.php': "<?php\nfunction one($x) { two($x); }\nfunction two($y) { system(\"ping $y\"); }\nfunction walk($x) { return $x ? walk($x) : 0; }\none($_GET['ip']);\necho walk(5);\n",
  }, ["command-injection a.php:3 likely $_GET['ip'] (sent from line 5) goes into the command"]],
];

for (const [name, check, files, expected, more] of CASES) {
  test(name, async () => {
    const found = await find(check, files, more);
    assert.equal(found.length, expected.length, JSON.stringify(found));
    expected.forEach((start, i) => assert.ok(found[i].startsWith(start), `${found[i]}\nshould start with\n${start}`));
  });
}
