// Flaws that small apps by students really had, and that SENTINEL missed at first: who becomes an administrator, and how people log in.
import { cases, line } from './pairs.js';

const express = { express: '5.0.0', mongoose: '8.0.0', bcryptjs: '2.4.3', jsonwebtoken: '9.0.0' };
const server = (...rows) => line("const express = require('express');", "const bcrypt = require('bcryptjs');", "const jwt = require('jsonwebtoken');", "const User = require('./user');", 'const app = express();', 'app.use(express.json());', ...rows, 'app.listen(3000);');
const user = line("const mongoose = require('mongoose');", 'module.exports = mongoose.model("User", new mongoose.Schema({ name: String, email: String, password: String, role: { type: String, enum: ["student", "admin"], default: "student" } }));');
const signUp = (...rows) => ({ 'user.js': user, 'server.js': server("app.post('/api/auth/register', async (req, res) => {", '  const { name, email, password, role } = req.body;', '  const hash = await bcrypt.hash(password, 10);', ...rows, '  res.status(201).json({ id: user._id });', '});') });

const flask = (...rows) => line('from flask import Flask, request, redirect, url_for, session, render_template, flash', 'from urllib.parse import urlparse', 'app = Flask(__name__)', ...rows);
const flaskLogin = (...rows) => ({
  'requirements.txt': 'flask==3.1.0\n',
  'app.py': flask('@app.route("/login", methods=["GET", "POST"])', 'def login():', '    if request.method == "POST":', '        user = find(request.form.get("email"), request.form.get("password"))', '        if user:', '            session["user"] = user["id"]', ...rows.map((r) => `            ${r}`), '    return render_template("login.html")'),
});

const php = (...rows) => line('<?php', 'session_start();', "require 'db.php';", ...rows);

// A well-made app: each of these was reported once, and is fine.
const follow = (who) => ({
  'auth.js': line("import jwt from 'jsonwebtoken';", 'export const requireAuth = (req, res, next) => {', '  let payload;', "  try { payload = jwt.verify(req.headers.accesstoken, process.env.JWT_SECRET); } catch (err) { return res.status(401).json(err instanceof jwt.TokenExpiredError ? 'Please log in again.' : 'You are not logged in.'); }", '  req.userId = payload.id;', '  next();', '};'),
  'server.js': line("import express from 'express';", "import { requireAuth } from './auth.js';", "import { db } from './db.js';", 'const app = express();', 'app.use(express.json());', "app.post('/relationships', requireAuth, async (req, res) => {", `  await db.query('INSERT INTO relationships (follower, followed) VALUES (?, ?)', [${who}, req.body.userId]);`, "  res.status(201).json('Following');", '});', 'app.listen(process.env.PORT);'),
  'db.js': "import mysql from 'mysql2/promise';\nexport const db = mysql.createPool(process.env.DATABASE_URL);\n",
});
cases([
  { rule: 'identity-from-browser', about: 'the person to follow, next to the one who is logged in', fine: follow('req.userId'), flawed: follow('req.body.followerId') },
  { rule: 'error-details-leak', about: 'an answer that only depends on the kind of error', fine: follow('req.userId'), flawed: { 'server.js': "import express from 'express';\nconst app = express();\napp.use((err, req, res, next) => res.status(500).json(err instanceof TypeError ? 'Something went wrong' : err));\napp.listen(process.env.PORT);\n" } },
  {
    rule: 'hardcoded-secret', about: 'the settings of Firebase for web pages are public',
    fine: { 'src/firebaseConfig.json': JSON.stringify({ apiKey: 'AIzaSyD4hunting4treesInTheWood7Qx2Lm9', authDomain: 'chat.firebaseapp.com', projectId: 'chat', messagingSenderId: '318981463849', appId: '1:318981463849:web:f922de99e51d' }, null, 2) },
    flawed: { 'src/mail.json': JSON.stringify({ host: 'mail.example.org', apiKey: 'xK9hunting4trees7Qx2Lm9Rw3' }, null, 2) },
  },
  {
    rule: 'broken-logic', about: 'values that the build fills in, and asking for a size to make the browser draw', sure: true,
    fine: [
      { 'src/tracker.js': line("const host = document.currentScript?.dataset.host || '__API_HOST__' || location.origin;", "const name = '__API_NAME__' || 'shop';", "fetch(`${host}/visits?name=${name}`, { method: 'POST' }).catch(console.error);") },
      { 'src/note.js': line("export function flash(element) {", "  element.classList.remove('shown');", '  element.offsetWidth;', "  element.classList.add('shown');", '}') },
      { 'src/banner.js': line('export const isShown = (state) => false || state.isOpen;', 'export const banner = (state) => (false && state.isOpen ? 1 : 2);') },
    ],
    flawed: [
      { 'src/copy.js': line('export function canCopy() {', '  return Boolean(typeof ClipboardItem && navigator.clipboard.write);', '}') },
      { 'src/note.js': line('export function flash(element) {', '  element.isShown;', "  element.classList.add('shown');", '}') },
    ],
  },
  {
    rule: 'broken-logic', about: 'several values that are set with commas between them',
    fine: { 'ticket.js': line('export function fill(ticket, body, team) {', '  ticket.title = body.title,', '  ticket.launch = body.launch,', '  ticket.team = team.name;', '  return ticket;', '}') },
    flawed: { 'ticket.js': line('export function fill(ticket, body) {', '  ticket.title,', '  body.title;', '  return ticket;', '}') },
  },
]);

