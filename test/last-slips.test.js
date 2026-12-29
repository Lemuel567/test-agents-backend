// Answers compared with a text, PHP files that are not there, roles that nobody asks for, and carts that get lost at login.
import { cases, line } from './pairs.js';

const flask = (...rows) => ({ 'requirements.txt': 'flask==3.1.0\n', 'app.py': line('from flask import Flask, request, jsonify', 'app = Flask(__name__)', '@app.post("/questions")', 'def add_question():', ...rows.map((r) => `    ${r}`), '    return jsonify(ok=True)') });
const node = (...rows) => ({ 'server.js': line("import express from 'express';", 'const app = express();', 'app.use(express.json());', "app.post('/questions', async (req, res) => {", ...rows.map((r) => `  ${r}`), '  res.json({ ok: true });', '});', 'app.listen(process.env.PORT);') });
const php = (...rows) => ({ 'question.php': line('<?php', ...rows, "echo 'Saved';") });

cases([
  {
    rule: 'broken-logic', about: 'an answer that is compared with a text instead of a list (Python)',
    fine: [
      flask('answer = request.form["answer"]', 'if answer not in ("A", "B", "C", "D"):', '    return jsonify(error="Choose A, B, C or D"), 400'),
      flask('answer = request.form["answer"]', 'if len(answer) != 1 or answer not in "ABCD":', '    return jsonify(error="Choose A, B, C or D"), 400'),
      flask('name = request.form["name"]', 'vowels = 0', 'for letter in name:', '    if letter in "aeiou":', '        vowels += 1'),
      flask('name = request.form["name"]', 'if name[0] in "0123456789":', '    return jsonify(error="A name starts with a letter"), 400'),
      flask('answer = request.form["answer"][:1]', 'if not answer or answer not in "ABCD":', '    return jsonify(error="Choose A, B, C or D"), 400'),
    ],
    flawed: [
      flask('answer = request.form["answer"]', 'if answer not in "ABCD":', '    return jsonify(error="Choose A, B, C or D"), 400'),
      flask('if request.json.get("answer", "") not in "ABCD":', '    return jsonify(error="Choose A, B, C or D"), 400'),
      flask('fields = [request.form.get(key, "").strip() for key in ["question", "answer"]]', 'if not all(fields) or fields[1] not in "ABCD":', '    return jsonify(error="Choose A, B, C or D"), 400'),
    ],
  },
  {
    rule: 'broken-logic', about: 'an answer that is compared with a text instead of a list (JavaScript)',
    fine: [
      node("if (!['A', 'B', 'C', 'D'].includes(req.body.answer)) return res.status(400).json({ message: 'Choose A, B, C or D' });"),
      node('const { answer } = req.body;', "if (typeof answer !== 'string' || answer.length !== 1 || !'ABCD'.includes(answer)) return res.status(400).json({ message: 'Choose A, B, C or D' });"),
      node('const name = String(req.body.name);', "const vowels = [...name].filter((letter) => 'aeiou'.includes(letter)).length;", "if (!vowels) return res.status(400).json({ message: 'That is not a name' });"),
    ],
    flawed: [
      node("if (!'ABCD'.includes(req.body.answer)) return res.status(400).json({ message: 'Choose A, B, C or D' });"),
      node('const { answer } = req.body;', "if ('ABCD'.indexOf(answer) === -1) return res.status(400).json({ message: 'Choose A, B, C or D' });"),
    ],
  },
  {
    rule: 'broken-logic', about: 'an answer that is compared with a text instead of a list (PHP)',
    fine: [
      php("$answer = $_POST['answer'];", "if (!in_array($answer, ['A', 'B', 'C', 'D'], true)) die('Choose A, B, C or D');"),
      php("$answer = $_POST['answer'];", "if (strlen($answer) !== 1 || strpos('ABCD', $answer) === false) die('Choose A, B, C or D');"),
    ],
    flawed: [
      php("$answer = $_POST['answer'];", "if (strpos('ABCD', $answer) === false) die('Choose A, B, C or D');"),
      php("if (!str_contains('ABCD', $_POST['answer'])) die('Choose A, B, C or D');"),
    ],
  },
]);

