// Warnings that were wrong in apps of students, each next to the flaw that it looked like.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cases, line, look } from './pairs.js';

const upper = (name) => name[0].toUpperCase() + name.slice(1);
const shape = (name, field) => line('<?php', `class ${name} {`, `  private $${field};`, `  public function __construct($${field}) { $this->${field} = $${field}; }`, `  public function get${upper(field)}() { return $this->${field}; }`, '}');
const store = (name, table, field, getter) => line('<?php', `class ${name} {`, '  private $db;', '  public function __construct(PDO $db) { $this->db = $db; }',
  '  public function update($p) {', `    $statement = $this->db->prepare('UPDATE ${table} SET ${field} = :value');`, `    $statement->execute(['value' => $p->${getter}()]);`, '  }', '}');
const planner = (getter) => ({
  'classes/Event.php': shape('Event', 'title'),
  'classes/Place.php': shape('Place', 'address'),
  'classes/EventStore.php': store('EventStore', 'events', 'title', 'getTitle'),
  'classes/PlaceStore.php': store('PlaceStore', 'places', 'address', getter),
  'edit-place.php': line('<?php', "require_once 'classes/Place.php';", "require_once 'classes/PlaceStore.php';", "$db = new PDO('mysql:host=localhost;dbname=plans', getenv('DB_USER'), getenv('DB_PASS'));",
    "$place = new Place($_POST['address']);", '$store = new PlaceStore($db);', '$store->update($place);', "header('Location: places.php');"),
});

const menu = { 'parts/menu.php': line('<nav>', '<form action="login.php" method="post">', '<label>Name <input name="name"></label>', '<label>Password <input type="password" name="password"></label>', '<button>Sign in</button>', '</form>', '</nav>') };
const start = line('<!doctype html>', '<html lang="en"><head><title>Plans</title></head><body>', "<?php require 'parts/menu.php'; ?>", '<h1>Plans</h1>', '</body></html>');

const answer = (...rows) => ({
  'server.js': line("const express = require('express');", "const db = require('./db');", "const { requireLogin } = require('./login');", 'const app = express();', 'app.use(express.json());', "app.post('/skills', requireLogin, function (req, res) {",
    "  db.query('SELECT skills FROM teachers WHERE id = ?', [req.user.id], function (err, rows) {", '    if (err) return res.sendStatus(500);', "    let list = rows[0].skills.split('*');", '    list.push(req.body.skill);', ...rows.map((r) => `    ${r}`), '  });', '});', 'app.listen(3000);'),
});

const quiz = (steps, given) => ({
  'routes/results.js': line("const express = require('express');", "const { saveResult } = require('../controllers/results');", "const { protect } = require('../middleware/auth');", "const { validate } = require('../middleware/validate');", "const { resultSchema } = require('../schemas/result');", "const { slowDown } = require('../middleware/limits');",
    'const router = express.Router();', `const steps = [${steps}];`, `router.post('/', ${given}, saveResult);`, 'module.exports = router;'),
  'controllers/results.js': line("const Question = require('../models/Question');", 'exports.saveResult = async (req, res, next) => {', '  try {', '    const { topic } = req.body;', '    const questions = await Question.find({ topic }).lean();', '    res.json({ total: questions.length });', '  } catch (error) {', '    next(error);', '  }', '};'),
  'middleware/validate.js': line('exports.validate = (schemas) => (req, res, next) => {', '  const found = schemas.body.safeParse(req.body);', "  if (!found.success) return res.status(400).json({ message: 'Please check your answers.' });", '  req.body = found.data;', '  next();', '};'),
  'schemas/result.js': line("const { z } = require('zod');", 'exports.resultSchema = z.object({ topic: z.string().max(50) });'),
  'models/Question.js': line("const mongoose = require('mongoose');", "module.exports = mongoose.model('Question', new mongoose.Schema({ topic: String, text: String }));"),
  'server.js': line("const express = require('express');", 'const app = express();', 'app.use(express.json());', "app.use('/api/results', require('./routes/results'));", 'app.listen(3000);'),
});
const packages = { express: '^4.21.0', mongoose: '^8.9.0', zod: '^3.24.0' };

const posts = (steps, given) => ({
  'server.js': line("const express = require('express');", "const { protect, limit } = require('./middleware');", "const { rename } = require('./posts');", 'const app = express();', 'app.use(express.json());', `const steps = [${steps}];`, `app.put('/api/posts/:id', ${given}, rename);`, 'app.listen(3000);'),
  'middleware.js': line("const jwt = require('jsonwebtoken');", 'exports.protect = (req, res, next) => {', "  const token = req.headers.authorization?.split(' ')[1];", '  try {', '    req.user = jwt.verify(token, process.env.JWT_SECRET);', '    next();', '  } catch {', '    res.sendStatus(401);', '  }', '};',
    'const seen = new Map();', 'exports.limit = (req, res, next) => {', '  seen.set(req.ip, (seen.get(req.ip) ?? 0) + 1);', '  if (seen.get(req.ip) > 100) return res.sendStatus(429);', '  next();', '};'),
  'posts.js': line("const db = require('./db');", 'exports.rename = async (req, res, next) => {', '  try {', "    await db.query('UPDATE posts SET title = ? WHERE id = ?', [String(req.body.title), req.params.id]);", '    res.sendStatus(204);', '  } catch (error) {', '    next(error);', '  }', '};'),
});

