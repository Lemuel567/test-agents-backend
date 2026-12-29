// Anyone can make an account, and then sees the phone numbers and addresses of everybody in the app.
import { cases, line } from './pairs.js';

const SQL = line('CREATE TABLE users (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100), email VARCHAR(120) UNIQUE, password VARCHAR(255), role VARCHAR(10));', 'CREATE TABLE students (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100), email VARCHAR(120), phone VARCHAR(20), address VARCHAR(255), course VARCHAR(80));');
const OWNED = line('CREATE TABLE users (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100), email VARCHAR(120) UNIQUE, password VARCHAR(255));', 'CREATE TABLE customers (id INT AUTO_INCREMENT PRIMARY KEY, user_id INT, name VARCHAR(100), phone VARCHAR(20), address VARCHAR(255));');
const top = line('<?php', 'session_set_cookie_params([\'httponly\' => true, \'secure\' => true]);', 'session_start();', "$db = new mysqli('localhost', getenv('DB_USER'), getenv('DB_PASS'), 'school');");
const guard = (extra = '') => line('<?php', "require_once 'config.php';", "if (empty($_SESSION['user_id'])) { header('Location: login.php'); exit; }", extra);
const register = (...rows) => line('<?php', "require_once 'config.php';", "if ($_SERVER['REQUEST_METHOD'] === 'POST') {", ...rows, "  $hash = password_hash($_POST['password'], PASSWORD_DEFAULT);", "  $q = $db->prepare('INSERT INTO users (name, email, password) VALUES (?, ?, ?)');", "  $q->bind_param('sss', $_POST['name'], $_POST['email'], $hash);", '  $q->execute();', "  header('Location: login.php');", '  exit;', '}', '?>', '<form method="post"><input name="email" aria-label="Email"><input name="password" type="password" aria-label="Password"><button>Sign up</button></form>');
const list = (table = 'students') => line('<?php', "require 'guard.php';", `$rows = $db->query('SELECT * FROM ${table} ORDER BY name');`, '?>', '<table>', '<?php while ($r = $rows->fetch_assoc()): ?>', "  <tr><td><?= htmlspecialchars($r['name']) ?></td><td><?= htmlspecialchars($r['phone']) ?></td><td><?= htmlspecialchars($r['address']) ?></td></tr>", '<?php endwhile; ?>', '</table>');
const login = line('<?php', "require_once 'config.php';", "$q = $db->prepare('SELECT id, password FROM users WHERE email = ?');", "$q->bind_param('s', $_POST['email']);", '$q->execute();', '$user = $q->get_result()->fetch_assoc();', "if ($user && password_verify($_POST['password'], $user['password'])) { session_regenerate_id(true); $_SESSION['user_id'] = $user['id']; header('Location: students.php'); exit; }", '?>', '<form method="post"><input name="email" aria-label="Email"><input name="password" type="password" aria-label="Password"><button>Log in</button></form>');
const php = (more) => ({ 'config.php': top, 'guard.php': guard(), 'login.php': login, 'database.sql': SQL, 'register.php': register(), 'students.php': list(), ...more });

const flask = ({ signUp = '@app.post("/register")', listGuard = '@login_required', query = 'Patient.query.all()', owner = '' }) => ({
  'requirements.txt': 'flask==3.1.0\nflask-login==0.6.3\nflask-sqlalchemy==3.1.1\n',
  'app.py': line('import os', 'from flask import Flask, render_template, redirect, request', 'from flask_login import LoginManager, UserMixin, current_user, login_required, login_user', 'from flask_sqlalchemy import SQLAlchemy', 'from werkzeug.security import check_password_hash, generate_password_hash', 'app = Flask(__name__)', 'app.config["SQLALCHEMY_DATABASE_URI"] = os.environ["DATABASE_URL"]', 'db = SQLAlchemy(app)',
    'class User(UserMixin, db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    email = db.Column(db.String(120), unique=True)', '    password = db.Column(db.String(255))',
    'class Patient(db.Model):', '    id = db.Column(db.Integer, primary_key=True)', '    name = db.Column(db.String(120))', '    phone = db.Column(db.String(20))', '    birth_date = db.Column(db.Date)', ...(owner ? [`    ${owner} = db.Column(db.Integer, db.ForeignKey("user.id"))`] : []),
    signUp, 'def register():', '    db.session.add(User(email=request.form["email"], password=generate_password_hash(request.form["password"])))', '    db.session.commit()', '    return redirect("/login")',
    '@app.route("/patients")', listGuard, 'def patients():', `    return render_template("patients.html", patients=${query})`),
});

cases([
  {
    rule: 'open-sign-up-sees-all', about: 'everyone who signs up sees the data of all people (PHP)',
    fine: [
      php({ 'register.php': line('<?php', "require 'guard.php';", "if (($_SESSION['role'] ?? '') !== 'admin') { http_response_code(403); exit; }", ...register().split('\n').slice(2)) }), // Only an administrator makes accounts.
      php({ 'students.php': list().replace("require 'guard.php';", "require 'guard.php';\nif (($_SESSION['role'] ?? '') !== 'admin') { http_response_code(403); exit; }") }),
      php({ 'database.sql': OWNED, 'students.php': list('customers').replace("$db->query('SELECT * FROM customers ORDER BY name')", "$db->query('SELECT * FROM customers WHERE user_id = ' . (int) $_SESSION['user_id'])") }),
      php({ 'students.php': list().replace("  <tr><td><?= htmlspecialchars($r['name']) ?></td><td><?= htmlspecialchars($r['phone']) ?></td><td><?= htmlspecialchars($r['address']) ?></td></tr>", "  <tr><td><?= htmlspecialchars($r['name']) ?></td></tr>").replace('SELECT *', 'SELECT id, name') }),
    ],
    flawed: [
      php(),
      php({ 'students.php': '<?php require "guard.php"; ?><p>Welcome</p>', 'view.php': line('<?php', "require 'guard.php';", "$q = $db->prepare('SELECT * FROM students WHERE id = ?');", "$q->bind_param('i', $_GET['id']);", '$q->execute();', '$r = $q->get_result()->fetch_assoc();', '?>', "<p><?= htmlspecialchars($r['phone']) ?> <?= htmlspecialchars($r['address']) ?></p>") }),
    ],
  },
  {
    rule: 'open-sign-up-sees-all', about: 'everyone who signs up sees the data of all people (Flask)',
    fine: [
      flask({ owner: 'user_id', query: 'Patient.query.filter_by(user_id=current_user.id).all()' }),
      flask({ signUp: '@app.post("/users/new")\n@login_required\n@admin_required' }),
      flask({ listGuard: '@login_required\n@admin_required' }),
    ],
    flawed: flask({}),
  },
]);
