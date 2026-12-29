// Bugs that people often write in their first servers with Node and Express.
import { cases, line } from './pairs.js';

const pkg = { express: '^5.2.1', mongoose: '^9.0.0', bcrypt: '^6.0.0', jsonwebtoken: '^9.0.2', dotenv: '^17.0.0', cors: '^2.8.5', mysql2: '^3.11.0' };
const user = { 'User.js': line("import mongoose from 'mongoose';", "export default mongoose.model('User', new mongoose.Schema({ email: { type: String, unique: true, required: true }, password: { type: String, required: true, select: false }, name: String }));") };
const server = (...rows) => ({ ...user, 'server.js': line("import express from 'express';", "import bcrypt from 'bcrypt';", "import jwt from 'jsonwebtoken';", "import User from './User.js';", 'const app = express();', 'app.use(express.json());', ...rows, 'app.listen(process.env.PORT);') });
const bare = (...rows) => ({ 'server.js': line("import express from 'express';", 'const app = express();', ...rows, 'app.listen(process.env.PORT);') });
const mysql = (...rows) => ({ 'server.js': line("import express from 'express';", "import mysql from 'mysql2';", 'const db = mysql.createPool(process.env.DATABASE_URL);', 'const app = express();', 'app.use(express.json());', ...rows, 'app.listen(process.env.PORT);') });
const WRONG = "return res.status(401).json({ message: 'Wrong email or password' });";
const TOKEN = "res.json({ token: jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' }) });";