cases([
  {
    rule: 'undefined-name', about: 'two classes with a function of the same name',
    fine: planner('getAddress'),
    flawed: planner('getTitle'),
  },
  {
    rule: 'dead-form', about: 'a part of the page in another folder than the page itself',
    fine: { 'index.php': start, 'login.php': line('<?php', "if (isset($_POST['name'], $_POST['password'])) { require 'check-login.php'; }"), ...menu },
    flawed: { 'index.php': start, ...menu },
  },
  {
    rule: 'hardcoded-secret', about: 'the settings of a tool that runs the tests',
    fine: [
      { 'vitest.config.js': line("import { defineConfig } from 'vitest/config';", "export default defineConfig({ test: { env: { JWT_SECRET: 'hunting4trees', NODE_ENV: 'test' } } });") },
      { 'jest.setup.js': "process.env.JWT_SECRET = 'hunting4trees';\n" },
    ],
    flawed: { 'config.js': "module.exports = { JWT_SECRET: 'hunting4trees', port: 3000 };\n" },
  },
  {
    rule: 'xss-from-input', about: 'a list is sent as JSON, a text as a page', pkg: { express: '^4.21.0' },
    fine: [answer('res.send(list);'), answer("list = list.join('*');", "list = list.split('*');", 'res.send(list);')],
    flawed: answer("res.send('<ul><li>' + list.join('</li><li>') + '</li></ul>');"),
  },
  {
    rule: 'nosql-injection', about: 'the check of the input stands in a list of steps', pkg: packages,
    fine: [quiz('protect, slowDown, validate({ body: resultSchema })', '...steps'), quiz('protect, slowDown, validate({ body: resultSchema })', 'steps')],
    flawed: [quiz('protect, slowDown', '...steps'), quiz('protect, slowDown', 'steps')],
  },
  {
    rule: 'no-login-check', about: 'the login check stands in a list of steps', pkg: { express: '^4.21.0', jsonwebtoken: '^9.0.2' },
    fine: [posts('protect, limit', '...steps'), posts('protect, limit', 'steps')],
    flawed: [posts('limit', '...steps'), posts('limit', 'steps')],
  },
]);

const view = (text) => ({ 'src/App.jsx': line('export default function App() {', '  return (', '    <main>', `      ${text}`, '      <button onClick="save()">Save</button>', '    </main>', '  );', '}') });
const found = async (files, pkg) => (await look(files, pkg)).hits.filter((h) => /^(?:syntax-error|stray-sign|will-crash)$/.test(h.rule)).map((h) => `${h.rule} ${h.line} ${h.certainty}`);

test('a bracket too many in the text of a page stops some tools, and others show it to people', async () => {
  const old = { react: '^18.3.0', 'react-scripts': '5.0.1' };
  const vite = { react: '^19.2.0', vite: '^8.0.0' };
  // Create React App: the page works, with a sign on it that does not belong there. The rest of the file is checked as usual.
  assert.deepEqual(await found(view('<p>Hello</p>}'), old), ['stray-sign 4 confirmed', 'will-crash 5 confirmed']);
  assert.deepEqual(await found(view('<p>Hello</p>}'), { react: '^18.3.0', vite: '^6.0.0' }), ['stray-sign 4 confirmed', 'will-crash 5 confirmed']);
  // Newer versions of Vite stop with an error.
  assert.deepEqual(await found(view('<p>Hello</p>}'), vite), ['syntax-error 4 confirmed', 'will-crash 5 confirmed']);
  assert.deepEqual(await found(view('<p>Hello</p>>'), old), ['stray-sign 4 confirmed', 'will-crash 5 confirmed']);
  // An arrow in a text belongs there.
  assert.deepEqual(await found(view('<p>Home > Shop</p>'), old), ['will-crash 5 confirmed']);
  assert.deepEqual(await found(view("<p>Home {'>'} Shop</p>"), vite), ['will-crash 5 confirmed']);
});

// Something else is wrong with this one: a tag that nobody closes.
test('a page that no tool can read stays a mistake of its own', async () => {
  assert.deepEqual(await found(view('<p>Hello</p>}<section>'), { react: '^18.3.0', 'react-scripts': '5.0.1' }), ['syntax-error 4 confirmed']);
});

const items = (...rows) => ({ 'src/List.jsx': line('export default function List({ items }) {', '  return (', '    <ul>', ...rows.map((r) => `      ${r}`), '    </ul>', '  );', '}') });
cases([
  {
    rule: 'stray-sign', about: 'signs and notes between the parts of a page', pkg: { react: '^18.3.0', vite: '^6.0.0' },
    fine: [
      items('{items.map((i) => <li key={i.id}>{i.name}</li>)}'),
      items('{/* The newest one comes first */}', '{items.map((i) => <li key={i.id}>{i.name}</li>)}'),
      items('{items.map((i) => <li key={i.id}>{i.name} (<b>{i.size}</b>)</li>)}', '<li>See <a href="https://example.com/help">https://example.com/help</a></li>'),
      items('<li>{items.length}; <b>new</b></li>', '<li><code>// a note</code></li>'),
      items('<li>', '//cdn.example.com/pictures/', '</li>'),
    ],
    flawed: [
      items('{items.map((i) => <li key={i.id}>{i.name}</li>)};'),
      items('// The newest one comes first', '{items.map((i) => <li key={i.id}>{i.name}</li>)}'),
      items('<li>First</li>)', '<li>Second</li>'),
    ],
  },
]);
