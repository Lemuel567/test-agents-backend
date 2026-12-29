// What an exam with eight unseen student apps showed: harmless code that was reported, next to the flaw it looks like.
import { cases, line } from './pairs.js';

const pkg = { express: '5.0.0', mongoose: '8.0.0' };
const book = line("const mongoose = require('mongoose');", "module.exports = mongoose.model('Book', new mongoose.Schema({ title: String, member: String }));");
const server = (...rows) => line("const express = require('express');", "const Book = require('./book');", 'const app = express();', ...rows, 'app.listen(process.env.PORT);');
const loginRouter = (...last) => line("const express = require('express');", "const crypto = require('node:crypto');", 'const router = express.Router();', 'const isLoggedIn = (req) => req.headers.cookie === crypto.createHash("sha256").update(process.env.ADMIN_PASSWORD).digest("hex");', "router.get('/login', (req, res) => res.render('login'));", ...last, 'module.exports = router;');
const gate = line('router.use((req, res, next) => {', "  if (!isLoggedIn(req)) return res.redirect('/login');", '  next();', '});');
const books = line("const express = require('express');", "const Book = require('./book');", 'const router = express.Router();', "router.post('/', async (req, res) => { await Book.create({ title: String(req.body.title) }); res.redirect('/books'); });", "router.delete('/:id', async (req, res) => { await Book.findByIdAndDelete(req.params.id); res.redirect('/books'); });", 'module.exports = router;');
const mounted = server('app.use(express.urlencoded({ extended: false }));', "app.use(require('./auth'));", "app.use('/books', require('./books'));");
const page = (body, head = '') => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Shop</title>${head}</head><body><h1>Shop</h1>\n${body}\n</body></html>\n`;
const react = { react: '19.0.0', 'react-dom': '19.0.0' };

cases([
  {
    rule: 'no-login-check', about: 'the login check stands in a router that is plugged in first', pkg, sure: true,
    fine: [
      { 'app.js': mounted, 'auth.js': loginRouter(gate), 'books.js': books, 'book.js': book },
      { 'app.js': server("app.use('/', require('./auth'));", "app.use('/books', require('./books'));"), 'auth.js': loginRouter(gate), 'books.js': books, 'book.js': book },
    ],
    flawed: [
      // The router has no check, the check comes too late, or it only counts for a part of the addresses.
      { 'app.js': mounted, 'auth.js': loginRouter("router.post('/logout', (req, res) => { if (!isLoggedIn(req)) return res.end(); res.clearCookie('id').end(); });"), 'books.js': books, 'book.js': book },
      { 'app.js': server("app.use('/books', require('./books'));", "app.use(require('./auth'));"), 'auth.js': loginRouter(gate), 'books.js': books, 'book.js': book },
      { 'app.js': server("app.use('/account', require('./auth'));", "app.use('/books', require('./books'));"), 'auth.js': loginRouter(gate), 'books.js': books, 'book.js': book },
    ],
  },
  {
    rule: 'no-owner-check', about: 'one password for everybody who works there', pkg, sure: true,
    fine: [{ 'app.js': mounted, 'auth.js': loginRouter(gate), 'books.js': books, 'book.js': book }],
    flawed: [{ 'app.js': mounted, 'auth.js': loginRouter(line('router.use((req, res, next) => {', '  req.user = findUser(req.headers.cookie);', "  if (!req.user) return res.redirect('/login');", '  next();', '});')), 'books.js': books, 'book.js': book }],
  },
  {
    rule: 'nosql-injection', about: 'forms that can only send texts', pkg, sure: true,
    fine: [
      { 'book.js': book, 'app.js': server('app.use(express.urlencoded({ extended: false }));', "app.post('/issue', async (req, res) => { res.json(await Book.findOne({ member: req.body.member })); });") },
      { 'book.js': book, 'app.js': server('app.use(express.urlencoded());', "app.post('/issue', async (req, res) => { res.json(await Book.findOne({ member: req.body.member })); });") },
    ],
    flawed: [
      { 'book.js': book, 'app.js': server('app.use(express.urlencoded({ extended: true }));', "app.post('/issue', async (req, res) => { res.json(await Book.findOne({ member: req.body.member })); });") },
      { 'book.js': book, 'app.js': server('app.use(express.urlencoded({ extended: false }));', 'app.use(express.json());', "app.post('/issue', async (req, res) => { res.json(await Book.findOne({ member: req.body.member })); });") },
    ],
  },
  {
    rule: 'regex-from-input', about: 'signs that mean something in a pattern are made harmless', pkg, sure: true,
    fine: [
      { 'book.js': book, 'app.js': server("app.get('/books', async (req, res) => {", "  const search = String(req.query.search ?? '').trim();", "  const pattern = new RegExp(search.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'), 'i');", '  res.json(await Book.find({ title: pattern }));', '});') },
      { 'book.js': book, 'app.js': server("app.get('/books', async (req, res) => {", "  const search = String(req.query.search).replace(/[-/\\\\^$*+?.()|[\\]{}]/g, '\\\\$&');", "  res.json(await Book.find({ title: { $regex: search, $options: 'i' } }));", '});') },
    ],
    flawed: [
      { 'book.js': book, 'app.js': server("app.get('/books', async (req, res) => {", "  const search = String(req.query.search ?? '').replace(/\\s+/g, ' ');", "  const pattern = new RegExp(search, 'i');", '  res.json(await Book.find({ title: pattern }));', '});') },
    ],
  },
  {
    rule: 'error-details-leak', about: 'a function that only gets own words', pkg,
    fine: [
      { 'book.js': book, 'app.js': server("const showLogin = (res, status, error) => res.status(status).render('login', { error });", "app.get('/login', (req, res) => showLogin(res, 200, null));", "app.post('/login', (req, res) => showLogin(res, 401, 'Wrong password.'));") },
    ],
    flawed: [
      { 'book.js': book, 'app.js': server("const showLogin = (res, status, error) => res.status(status).render('login', { error });", "app.post('/login', async (req, res) => { try { await check(req.body); } catch (e) { showLogin(res, 500, e); } });") },
    ],
  },
  {
    rule: 'placeholder-text', about: 'an address that shows what to type', pkg: react,
    fine: [
      { 'src/App.jsx': line('export default function App() {', "  const problem = 'Enter a valid email, like name@example.com.';", '  return <p>{problem}</p>;', '}') },
      { 'index.html': page('<p>Use an address such as name@example.com.</p>') },
    ],
    flawed: [
      { 'src/App.jsx': line('export default function App() {', '  return <footer><p>Write to us: info@example.com</p></footer>;', '}') },
      { 'index.html': page('<footer>Email: info@example.com</footer>') },
    ],
  },
  {
    rule: 'site-render-blocking', about: 'the script that sets dark colours',
    fine: [{ 'index.html': page('<p>Hello</p>', '<script src="/theme-init.js"></script>'), 'theme-init.js': "document.documentElement.classList.toggle('dark', localStorage.theme === 'dark');\n" }],
    flawed: [{ 'index.html': page('<p>Hello</p>', '<script src="/shop.js"></script>'), 'shop.js': 'console.log(1);\n' }],
  },
  {
    rule: 'password-on-page', about: 'labels, and scripts that no visitor gets', pkg: react, sure: true,
    fine: [
      { 'src/register.component.html': `<label for="username">{{t('username-label')}}</label><input id="username"><label for="password">{{t('password-label')}}</label><input id="password" type="password">` },
      { 'src/messages.ts': "export const labels = { username: 'label.username', password: 'label.password' };\n" },
      { 'deployments/mongo-init.js': "db.createUser({ user: 'shop', pwd: 'hunting4trees', roles: ['readWrite'] });\n" },
      { 'src/Login.jsx': line('export default function Login() {', "  const start = { email: 'demo@shop.com', password: 'demo' };", '  return <input defaultValue={start.email} />;', '}') },
      { 'setup.html': '<p>The folder owner_is_admin: production</p><form><input type="password" name="password"></form>' },
    ],
    flawed: [
      { 'src/Login.jsx': line('export default function Login() {', "  const start = { email: 'admin@shop.com', password: 'admin123' };", '  return <input defaultValue={start.email} />;', '}') },
      { 'login.html': '<p>Username - admin, password - hunting4trees</p><form><input name="u"><input type="password" name="p"></form>' },
    ],
  },
  {
    rule: 'will-crash', about: 'the other side of a link between Django models',
    fine: [
      { 'requirements.txt': 'django==5.2\n', 'manage.py': 'import django\n', 'api/models.py': line('from django.db import models', 'from django_cryptography.fields import encrypt', 'from api.base import SyncedModel', 'class File(models.Model):', '    path = models.TextField()', 'class Photo(SyncedModel):', '    main_file = models.OneToOneField(File, on_delete=models.CASCADE)'), 'api/base.py': line('from django.db import models', 'class SyncedModel(models.Model):', '    changed = models.DateTimeField(auto_now=True)', '    class Meta:', '        abstract = True'), 'api/views.py': line('from api.models import File', 'def orphans():', '    return File.objects.filter(photo=None)') },
    ],
    flawed: [
      { 'requirements.txt': 'django==5.2\n', 'manage.py': 'import django\n', 'api/models.py': line('from django.db import models', 'class File(models.Model):', '    path = models.TextField()'), 'api/views.py': line('from api.models import File', 'def orphans():', '    return File.objects.filter(photo=None)') },
    ],
  },
  {
    rule: 'undefined-name', about: 'the object is of a class below the one that is named',
    fine: [
      { 'storage.php': line('<?php', 'abstract class Storage { abstract public function put(string $a): void; }', 'class CloudStorage extends Storage {', '  public function put(string $a): void { touch($a); }', '  public function sign(string $a): string { return $a; }', '}'), 'upload.php': line('<?php', "require 'storage.php';", 'function start(Storage $storage) {', "  if (!$storage instanceof CloudStorage) { exit('Not supported'); }", "  return $storage->sign('a');", '}') },
    ],
    flawed: [
      { 'storage.php': line('<?php', 'class Storage { public function put(string $a): void { touch($a); } }', 'class CloudStorage extends Storage {', '  public function send(string $a): string { return $a; }', '}'), 'upload.php': line('<?php', "require 'storage.php';", 'function start(Storage $storage) {', "  return $storage->sign('a');", '}') },
    ],
  },
]);
