// Gaps that show up as soon as real people use an app: orders that nobody paid for, data that is gone after a restart, a lost password that nobody can replace.
import { cases, line } from './pairs.js';

const django = { 'requirements.txt': 'django==5.2\n', 'store/models.py': line('from django.db import models', 'class Order(models.Model):', "    STATUS_PENDING = 'pending'", "    STATUS_PAID = 'paid'", '    user = models.ForeignKey("auth.User", on_delete=models.CASCADE)', '    status = models.CharField(max_length=20, default=STATUS_PENDING)'), 'store/urls.py': line('from django.urls import path', 'from . import views', 'urlpatterns = [path("checkout/", views.checkout, name="checkout")]') };
const checkout = (...rows) => ({ ...django, 'store/views.py': line('from django.contrib.auth.decorators import login_required', 'from django.shortcuts import redirect, render', 'from .models import Order', '@login_required', 'def checkout(request):', "    if request.method == 'POST':", '        order = Order(user=request.user)', ...rows.map((r) => `        ${r}`), '        order.save()', "        return redirect('done')", "    return render(request, 'checkout.html')") });
const flaskDb = (uri, extra = {}) => ({ 'requirements.txt': 'flask==3.1.0\nflask-sqlalchemy==3.1.1\ngunicorn==23.0.0\n', 'app.py': line('import os', 'from flask import Flask', 'from flask_sqlalchemy import SQLAlchemy', 'app = Flask(__name__)', `app.config["SQLALCHEMY_DATABASE_URI"] = ${uri}`, 'db = SQLAlchemy(app)', 'class Item(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '@app.route("/", methods=["POST"])', 'def add():', '    db.session.add(Item())', '    db.session.commit()', '    return "ok"'), ...extra });
const render = (...rows) => ({ 'render.yaml': line('services:', '  - type: web', '    name: shop', '    env: python', '    startCommand: gunicorn app:app', ...rows) });
const php = (files) => ({ 'db.php': line('<?php', "$db = new mysqli('localhost', getenv('DB_USER'), getenv('DB_PASS'), 'school');"), ...files });
const phpLogin = (...rows) => line('<?php', ...rows, "require 'db.php';", "if ($_SERVER['REQUEST_METHOD'] === 'POST') {", "  $q = $db->prepare('SELECT id, password FROM users WHERE email = ?');", "  $q->bind_param('s', $_POST['email']);", '  $q->execute();', '  $user = $q->get_result()->fetch_assoc();', "  if ($user && password_verify($_POST['password'], $user['password'])) {", '    session_regenerate_id(true);', "    $_SESSION['user_id'] = $user['id'];", "    header('Location: home.php');", '    exit;', '  }', '}', '?>', '<!doctype html><html lang="en"><head><title>Log in</title></head><body>', '<form method="post"><input name="email" aria-label="Email"><input name="password" type="password" aria-label="Password"><button>Log in</button></form>', '</body></html>');
const node = { express: '5.0.0', bcrypt: '6.0.0', jsonwebtoken: '9.0.0', mongoose: '8.0.0' };
const nodeApp = (extra = {}) => ({
  'models/User.js': line("const mongoose = require('mongoose');", "module.exports = mongoose.model('User', new mongoose.Schema({ email: { type: String, unique: true }, password: { type: String, select: false } }));"),
  'server.js': line("const express = require('express');", "const bcrypt = require('bcrypt');", "const User = require('./models/User');", 'const app = express();', 'app.use(express.json());', "app.post('/api/register', async (req, res) => {", '  const password = await bcrypt.hash(String(req.body.password), 12);', '  await User.create({ email: String(req.body.email), password });', '  res.status(201).end();', '});', "app.post('/api/login', async (req, res) => {", "  const user = await User.findOne({ email: String(req.body.email) }).select('+password');", '  if (!user || !(await bcrypt.compare(String(req.body.password), user.password))) return res.status(401).end();', '  res.json({ ok: true });', '});', 'app.listen(3000);'),
  ...extra,
});

cases([
  {
    rule: 'paid-from-browser', about: 'an order that is marked as paid without a payment', sure: true,
    fine: [
      checkout('order.status = Order.STATUS_PENDING'),
      checkout('intent = stripe.PaymentIntent.retrieve(request.POST["intent"])', 'if intent.status != "succeeded": return redirect("cart")', 'order.status = Order.STATUS_PAID'),
    ],
    flawed: [
      checkout('order.status = Order.STATUS_PAID'),
      checkout('order.status = Order.Status.PAID'),
    ],
  },
  {
    rule: 'data-lost-on-restart', about: 'a database file on a server that forgets its files', sure: true,
    fine: [
      flaskDb('"sqlite:///shop.db"'),
      flaskDb('os.environ["DATABASE_URL"]', render()),
      flaskDb('os.environ.get("DATABASE_URL", "sqlite:///shop.db")', render('    envVars:', '      - key: DATABASE_URL', '        fromDatabase:', '          name: shop-db', '          property: connectionString')),
      flaskDb('"sqlite:////var/data/shop.db"', render('    disk:', '      name: data', '      mountPath: /var/data', '      sizeGB: 1')),
      flaskDb('"sqlite:///:memory:"', { Procfile: 'web: gunicorn app:app\n' }),
    ],
    flawed: [
      flaskDb('"sqlite:///shop.db"', render()),
      flaskDb('"sqlite:///shop.db"', { Procfile: 'web: gunicorn app:app\n' }),
      { Procfile: 'web: gunicorn shop.wsgi\n', 'requirements.txt': 'django==5.2\n', 'manage.py': 'import os\n', 'shop/models.py': line('from django.db import models', 'class Item(models.Model):', '    name = models.CharField(max_length=80)'), 'shop/settings.py': line('from pathlib import Path', 'BASE_DIR = Path(__file__).resolve().parent.parent', "DATABASES = {", "    'default': {", "        'ENGINE': 'django.db.backends.sqlite3',", "        'NAME': BASE_DIR / 'db.sqlite3',", '    }', '}') },
      { 'vercel.json': '{"version":2,"builds":[{"src":"server.js","use":"@vercel/node"}],"routes":[{"src":"/(.*)","dest":"server.js"}]}', 'server.js': line("const express = require('express');", "const Database = require('better-sqlite3');", "const db = new Database('shop.db');", 'const app = express();', "app.post('/items', (req, res) => { db.prepare('INSERT INTO items (name) VALUES (?)').run(String(req.query.name)); res.end(); });", 'module.exports = app;') },
    ],
  },
  {
    rule: 'redirect-after-output', about: 'PHP that wants to move on after the page has started',
    fine: [
      php({ 'edit.php': line('<?php', "require 'db.php';", "if ($_POST) { header('Location: list.php'); exit; }", '?>', '<!doctype html><html lang="en"><head><title>Edit</title></head><body></body></html>') }),
      php({ 'edit.php': line('<?php', 'ob_start();', "include 'header.php';", "if ($_POST) { header('Location: list.php'); exit; }", '?>', '<p>Edit</p>'), 'header.php': '<!doctype html><html lang="en"><head><title>School</title></head><body>\n' }),
      php({ 'edit.php': line('<?php', "include 'auth.php';", "if ($_POST) { header('Location: list.php'); exit; }", "include 'header.php';", '?>', '<p>Edit</p>'), 'auth.php': line('<?php', 'session_start();', "if (empty($_SESSION['id'])) { header('Location: login.php'); exit; }"), 'header.php': '<!doctype html><html lang="en"><head><title>School</title></head><body>\n' }),
    ],
    flawed: [
      php({ 'edit.php': line('<?php', "include 'header.php';", "if ($_POST) {", "  $db->query('UPDATE students SET active = 1');", "  header('Location: list.php');", '  exit;', '}', '?>', '<p>Edit</p>'), 'header.php': '<!doctype html><html lang="en"><head><title>School</title></head><body>\n' }),
      php({ 'edit.php': line('<!doctype html>', '<html lang="en"><head><title>Edit</title></head><body>', '<?php', "if ($_POST) {", "  header('Location: list.php');", '  exit;', '}', '?>', '</body></html>') }),
      php({ 'edit.php': line('<?php', "require_once __DIR__ . '/parts/top.php';", "if ($_POST) { header('Location: list.php'); exit; }", '?>', '<p>Edit</p>'), 'parts/top.php': line('<?php', "session_start();", '?>', '<!doctype html><html lang="en"><head><title>School</title></head><body>') }),
    ],
  },
  {
    rule: 'chat-leftover', about: 'text from a chat that landed in the code',
    fine: [
      { 'README.md': '# Shop\n\n```bash\nnpm start\n```\n', 'docs/setup.md': '```php\n<?php\n```\n' },
      { 'src/help.js': "export const text = `\n\\`\\`\\`js\ncode\n\\`\\`\\`\n`;\n", 'src/list.js': '// The rest of the list is loaded later.\nexport const more = [];\n' },
    ],
    flawed: [
      { 'admin/students.php': '```php\n<?php\nsession_start();\n?>\n<p>Students</p>\n```\n' },
      { 'src/cart.js': '// ... existing code ...\n\nexport function total(items) {\n  return items.reduce((sum, i) => sum + i.price, 0);\n}\n\n// ... rest of your code remains the same\n' },
      { 'app.py': 'from flask import Flask\napp = Flask(__name__)\n\n# ... (keep your other routes here) ...\n' },
      { 'index.html': '<!doctype html><html lang="en"><head><title>Shop</title></head><body><!-- rest of the page stays the same --></body></html>' },
    ],
  },
  {
    rule: 'weak-login-cookie', about: 'the login cookie of a PHP app', sure: true,
    fine: [
      php({ 'login.php': phpLogin("session_set_cookie_params(['httponly' => true, 'secure' => true, 'samesite' => 'Lax']);", 'session_start();') }),
      php({ 'login.php': phpLogin('session_start();'), '.user.ini': 'session.cookie_httponly = 1\nsession.cookie_secure = 1\n' }),
      php({ 'cart.php': line('<?php', 'session_start();', "$_SESSION['cart'][] = (int) $_POST['id'];") }),
    ],
    flawed: php({ 'login.php': phpLogin('session_start();') }),
  },
  {
    rule: 'no-password-reset', about: 'people who forget their password', pkg: node,
    fine: [
      nodeApp({ 'reset.js': line("const router = require('express').Router();", "router.post('/api/forgot-password', (req, res) => res.end());", 'module.exports = router;') }),
      nodeApp({ 'client/Login.jsx': 'export const Login = () => <a href="/reset">Forgot your password?</a>;\n' }),
      { 'server.js': line("const express = require('express');", 'const app = express();', "app.get('/', (req, res) => res.send('ok'));", 'app.listen(3000);') },
      { 'src/login.js': line("import { createUserWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';", 'export const join = (auth, email, password) => createUserWithEmailAndPassword(auth, email, password);', 'export const help = (auth, email) => sendPasswordResetEmail(auth, email);') },
    ],
    flawed: [nodeApp(), php({ 'login.php': phpLogin('session_start();'), 'register.php': line('<?php', "require 'db.php';", "$q = $db->prepare('INSERT INTO users (email, password) VALUES (?, ?)');", "$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);", "$q->bind_param('ss', $_POST['email'], $hash);", '$q->execute();') })],
  },
]);