const page = (...rows) => line('<?php', ...rows, '?>', '<h1>Courses</h1>');
const other = { 'index.php': page("require 'includes/top.php';"), 'includes/top.php': '<?php\nsession_start();\n' };
cases([
  {
    rule: 'broken-import', about: 'a PHP page that loads a file that is not there',
    fine: [
      { ...other, 'courses.php': page("require_once 'includes/top.php';", "require __DIR__ . '/vendor/autoload.php';") },
      { ...other, 'courses.php': page("if (file_exists('config.local.php')) include 'config.local.php';") },
      { ...other, 'courses.php': page("include 'config.php';"), 'config.example.php': "<?php\n$db = 'name of your database';\n" }, // People copy it.
      { ...other, 'courses.php': page("include 'config.php';"), 'README.md': '# Courses\n\nMake a file `config.php` with the name and the password of your database.\n' },
      { ...other, 'courses.php': page('$page = $_GET["page"] === "b" ? "b" : "a";', 'include "pages/$page.php";') },
      { ...other, 'admin/courses.php': page("include '../includes/top.php';") },
      { ...other, 'admin/courses.php': page("include 'includes/top.php';") }, // Found from the folder where the server starts.
      { ...other, 'courses.php': page("@include 'extra/banner.php';") },
    ],
    flawed: [
      { ...other, 'courses.php': page("include 'includes/header.php';") },
      { ...other, 'admin/courses.php': page("require_once __DIR__ . '/../config/database.php';") },
      { ...other, 'admin/courses.php': page("include '../config/database.php';"), '.gitignore': 'config/database.php\n' },
      { ...other, 'admin/courses.php': page("include '../config/database.php';"), '.gitignore': 'config/database.php\n', 'README.md': '# Courses\n\n1. Import the database.\n2. Configure the connection in `config/database.php`.\n' }, // There is nothing to configure.
    ],
  },
]);

const user = (extra = '') => line("import mongoose from 'mongoose';", 'const schema = new mongoose.Schema({', '  email: { type: String, unique: true, required: true },', '  password: { type: String, select: false },', extra, '});', "export default mongoose.model('User', schema);");
const role = "  role: { type: String, enum: ['student', 'teacher', 'admin'], default: 'student' },";
const protect = (extra = '') => line("import jwt from 'jsonwebtoken';", "import User from './User.js';", 'export async function protect(req, res, next) {', "  try { req.user = await User.findById(jwt.verify(req.headers.authorization?.split(' ')[1], process.env.JWT_SECRET).id); } catch { return res.sendStatus(401); }", '  next();', '}', extra);
const quizApp = ({ model = user(role), guard = protect(), route = "app.post('/api/addquiz', protect, async (req, res) => {", more = {} } = {}) => ({
  'User.js': model, 'auth.js': guard,
  'Quiz.js': line("import mongoose from 'mongoose';", "export default mongoose.model('Quiz', new mongoose.Schema({ title: String, topic: String }));"),
  'server.js': line("import express from 'express';", "import { protect, onlyTeachers } from './auth.js';", "import Quiz from './Quiz.js';", 'const app = express();', 'app.use(express.json());', route, '  const quiz = await Quiz.create({ title: req.body.title, topic: req.body.topic });', '  res.status(201).json(quiz);', '});', 'app.listen(process.env.PORT);'),
  ...more,
});
const flaskRoles = (guard, check = []) => ({
  'requirements.txt': 'flask==3.1.0\nflask-login==0.6.3\nflask-sqlalchemy==3.1.1\n',
  'app.py': line('import os', 'from functools import wraps', 'from flask import Flask, abort, redirect, request', 'from flask_login import LoginManager, UserMixin, current_user, login_required', 'from flask_sqlalchemy import SQLAlchemy', 'app = Flask(__name__)', 'app.config["SQLALCHEMY_DATABASE_URI"] = os.environ["DATABASE_URL"]', 'db = SQLAlchemy(app)',
    'class User(UserMixin, db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    email = db.Column(db.String(120), unique=True)', '    password = db.Column(db.String(255))', '    role = db.Column(db.String(20), default="student")',
    'class Exam(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    title = db.Column(db.String(120))', ...check,
    '@app.post("/exams/add")', guard, 'def add_exam():', '    db.session.add(Exam(title=request.form["title"]))', '    db.session.commit()', '    return redirect("/exams")'),
});