// Answers
cases([
  {
    rule: 'answered-twice', about: 'an answer without "return", and then another one', pkg,
    fine: [
      server("app.get('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id);', "  if (!user) return res.status(404).json({ message: 'Not found' });", '  res.json({ name: user.name });', '});'),
      server("app.get('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id);', "  if (!user) {", "    res.status(404).json({ message: 'Not found' });", '    return;', '  }', '  res.json({ name: user.name });', '});'),
      bare("app.get('/a', (req, res) => {", "  if (!req.query.a) res.status(400).send('a is missing');", "  else res.send('ok');", '});'),
      bare("app.get('/a', (req, res) => {", "  if (req.query.a) res.send('a');", "  if (!req.query.a) res.send('b');", '});'),
      bare("app.get('/a', (req, res) => {", '  let done = false;', "  if (req.query.a) { res.send('a'); done = true; }", '  if (done) return;', "  res.send('b');", '});'),
      bare("app.get('/a', (req, res) => {", '  switch (req.query.a) {', "    case '1': res.send('one'); break;", "    default: res.send('other');", '  }', '});'),
      { 'load.js': line('export const load = () => fetch(\'/api/items\').then((res) => {', "  if (!res.ok) console.log(res.status);", '  return res.json();', '});') },
    ],
    flawed: [
      server("app.get('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id);', "  if (!user) res.status(404).json({ message: 'Not found' });", '  res.json({ name: user?.name });', '});'),
      bare("app.get('/a', (req, res) => {", "  if (!req.query.a) { res.status(400).send('a is missing'); }", "  return res.send('ok');", '});'),
      mysql("app.get('/items', (req, res) => {", "  db.query('SELECT id, name FROM items LIMIT 50', (err, rows) => {", "    if (err) res.status(500).json({ message: 'Something went wrong' });", '    res.json(rows ?? []);', '  });', '});'),
      bare('const items = [{ id: 1 }, { id: 2 }];', "app.get('/items/:id', (req, res) => {", '  items.forEach((i) => { if (i.id === Number(req.params.id)) return res.json(i); });', "  res.status(404).send('Not found');", '});'),
      bare('const items = [{ id: 1 }, { id: 2 }];', "app.get('/items/:id', (req, res) => {", '  for (const i of items) if (i.id === Number(req.params.id)) res.json(i);', "  res.status(404).send('Not found');", '});'),
      bare("app.get('/a', (req, res) => {", "  res.json({ message: 'Saved' });", "  res.redirect('/');", '});'),
      bare('function fail(res, text) { res.status(400).json({ message: text }); }', "app.get('/a', (req, res) => {", "  if (!req.query.a) fail(res, 'a is missing');", "  res.send('ok');", '});'),
    ],
  },
  {
    rule: 'request-hangs', about: 'a branch in which nobody answers', pkg,
    fine: [
      bare("app.get('/a', (req, res) => { if (req.query.a) res.send('a'); else res.send('b'); });"),
      server("app.get('/names', async (req, res) => { try { res.json(await User.find().select('name').limit(20)); } catch (e) { console.error(e); res.status(500).json({ message: 'Something went wrong' }); } });"),
      server("app.get('/names', async (req, res, next) => { try { res.json(await User.find().select('name').limit(20)); } catch (e) { next(e); } });"),
      server("app.get('/names', async (req, res) => { let names = []; try { names = await User.find().select('name').limit(20); } catch (e) { console.error(e); } res.json(names); });"),
      bare("import fs from 'node:fs';", "app.get('/file', (req, res) => { const s = fs.createReadStream('a.txt'); if (s) s.pipe(res); });"),
      bare("app.get('/a', (req, res) => { if (req.query.a) return res.send('a'); throw new Error('No a'); });"),
      bare('app.use((req, res, next) => { console.log(req.method, req.url); next(); });', "app.get('/', (req, res) => res.send('ok'));"),
      bare("app.use((req, res) => { res.status(404).send('Not found'); });"),
      bare("import log from './log.js';", 'app.use((req, res, next) => log(req, res, next));', "app.get('/', (req, res) => res.send('ok'));"),
    ],
    flawed: [
      bare('app.use((req, res, next) => { console.log(req.method, req.url); });', "app.get('/', (req, res) => res.send('ok'));"),
      bare('const log = (req, res, next) => { console.log(req.method, req.url); };', 'app.use(log);', "app.get('/', (req, res) => res.send('ok'));"),
      server("app.get('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id);', '  if (user) { res.json({ name: user.name }); }', '});'),
      server("app.get('/names', async (req, res) => {", '  try {', "    res.json(await User.find().select('name').limit(20));", '  } catch (e) {', '    console.log(e);', '  }', '});'),
      server("app.get('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id);', '  if (!user) return res.status(404);', '  res.json({ name: user.name });', '});'),
    ],
  },
]);

// Addresses
cases([
  {
    rule: 'route-never-reached', about: 'an address that another one takes first', pkg,
    fine: [
      bare("app.get('/a', (req, res) => res.send('a'));", "app.use((req, res) => res.status(404).send('Not found'));"),
      server("app.get('/users/me', (req, res) => res.json({ me: true }));", "app.get('/users/:id', async (req, res) => { const user = await User.findById(req.params.id); if (!user) return res.sendStatus(404); res.json({ name: user.name }); });"),
      server("app.get('/users/:id', (req, res) => res.json({ id: req.params.id }));", "app.post('/users/me', (req, res) => res.json({ me: true }));"),
      server("app.get('/users/:id', (req, res, next) => { if (req.params.id === 'me') return next(); res.json({ id: req.params.id }); });", "app.get('/users/me', (req, res) => res.json({ me: true }));"),
      bare("app.use('/api', (req, res) => res.status(410).send('This is gone'));", "app.get('/a', (req, res) => res.send('a'));"),
      bare("if (process.env.CLOSED) app.use((req, res) => res.status(503).send('Closed'));", "app.get('/a', (req, res) => res.send('a'));"),
      bare("app.get('/users/:id(\\\\d+)', (req, res) => res.json({ id: req.params.id }));", "app.get('/users/me', (req, res) => res.json({ me: true }));"),
    ],
    flawed: [
      bare("app.use((req, res) => res.status(404).send('Not found'));", "app.get('/a', (req, res) => res.send('a'));"),
      bare("app.get('/{*rest}', (req, res) => res.sendFile('/app/index.html'));", "app.get('/api/a', (req, res) => res.send('a'));"),
      server("app.get('/users/:id', async (req, res) => { const user = await User.findById(req.params.id); if (!user) return res.sendStatus(404); res.json({ name: user.name }); });", "app.get('/users/me', (req, res) => res.json({ me: true }));"),
      bare("app.get('/a', (req, res) => res.send('a'));", "app.get('/a', (req, res) => res.send('b'));"),
    ],
  },
  {
    rule: 'route-never-reached', about: 'a file with addresses that the server never uses', pkg,
    fine: [
      { ...bare("app.use('/items', items);"), 'server.js': line("import express from 'express';", "import items from './items.js';", 'const app = express();', "app.use('/items', items);", 'app.listen(process.env.PORT);'), 'items.js': line("import { Router } from 'express';", 'const router = Router();', "router.get('/', (req, res) => res.json([]));", 'export default router;') },
      { 'server.js': line("const express = require('express');", "const fs = require('node:fs');", 'const app = express();', "for (const f of fs.readdirSync('./routes')) app.use('/', require(`./routes/${f}`));", 'app.listen(process.env.PORT);'), 'routes/items.js': line("const router = require('express').Router();", "router.get('/items', (req, res) => res.json([]));", 'module.exports = router;') },
    ],
    flawed: { 'server.js': line("import express from 'express';", "import items from './items.js';", 'const app = express();', "app.get('/', (req, res) => res.send('ok'));", 'app.listen(process.env.PORT);'), 'items.js': line("import { Router } from 'express';", 'const router = Router();', "router.get('/items', (req, res) => res.json([]));", 'export default router;') },
  },
  {
    rule: 'wrong-param', about: 'a name that is not in the address', pkg,
    fine: [
      server("app.get('/users/:userId', async (req, res) => {", '  const user = await User.findById(req.params.userId);', "  if (!user) return res.status(404).json({ message: 'Not found' });", '  res.json({ name: user.name });', '});'),
      { 'server.js': line("import express from 'express';", "import posts from './posts.js';", 'const app = express();', "app.use('/users/:userId/posts', posts);", 'app.listen(process.env.PORT);'), 'posts.js': line("import { Router } from 'express';", 'const router = Router({ mergeParams: true });', "router.get('/:id', (req, res) => res.json({ id: req.params.id, user: req.params.userId }));", 'export default router;') },
    ],
    flawed: [
      server("app.get('/users/:userId', async (req, res) => {", '  const user = await User.findById(req.params.id);', "  if (!user) return res.status(404).json({ message: 'Not found' });", '  res.json({ name: user.name });', '});'),
      server('const show = async (req, res) => {', '  const { id } = req.params;', '  const user = await User.findById(id);', "  if (!user) return res.status(404).json({ message: 'Not found' });", '  res.json({ name: user.name });', '};', "app.get('/users/:userId', show);"),
    ],
  },
  {
    rule: 'wrong-param', about: 'a page that asks for another name than its route has', pkg: { react: '^19.0.0', 'react-dom': '^19.0.0', 'react-router-dom': '^7.0.0' },
    fine: { 'App.jsx': line("import { Route, Routes } from 'react-router-dom';", "import Item from './Item.jsx';", 'export default function App() {', '  return <Routes><Route path="/items/:id" element={<Item />} /></Routes>;', '}'), 'Item.jsx': line("import { useParams } from 'react-router-dom';", 'export default function Item() {', '  const { id } = useParams();', '  return <p>{id}</p>;', '}') },
    flawed: { 'App.jsx': line("import { Route, Routes } from 'react-router-dom';", "import Item from './Item.jsx';", 'export default function App() {', '  return <Routes><Route path="/items/:itemId" element={<Item />} /></Routes>;', '}'), 'Item.jsx': line("import { useParams } from 'react-router-dom';", 'export default function Item() {', '  const { id } = useParams();', '  return <p>{id}</p>;', '}') },
  },
]);

// What people send
cases([
  {
    rule: 'body-not-read', about: 'a server that never reads what is sent', pkg,
    fine: [
      bare('app.use(express.json());', "app.post('/names', (req, res) => res.json({ saved: req.body.name }));"),
      bare("app.post('/names', express.json(), (req, res) => res.json({ saved: req.body.name }));"),
      { 'server.js': line("const express = require('express');", "const bodyParser = require('body-parser');", 'const app = express();', 'app.use(bodyParser.json());', "app.post('/names', (req, res) => res.json({ saved: req.body.name }));", 'app.listen(process.env.PORT);') },
      bare("app.post('/hook', express.raw({ type: 'application/json' }), (req, res) => res.json({ size: req.body.length }));", 'app.use(express.json());'),
    ],
    flawed: [
      bare("app.post('/names', (req, res) => res.json({ saved: req.body.name }));"),
      bare("app.post('/names', (req, res) => res.json({ saved: req.body.name }));", 'app.use(express.json());'),
      { 'server.js': line("import express from 'express';", 'const app = express();', 'app.use(express.json());', "app.post('/names', (req, res) => res.json({ saved: req.body.name }));", "app.get('/', (req, res) => res.sendFile('/app/index.html'));", 'app.listen(process.env.PORT);'), 'index.html': '<!doctype html><html lang="en"><head><title>Names</title></head><body><form action="/names" method="post"><label>Name <input name="name" required></label><button>Save</button></form></body></html>' },
    ],
  },
]);

// Logins
cases([
  {
    rule: 'login-without-password', about: 'a password check that nobody waits for', pkg,
    fine: [
      server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", `  if (!user || !(await bcrypt.compare(req.body.password, user.password))) ${WRONG}`, `  ${TOKEN}`, '});'),
      server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", '  const isRight = Boolean(user) && await bcrypt.compare(req.body.password, user.password);', `  if (!isRight) ${WRONG}`, `  ${TOKEN}`, '});'),
      server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", `  if (!user) ${WRONG}`, `  bcrypt.compare(req.body.password, user.password).then((ok) => { if (!ok) ${WRONG} ${TOKEN} }).catch(() => res.sendStatus(500));`, '});'),
      server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", `  if (!user || !bcrypt.compareSync(req.body.password, user.password)) ${WRONG}`, `  ${TOKEN}`, '});'),
    ],
    flawed: [
      server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", `  if (!user || !bcrypt.compare(req.body.password, user.password)) ${WRONG}`, `  ${TOKEN}`, '});'),
      server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", '  const isRight = bcrypt.compare(req.body.password, user.password);', `  if (!isRight) ${WRONG}`, `  ${TOKEN}`, '});'),
      { ...server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", `  if (!user || !user.matchPassword(req.body.password)) ${WRONG}`, `  ${TOKEN}`, '});'), 'User.js': line("import bcrypt from 'bcrypt';", "import mongoose from 'mongoose';", 'const schema = new mongoose.Schema({ email: { type: String, unique: true, required: true }, password: { type: String, required: true, select: false } });', 'schema.methods.matchPassword = async function (password) { return bcrypt.compare(password, this.password); };', "export default mongoose.model('User', schema);") },
    ],
  },
  {
    rule: 'login-without-password', about: 'a login that takes an empty list for a person', pkg,
    fine: mysql("app.post('/login', (req, res) => {", "  db.query('SELECT id FROM users WHERE email = ? AND password_hash = SHA2(?, 512)', [req.body.email, req.body.password], (err, rows) => {", "    if (err) return res.sendStatus(500);", "    if (!rows.length) return res.status(401).json({ message: 'Wrong email or password' });", "    res.json({ token: createToken(rows[0].id) });", '  });', '});', "function createToken(id) { return require('jsonwebtoken').sign({ id }, process.env.JWT_SECRET, { expiresIn: '1h' }); }"),
    flawed: [
      mysql("app.post('/login', (req, res) => {", "  db.query('SELECT id FROM users WHERE email = ? AND password_hash = SHA2(?, 512)', [req.body.email, req.body.password], (err, rows) => {", "    if (err) return res.sendStatus(500);", "    if (!rows) return res.status(401).json({ message: 'Wrong email or password' });", "    res.json({ token: createToken(rows[0]?.id) });", '  });', '});', "function createToken(id) { return require('jsonwebtoken').sign({ id }, process.env.JWT_SECRET, { expiresIn: '1h' }); }"),
      server("app.post('/login', async (req, res) => {", '  const user = await User.find({ email: String(req.body.email), password: String(req.body.password) });', `  if (!user) ${WRONG}`, `  ${TOKEN}`, '});'),
    ],
  },
  {
    rule: 'check-fails-open', about: 'a refusal without "return" in front of next()', pkg,
    fine: server('const check = (req, res, next) => {', "  const token = req.headers.authorization?.split(' ')[1];", "  if (!token) return res.status(401).json({ message: 'Log in first' });", "  try { req.user = jwt.verify(token, process.env.JWT_SECRET); } catch { return res.status(401).json({ message: 'Log in first' }); }", '  next();', '};', "app.get('/me', check, async (req, res) => res.json({ id: req.user.id }));"),
    flawed: server('const check = (req, res, next) => {', "  const token = req.headers.authorization?.split(' ')[1];", "  if (!token) res.status(401).json({ message: 'Log in first' });", '  try { req.user = jwt.verify(token, process.env.JWT_SECRET); } catch { req.user = null; }', '  next();', '};', "app.get('/me', check, async (req, res) => res.json({ id: req.user?.id }));"),
  },
  {
    rule: 'login-never-works', about: 'a password that is compared with a new hash', pkg,
    fine: server("app.post('/register', async (req, res) => {", '  const hashed = await bcrypt.hash(req.body.password, 12);', '  await User.create({ email: String(req.body.email), password: hashed });', '  res.sendStatus(201);', '});'),
    flawed: [
      server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", '  const hashed = await bcrypt.hash(req.body.password, 12);', `  if (!user || hashed !== user.password) ${WRONG}`, `  ${TOKEN}`, '});'),
      server("app.post('/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", `  if (!user || !(await bcrypt.compare(user.password, req.body.password))) ${WRONG}`, `  ${TOKEN}`, '});'),
      server("app.post('/login', async (req, res) => {", '  const hashed = await bcrypt.hash(req.body.password, 12);', '  const user = await User.findOne({ email: String(req.body.email), password: hashed });', `  if (!user) ${WRONG}`, `  ${TOKEN}`, '});'),
    ],
  },
]);

// Data
cases([
  {
    rule: 'empty-list-true', about: 'an empty list that counts as found', pkg,
    fine: [
      server("app.get('/names', async (req, res) => {", "  const names = await User.find().select('name').limit(20);", "  if (!names.length) return res.status(404).json({ message: 'Nobody yet' });", '  res.json(names);', '});'),
      server("app.get('/names', async (req, res) => {", "  const names = await User.find().select('name').limit(20);", "  if (!names || names.length === 0) return res.status(404).json({ message: 'Nobody yet' });", '  res.json(names);', '});'),
      server("app.post('/register', async (req, res) => {", '  const exists = await User.findOne({ email: String(req.body.email) });', "  if (exists) return res.status(409).json({ message: 'This address is taken' });", '  res.sendStatus(201);', '});'),
      { 'page.js': line("const list = ['a', 'b'];", "const first = list.find((x) => x === 'a');", 'if (first) console.log(first);') },
    ],
    flawed: [
      server("app.post('/register', async (req, res) => {", '  const exists = await User.find({ email: String(req.body.email) });', "  if (exists) return res.status(409).json({ message: 'This address is taken' });", '  res.sendStatus(201);', '});'),
      server("app.get('/names', async (req, res) => {", "  const names = await User.find().select('name').limit(20);", "  if (!names) return res.status(404).json({ message: 'Nobody yet' });", '  res.json(names);', '});'),
      mysql("app.get('/items/:id', async (req, res) => {", "  const [rows] = await db.promise().query('SELECT id, name FROM items WHERE id = ?', [req.params.id]);", '  if (!rows) return res.sendStatus(404);', '  res.json(rows[0]);', '});'),
      mysql("app.get('/items/:id', (req, res) => {", "  db.query('SELECT id, name FROM items WHERE id = ?', [req.params.id], (err, rows) => {", '    if (err) return res.sendStatus(500);', '    if (!rows) return res.sendStatus(404);', '    res.json(rows[0]);', '  });', '});'),
    ],
  },
  {
    rule: 'old-entry-sent', about: 'an answer with the entry from before the change', pkg,
    fine: [
      server("app.put('/users/:id', async (req, res) => {", '  const updated = await User.findByIdAndUpdate(req.params.id, { name: String(req.body.name) }, { new: true });', "  if (!updated) return res.status(404).json({ message: 'Not found' });", '  res.json({ name: updated.name });', '});'),
      server("app.put('/users/:id', async (req, res) => {", "  const updated = await User.findByIdAndUpdate(req.params.id, { name: String(req.body.name) }, { returnDocument: 'after' });", "  if (!updated) return res.status(404).json({ message: 'Not found' });", '  res.json(updated);', '});'),
      server("app.put('/users/:id', async (req, res) => {", '  const updated = await User.findByIdAndUpdate(req.params.id, { name: String(req.body.name) });', "  if (!updated) return res.status(404).json({ message: 'Not found' });", "  res.json({ message: 'Saved' });", '});'),
    ],
    flawed: [
      server("app.put('/users/:id', async (req, res) => {", '  const updated = await User.findByIdAndUpdate(req.params.id, { name: String(req.body.name) });', "  if (!updated) return res.status(404).json({ message: 'Not found' });", '  res.json({ name: updated.name });', '});'),
      server("app.put('/users/:id', async (req, res) => {", '  const updated = await User.findOneAndUpdate({ _id: req.params.id }, { name: String(req.body.name) }, { runValidators: true });', '  res.json(updated);', '});'),
    ],
  },
  {
    rule: 'missing-await', about: 'a question to the database that nobody waits for', pkg,
    fine: server("app.get('/names', async (req, res) => { const query = User.find().select('name'); const users = await query.limit(20); res.json(users); });"),
    flawed: [
      server("app.get('/names', async (req, res) => { const users = User.find().select('name').limit(20); res.json(users); });"),
      server("app.get('/users/:id', async (req, res) => { const user = User.findById(req.params.id); if (!user) return res.sendStatus(404); res.json({ ok: true }); });"),
      server('async function nameOf(id) { const u = await User.findById(id); return u?.name; }', "app.get('/users/:id', async (req, res) => { const name = nameOf(req.params.id); if (!name) return res.sendStatus(404); res.json({ name }); });"),
    ],
  },
  {
    rule: 'never-saved', about: 'a change that is never written to the database', pkg,
    fine: [
      server("app.put('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id);', "  if (!user) return res.status(404).json({ message: 'Not found' });", '  user.name = String(req.body.name);', '  await user.save();', '  res.json({ name: user.name });', '});'),
      server("app.get('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id);', "  if (!user) return res.status(404).json({ message: 'Not found' });", '  user.password = undefined;', '  res.json(user);', '});'),
      server("app.get('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id).lean();', "  if (!user) return res.status(404).json({ message: 'Not found' });", '  user.link = `/users/${user._id}`;', '  res.json(user);', '});'),
    ],
    flawed: server("app.put('/users/:id', async (req, res) => {", '  const user = await User.findById(req.params.id);', "  if (!user) return res.status(404).json({ message: 'Not found' });", '  user.name = String(req.body.name);', "  res.json({ message: 'Saved', name: user.name });", '});'),
  },
  {
    rule: 'number-or-text', about: 'a number that is compared with a text from the address', pkg,
    fine: [
      bare("const items = [{ id: 1, name: 'Pen' }];", "app.get('/items/:id', (req, res) => {", '  const item = items.find((i) => i.id === Number(req.params.id));', "  if (!item) return res.status(404).send('Not found');", '  res.json(item);', '});'),
      bare("const items = [{ id: 1, name: 'Pen' }];", "app.get('/items/:id', (req, res) => {", '  const id = parseInt(req.params.id, 10);', '  const item = items.find((i) => i.id === id);', "  if (!item) return res.status(404).send('Not found');", '  res.json(item);', '});'),
      bare("const items = [{ id: 'pen', name: 'Pen' }];", "app.get('/items/:id', (req, res) => {", '  const item = items.find((i) => i.id === req.params.id);', "  if (!item) return res.status(404).send('Not found');", '  res.json(item);', '});'),
    ],
    flawed: [
      bare("const items = [{ id: 1, name: 'Pen' }];", "app.get('/items/:id', (req, res) => {", '  const item = items.find((i) => i.id === req.params.id);', "  if (!item) return res.status(404).send('Not found');", '  res.json(item);', '});'),
      bare("let items = [{ id: 1, name: 'Pen' }];", "app.delete('/items/:id', (req, res) => {", '  const { id } = req.params;', '  items = items.filter((i) => i.id !== id);', '  res.sendStatus(204);', '});'),
    ],
  },
  {
    rule: 'number-or-text', about: 'a page that looks for a number with the text from its address', pkg: { react: '^19.0.0', 'react-dom': '^19.0.0', 'react-router-dom': '^7.0.0' },
    fine: { 'items.js': "export default [{ id: 1, name: 'Pen' }];", 'Item.jsx': line("import { useParams } from 'react-router-dom';", "import items from './items.js';", 'export default function Item() {', '  const { id } = useParams();', '  const item = items.find((i) => String(i.id) === id);', '  return <p>{item?.name}</p>;', '}') },
    flawed: { 'items.js': "export default [{ id: 1, name: 'Pen' }];", 'Item.jsx': line("import { useParams } from 'react-router-dom';", "import items from './items.js';", 'export default function Item() {', '  const { id } = useParams();', '  const item = items.find((i) => i.id === id);', '  return <p>{item?.name}</p>;', '}') },
  },
  {
    rule: 'will-crash', about: 'an answer of the database that nobody checks for an error', pkg,
    fine: [
      mysql("app.get('/items', (req, res) => { db.query('SELECT id, name FROM items LIMIT 50', (err, rows) => { if (err) return res.sendStatus(500); res.json(rows.map((r) => r.name)); }); });"),
      mysql("app.get('/items', (req, res) => { db.query('SELECT id, name FROM items LIMIT 50', (err, rows) => { res.json(rows?.map((r) => r.name) ?? []); }); });"),
    ],
    flawed: mysql("app.get('/items', (req, res) => { db.query('SELECT id, name FROM items LIMIT 50', (err, rows) => { res.json(rows.map((r) => r.name)); }); });"),
  },
  {
    rule: 'will-crash', about: 'a model that points to a name that no model has', pkg,
    fine: { ...user, 'Post.js': line("import mongoose from 'mongoose';", "export default mongoose.model('Post', new mongoose.Schema({ title: String, author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }));"), 'server.js': line("import express from 'express';", "import Post from './Post.js';", "import './User.js';", 'const app = express();', "app.get('/posts', async (req, res) => res.json(await Post.find().populate('author', 'name').limit(50)));", 'app.listen(process.env.PORT);') },
    flawed: { ...user, 'Post.js': line("import mongoose from 'mongoose';", "export default mongoose.model('Post', new mongoose.Schema({ title: String, author: { type: mongoose.Schema.Types.ObjectId, ref: 'user' } }));"), 'server.js': line("import express from 'express';", "import Post from './Post.js';", "import './User.js';", 'const app = express();', "app.get('/posts', async (req, res) => res.json(await Post.find().populate('author', 'name').limit(50)));", 'app.listen(process.env.PORT);') },
  },
  {
    rule: 'will-crash', about: 'an error handler with one value too few', pkg,
    fine: bare("app.get('/a', (req, res) => res.send('a'));", "app.use((err, req, res, next) => { console.error(err); res.status(500).send('Something went wrong'); });"),
    flawed: bare("app.get('/a', (req, res) => res.send('a'));", "app.use((err, req, res) => { console.error(err); res.status(500).send('Something went wrong'); });"),
  },
]);

// Files that do not fit together
cases([
  {
    rule: 'broken-import', about: 'a file that does not hand out what another one asks for', pkg: { ...pkg, react: '^19.0.0' },
    fine: [
      { 'a.js': 'export const add = (a, b) => a + b;\nexport default add;\n', 'b.js': "import sum, { add } from './a.js';\nconsole.log(sum(1, 2), add(1, 2));\n" },
      { 'a.js': "export * from './c.js';\n", 'c.js': 'export const add = (a, b) => a + b;\n', 'b.js': "import { add } from './a.js';\nconsole.log(add(1, 2));\n" },
      { 'a.ts': 'export interface Item { id: number }\nexport type Items = Item[];\nexport enum Kind { A, B }\nexport abstract class Base {}\nexport declare const x: number;\n', 'b.ts': "import { Item, Items, Kind, Base, x } from './a';\nconst all: Items = [];\nexport const one: Item | undefined = all[0];\nconsole.log(Kind.A, Base, x);\n" },
      { 'a.js': 'module.exports = { add: (a, b) => a + b };\n', 'b.js': "const { add } = require('./a');\nconsole.log(add(1, 2));\n" },
      { 'a.js': "module.exports = require('./c');\n", 'c.js': 'exports.add = (a, b) => a + b;\n', 'b.js': "const { add } = require('./a');\nconsole.log(add(1, 2));\n" },
      { 'a.js': 'exports.add = (a, b) => a + b;\n', 'b.mjs': "import { add } from './a.js';\nconsole.log(add(1, 2));\n" },
      { 'a.js': "console.log('Started');\n", 'b.js': "require('./a');\nimport('./a.js');\n" },
    ],
    flawed: [
      { 'server.js': line("const express = require('express');", "const items = require('./items');", 'const app = express();', "app.use('/items', items);", 'app.listen(process.env.PORT);'), 'items.js': line("const express = require('express');", 'const router = express.Router();', "router.get('/', (req, res) => res.json([]));") },
      { 'Card.jsx': 'export default function Card() { return <p>Card</p>; }\n', 'App.jsx': "import { Card } from './Card.jsx';\nexport default function App() { return <Card />; }\n" },
      { 'Card.jsx': 'export function Card() { return <p>Card</p>; }\n', 'App.jsx': "import Card from './Card.jsx';\nexport default function App() { return <Card />; }\n" },
      { 'a.js': 'module.exports = { add: (a, b) => a + b };\n', 'b.js': "const { sum } = require('./a');\nconsole.log(sum(1, 2));\n" },
    ],
  },
  {
    rule: 'settings-not-loaded', about: 'settings in .env that nothing reads', pkg,
    fine: [
      { 'server.js': line("import 'dotenv/config';", "import express from 'express';", 'const app = express();', "app.get('/', (req, res) => res.send(process.env.TITLE));", 'app.listen(process.env.PORT);'), '.env.example': 'TITLE=\nPORT=3000\n' },
      { 'server.js': line("import express from 'express';", 'const app = express();', "app.get('/', (req, res) => res.send(process.env.TITLE));", 'app.listen(process.env.PORT);'), '.env.example': 'TITLE=\nPORT=3000\n', 'package.json': JSON.stringify({ name: 'app', type: 'module', scripts: { start: 'node --env-file=.env server.js' }, dependencies: pkg }) },
      { 'server.js': line("import express from 'express';", 'const app = express();', "app.get('/', (req, res) => res.send(process.env.TITLE));", 'app.listen(process.env.PORT);'), '.env.example': 'TITLE=\nPORT=3000\n', 'compose.yaml': 'services:\n  app:\n    build: .\n    env_file: .env\n' },
    ],
    flawed: { 'server.js': line("import express from 'express';", 'const app = express();', "app.get('/', (req, res) => res.send(process.env.TITLE));", 'app.listen(process.env.PORT);'), '.env.example': 'TITLE=\nPORT=3000\n' },
  },
]);