cases([
  {
    rule: 'role-from-browser', about: 'the wanted role goes through a variable first', pkg: express, sure: true,
    fine: [
      signUp("  const wanted = role === 'teacher' ? 'teacher' : 'student';", '  const user = await User.create({ name, email, password: hash, role: wanted });'),
      signUp("  const assignedRole = 'student';", '  const user = await User.create({ name, email, password: hash, role: assignedRole });'),
      signUp("  const wanted = role === 'admin' && email === process.env.OWNER_EMAIL ? 'admin' : 'student';", '  const user = await User.create({ name, email, password: hash, role: wanted });'),
      signUp("  const wanted = role === 'admin' && req.body.adminCode === process.env.ADMIN_CODE ? 'admin' : 'student';", '  const user = await User.create({ name, email, password: hash, role: wanted });'),
      signUp("  if (role === 'admin' && req.body.secret !== process.env.ADMIN_SECRET) return res.status(403).end();", "  const wanted = role === 'admin' ? 'admin' : 'student';", '  const user = await User.create({ name, email, password: hash, role: wanted });'),
      signUp("  if (role === 'admin') return res.status(403).end();", '  const wanted = role || "student";', '  const user = await User.create({ name, email, password: hash, role: wanted });'),
    ],
    flawed: [
      signUp("  const assignedRole = role === 'admin' ? 'admin' : 'student';", '  const user = await User.create({ name, email, password: hash, role: assignedRole });'),
      signUp("  const user = await User.create({ name, email, password: hash, role: role === 'admin' ? 'admin' : 'student' });"),
      signUp("  const user = new User({ name, email, password: hash, role: ['student', 'admin'].includes(role) ? role : 'student' });", '  await user.save();'),
      signUp("  const wanted = ['student', 'admin'].includes(role) ? role : 'student';", '  const user = new User({ name, email, password: hash, role: wanted });', '  await user.save();'),
      signUp("  let wanted = 'student';", "  if (role === 'admin') wanted = 'admin';", '  const user = await User.create({ name, email, password: hash, role: wanted });'),
      signUp('  const isAdmin = req.body.isAdmin === true;', "  const user = await User.create({ name, email, password: hash, role: isAdmin ? 'admin' : 'student' });"),
    ],
  },
  {
    rule: 'role-from-browser', about: 'the wanted role goes through a variable first, in Flask and PHP', sure: true,
    fine: [
      { 'requirements.txt': 'flask==3.1.0\n', 'app.py': flask('@app.route("/register", methods=["POST"])', 'def register():', '    role = "student"', '    if request.form.get("code") == app.config["ADMIN_CODE"]:', '        role = "admin"', '    db.execute("INSERT INTO users (email, password, role) VALUES (?, ?, ?)", (request.form["email"], hash(request.form["password"]), role))', '    return redirect(url_for("login"))') },
      { 'register.php': php("$role = $_POST['role'] === 'teacher' ? 'teacher' : 'student';", "$stmt = $pdo->prepare('INSERT INTO users (email, password, role) VALUES (?, ?, ?)');", "$stmt->execute([$_POST['email'], password_hash($_POST['password'], PASSWORD_DEFAULT), $role]);"), 'admin.php': php("if ($_SESSION['role'] !== 'admin') { exit; }", "echo 'Hello';") },
    ],
    flawed: [
      { 'requirements.txt': 'flask==3.1.0\n', 'app.py': flask('@app.route("/register", methods=["POST"])', 'def register():', '    role = "admin" if request.form.get("role") == "admin" else "student"', '    db.execute("INSERT INTO users (email, password, role) VALUES (?, ?, ?)", (request.form["email"], hash(request.form["password"]), role))', '    return redirect(url_for("login"))') },
      { 'register.php': php("$role = $_POST['role'] === 'admin' ? 'admin' : 'student';", "$stmt = $pdo->prepare('INSERT INTO users (email, password, role) VALUES (?, ?, ?)');", "$stmt->execute([$_POST['email'], password_hash($_POST['password'], PASSWORD_DEFAULT), $role]);"), 'admin.php': php("if ($_SESSION['role'] !== 'admin') { exit; }", "echo 'Hello';") },
      { 'register.php': php("$role = in_array($_POST['role'], ['student', 'admin']) ? $_POST['role'] : 'student';", "$stmt = $pdo->prepare('INSERT INTO users (email, password, role) VALUES (?, ?, ?)');", "$stmt->execute([$_POST['email'], password_hash($_POST['password'], PASSWORD_DEFAULT), $role]);"), 'admin.php': php("if ($_SESSION['role'] !== 'admin') { exit; }", "echo 'Hello';") },
    ],
  },
  {
    rule: 'code-in-answer', about: 'a PHP page shows the code or the link for a new password', sure: true,
    fine: [
      { 'forgot-password.php': php("$token = bin2hex(random_bytes(32));", "$link = 'https://example.com/reset-password.php?token=' . $token;", "mail($_POST['email'], 'New password', 'Open ' . $link);", "echo '<p>Look into your mail.</p>';") },
      { 'reset-password.php': php("$token = $_GET['token'];", "echo '<input type=\"hidden\" name=\"token\" value=\"' . htmlspecialchars($token) . '\">';") },
      { 'forgot-password.php': php("$token = bin2hex(random_bytes(32));", "$_SESSION['csrf_token'] = $token;", "echo '<input type=\"hidden\" name=\"csrf\" value=\"' . $token . '\">';") },
    ],
    flawed: [
      { 'forgot-password.php': php("$token = bin2hex(random_bytes(32));", "$stmt = $pdo->prepare('UPDATE users SET reset_token = ? WHERE email = ?');", "$stmt->execute([$token, $_POST['email']]);", 'echo "<p>DEBUG TOKEN: " . htmlspecialchars($token) . "</p>";') },
      { 'forgot-password.php': php("$token = bin2hex(random_bytes(32));", "$stmt = $pdo->prepare('UPDATE users SET reset_token = ? WHERE email = ?');", "$stmt->execute([$token, $_POST['email']]);", '$reset_link = "reset-password.php?token=" . urlencode($token);', "$success = 'Open this link: <a href=\"' . $reset_link . '\">New password</a>';", '?>', '<p><?php echo $success; ?></p>') },
      { 'forgot-password.php': php("$token = bin2hex(random_bytes(32));", "$stmt = $pdo->prepare('UPDATE users SET reset_token = ? WHERE email = ?');", "$stmt->execute([$token, $_POST['email']]);", '$reset_link = "reset-password.php?token=" . urlencode($token);', '?>', '<a href="<?= htmlspecialchars($reset_link) ?>">New password</a>') },
      { 'forgot.php': php("$otp = rand(100000, 999999);", "$_SESSION['otp'] = $otp;", 'echo "<script>alert(\'Your code is $otp\');</script>";') },
    ],
  },
  {
    rule: 'open-redirect', about: 'the address after a login comes from the link', sure: true,
    fine: [
      flaskLogin('return redirect(url_for("home"))'),
      flaskLogin('target = request.args.get("next") or url_for("home")', 'if urlparse(target).netloc:', '    target = url_for("home")', 'return redirect(target)'),
      flaskLogin('target = request.args.get("next", "")', 'if not target.startswith("/") or target.startswith("//"):', '    target = url_for("home")', 'return redirect(target)'),
    ],
    flawed: [
      flaskLogin('destination = request.args.get("next") or (url_for("admin") if user["role"] == "admin" else url_for("home"))', 'return redirect(destination)'),
      flaskLogin('return redirect(request.args.get("next") or url_for("home"))'),
      flaskLogin('destination = request.args.get("next") if request.args.get("next") else url_for("home")', 'return redirect(destination)'),
      flaskLogin('next_page = request.args.get("next")', 'return redirect(next_page) if next_page else redirect(url_for("home"))'),
      flaskLogin('next_page = request.args.get("next")', 'if not next_page:', '    next_page = url_for("home")', 'return redirect(next_page)'),
    ],
  },
]);