cases([
  {
    rule: 'role-never-asked', about: 'people have roles, but the server never asks for them', pkg: { express: '^5.2.1', mongoose: '^9.0.0', jsonwebtoken: '^9.0.2' },
    fine: [
      quizApp({ guard: protect("export const onlyTeachers = (req, res, next) => (req.user.role === 'teacher' ? next() : res.sendStatus(403));"), route: "app.post('/api/addquiz', protect, onlyTeachers, async (req, res) => {" }),
      quizApp({ model: user() }),
      quizApp({ route: "app.post('/api/profile', protect, async (req, res) => {" }),
      quizApp({ guard: protect("export const allow = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : res.sendStatus(403));") }), // It is there and may be used elsewhere.
    ],
    flawed: [
      quizApp(),
      quizApp({ more: { 'client/Dashboard.jsx': line('export default function Dashboard({ user }) {', "  return user.role === 'admin' ? <a href=\"/add\">Add a quiz</a> : <p>Welcome</p>;", '}') } }),
    ],
  },
  {
    rule: 'role-never-asked', about: 'people have roles, but the server never asks for them (Flask)', pkg: null,
    fine: flaskRoles('@teachers_only', ['def teachers_only(view):', '    @wraps(view)', '    @login_required', '    def inner(*args, **kwargs):', '        if current_user.role != "teacher":', '            abort(403)', '        return view(*args, **kwargs)', '    return inner']),
    flawed: flaskRoles('@login_required'),
  },
]);

const shop = (views, more = {}) => ({
  'requirements.txt': 'Django==5.2\n', 'manage.py': 'import django\n',
  'shop/models.py': line('from django.conf import settings', 'from django.db import models', 'class Cart(models.Model):', '    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE)', '    session_key = models.CharField(max_length=40, null=True)'),
  'shop/urls.py': line('from django.urls import path', 'from django.contrib.auth import views as auth_views', 'from . import views', 'urlpatterns = [path("cart/", views.cart), path("login/", auth_views.LoginView.as_view()), path("sign-up/", views.sign_up)]'),
  'shop/views.py': line('from django.contrib.auth import login', 'from django.shortcuts import redirect, render', 'from .forms import SignUpForm', 'from .models import Cart', ...views),
  'shop/forms.py': line('from django.contrib.auth.forms import UserCreationForm', 'class SignUpForm(UserCreationForm):', '    pass'),
  ...more,
});
const cart = ['def get_cart(request):', '    if request.user.is_authenticated:', '        return Cart.objects.get_or_create(user=request.user)[0]', '    if not request.session.session_key:', '        request.session.create()', '    return Cart.objects.get_or_create(session_key=request.session.session_key, user=None)[0]', 'def cart(request):', '    return render(request, "cart.html", {"cart": get_cart(request)})'];
const signUp = (...rows) => ['def sign_up(request):', '    form = SignUpForm(request.POST or None)', '    if form.is_valid():', '        user = form.save()', ...rows.map((r) => `        ${r}`), '        return redirect("/")', '    return render(request, "sign-up.html", {"form": form})'];
cases([
  {
    rule: 'cart-lost-at-login', about: 'a cart that is gone after logging in (Django)', pkg: null,
    fine: [
      shop([...cart, ...signUp('before = request.session.session_key', 'login(request, user)', 'Cart.objects.filter(session_key=before).update(user=user, session_key=None)')]),
      shop([...cart, ...signUp('login(request, user)')], { 'shop/signals.py': line('from django.contrib.auth.signals import user_logged_in', 'from .models import Cart', 'def keep_cart(sender, request, user, **kwargs):', '    Cart.objects.filter(session_key=request.COOKIES.get("old_key")).update(user=user)', 'user_logged_in.connect(keep_cart)') }),
      shop(['def cart(request):', '    return render(request, "cart.html", {"cart": request.session.get("cart", {})})', ...signUp('login(request, user)')]), // What stands in the session itself stays.
    ],
    flawed: shop([...cart, ...signUp('login(request, user)')]),
  },
  {
    rule: 'broken-logic', about: 'the new session is taken from a call that gives nothing back (Django)', pkg: null,
    fine: shop(cart),
    flawed: shop(['def _cart_id(request):', '    cart = request.session.session_key', '    if not cart:', '        cart = request.session.create()', '    return cart', 'def cart(request):', '    return render(request, "cart.html", {"cart": Cart.objects.filter(session_key=_cart_id(request)).first()})']),
  },
]);
