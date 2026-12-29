// More flaws around accounts that small apps by students really had: easy passwords, passwords on a page, and new passwords for anybody.
import { cases, line } from './pairs.js';

const express = { express: '5.0.0', mongoose: '8.0.0', bcryptjs: '2.4.3', jsonwebtoken: '9.0.0' };
const web = { react: '19.0.0', 'react-dom': '19.0.0', express: '5.0.0' };
const server = (...rows) => line("const express = require('express');", "const bcrypt = require('bcryptjs');", "const jwt = require('jsonwebtoken');", "const User = require('./user');", 'const app = express();', 'app.use(express.json());', ...rows, 'app.listen(3000);');
const user = line("const mongoose = require('mongoose');", 'module.exports = mongoose.model("User", new mongoose.Schema({ name: String, email: { type: String, unique: true }, password: String, role: String }));');
const php = (...rows) => line('<?php', "require 'db.php';", ...rows);
const flask = (...rows) => line('from flask import Flask, request, redirect, url_for, session, render_template, flash', 'app = Flask(__name__)', ...rows);
const flaskShop = (...more) => ({
  'requirements.txt': 'flask==3.1.0\n',
  'app.py': flask(...more, '@app.route("/login", methods=["GET", "POST"])', 'def login():', '    user = find(request.form["email"], request.form["password"])', '    session["user"] = user["id"]', '    return redirect(url_for("home"))', '@app.route("/profile", methods=["POST"])', 'def profile():', '    save(session["user"], request.form["name"])', '    return redirect(url_for("home"))'),
  'templates/profile.html': '<form method="post"><label>Name <input name="name"></label><button>Save</button></form>',
});
const page = (...rows) => line("import { useState } from 'react';", 'export default function Login() {', "  const [email, setEmail] = useState('');", "  const [password, setPassword] = useState('');", ...rows, '}');
const form = '<form onSubmit={send}><input value={email} onChange={(e) => setEmail(e.target.value)} /><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /><button>Log in</button></form>';

cases([
  {
    rule: 'csrf-off', about: 'forms of a Flask app', sure: true,
    fine: [
      flaskShop('from flask_wtf.csrf import CSRFProtect', 'CSRFProtect(app)'),
      flaskShop('app.config["SESSION_COOKIE_SAMESITE"] = "Lax"'),
      { 'requirements.txt': 'fastapi==0.115.0\n', 'main.py': line('from fastapi import FastAPI, Request', 'app = FastAPI()', '@app.post("/login")', 'async def login(request: Request):', '    form = await request.form()', '    request.session["user"] = find(form["email"])', '    return {"ok": True}'), 'templates/login.html': '<form method="post"><input name="email"></form>' },
    ],
    flawed: [flaskShop()],
  },
  {
    rule: 'easy-first-account', about: 'two easy words in one password', pkg: express, sure: true,
    fine: [
      { 'user.js': user, 'seed.js': line("const User = require('./user');", 'async function seed() {', "  await User.create({ name: 'Admin', email: 'admin@quiz.com', password: process.env.ADMIN_PASSWORD, role: 'admin' });", '}', 'seed();') },
      { 'user.js': user, 'seed.js': line("const User = require('./user');", "const { randomBytes } = require('node:crypto');", 'async function seed() {', "  const password = randomBytes(12).toString('hex');", "  await User.create({ name: 'Admin', email: 'admin@quiz.com', password, role: 'admin' });", '}', 'seed();') },
    ],
    flawed: [
      { 'user.js': user, 'seed.js': line("const User = require('./user');", 'async function seed() {', "  await User.create({ name: 'System Admin', email: 'admin@quiz.com', password: 'adminpassword123', role: 'admin' });", '}', 'seed();') },
      { 'user.js': user, 'seed.js': line("const User = require('./user');", 'async function seed() {', "  await User.create({ name: 'Boss', email: 'admin@quiz.com', password: 'quizadmin1', role: 'admin' });", '}', 'seed();') },
    ],
  },
  {
    rule: 'password-on-page', about: 'the login page helps with a password', pkg: web, sure: true,
    fine: [
      { 'src/Login.jsx': page("  const send = (e) => { e.preventDefault(); if (!password) setError('Password is required'); };", `  return ${form};`) },
      { 'src/Login.jsx': page("  const reset = () => { setEmail(''); setPassword(''); };", `  return <div>${form}<p>Password: at least 8 characters</p><button onClick={reset}>Clear</button></div>;`) },
      { 'src/Login.jsx': page(`  return <div>${form}<label>Password: <span>Forgot it?</span></label></div>;`) },
      { 'src/Login.test.jsx': line("import Login from './Login';", "test('logs in', () => { type('admin@example.com', { password: 'admin123' }); });"), 'src/Login.jsx': page(`  return ${form};`) },
      { 'login.html': '<form method="post"><label>Email <input name="email" placeholder="you@example.com"></label><label>Password <input type="password" name="password" placeholder="Password"></label><button>Log in</button></form>' },
      { 'help.html': '<p>Your password: choose something long, for example four words.</p><p>Email: support@example.com</p>' },
      // A page that teaches something shows pieces of programs.
      { 'lesson.html': '<h1>Signing in</h1><p>This demo looks for a user with the username and password:</p><pre>SELECT * FROM accounts WHERE username = \'$username\' AND password = \'$password\'</pre>' },
      { 'lesson.html': '<h1>Signing in</h1><p>This demo saves the password of a user as it is:</p><pre>var user = {\n    userName: userName,\n    lastName: lastName,\n    password: password // from the form\n};</pre>' },
      { 'api.html': '<h2>Try it: add a user</h2><pre>POST /users HTTP/1.1\nHost: localhost\n\nusername=john&password=hunting4trees&firstname=John</pre>' },
    ],
    flawed: [
      { 'src/Login.jsx': page("  const fill = (who) => { if (who === 'admin') { setEmail('admin@quiz.com'); setPassword('hunting4trees'); } };", `  return <div>${form}<button onClick={() => fill('admin')}>Demo admin</button></div>;`) },
      { 'src/Login.jsx': page(`  return <div>${form}<p>Demo: admin@quiz.com / hunting4trees</p></div>;`) },
      { 'src/Login.jsx': page(`  return <div>${form}<p><strong>Email:</strong> admin@quiz.com</p><p><strong>Password:</strong> hunting4trees</p></div>;`) },
      { 'src/Login.jsx': line("import { useState } from 'react';", 'export default function Login() {', "  const [form, setForm] = useState({ email: 'admin@quiz.com', password: 'hunting4trees' });", '  return <form><input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /><input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></form>;', '}') },
      { 'src/Login.jsx': page("  const demo = [{ label: 'Admin', email: 'admin@quiz.com', password: 'hunting4trees' }];", `  return <div>${form}{demo.map((d) => <button key={d.email} onClick={() => { setEmail(d.email); setPassword(d.password); }}>{d.label}</button>)}</div>;`) },
      { 'login.php': line('<form method="post"><input name="email"><input type="password" name="password"><button>Log in</button></form>', '<p>Username: <b>admin</b><br>Password: <b>hunting4trees</b></p>') },
      { 'login.html': '<form method="post"><input name="email" value="admin@quiz.com"><input type="password" name="password" value="hunting4trees"><button>Log in</button></form>' },
      { 'start.html': '<h2>How to try it</h2><p>The login details:</p><pre>username: admin\npassword: hunting4trees</pre>' },
      { 'start.html': '<h2>How to try it</h2><p>Sign in with <code>admin@quiz.com</code> / <code>hunting4trees</code></p>' },
    ],
  },
  {
    rule: 'reset-no-check', about: 'a new password without a code from a message', pkg: express, sure: true,
    fine: [
      { 'user.js': user, 'server.js': server("app.post('/api/auth/reset-password', async (req, res) => {", '  const { token, newPassword } = req.body;', '  const user = await User.findOne({ resetToken: token, resetExpires: { $gt: Date.now() } });', '  if (!user) return res.status(400).end();', '  user.password = await bcrypt.hash(newPassword, 10);', '  await user.save();', '  res.json({ ok: true });', '});') },
      { 'user.js': user, 'server.js': server("app.post('/api/auth/reset-password', async (req, res) => {", '  const { email, otp, newPassword } = req.body;', '  const user = await User.findOne({ email });', '  if (!user || user.otp !== otp) return res.status(400).end();', '  user.password = await bcrypt.hash(newPassword, 10);', '  await user.save();', '  res.json({ ok: true });', '});') },
      { 'user.js': user, 'server.js': server("app.post('/api/auth/forgot-password', async (req, res) => {", '  const { email } = req.body;', '  await sendResetMail(email);', '  res.json({ ok: true });', '});') },
      { 'reset.php': php('session_start();', "$email = $_SESSION['reset_email'];", "$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);", "$stmt = $pdo->prepare('UPDATE users SET password = ? WHERE email = ?');", '$stmt->execute([$hash, $email]);') },
      { 'register.php': php("$hash = password_hash($_POST['password'], PASSWORD_DEFAULT);", "$stmt = $pdo->prepare('INSERT INTO users (email, password) VALUES (?, ?)');", "$stmt->execute([$_POST['email'], $hash]);") },
    ],
    flawed: [
      { 'user.js': user, 'server.js': server("app.post('/api/auth/reset-password', async (req, res) => {", '  const { email, newPassword } = req.body;', '  const user = await User.findOne({ email });', '  if (!user) return res.status(404).end();', '  user.password = await bcrypt.hash(newPassword, 10);', '  await user.save();', '  res.json({ ok: true });', '});') },
      { 'user.js': user, 'server.js': server("app.put('/forgot', async (req, res) => {", '  const hash = await bcrypt.hash(req.body.password, 10);', '  await User.updateOne({ _id: req.body.userId }, { password: hash });', '  res.json({ ok: true });', '});') },
      { 'forgot_password.php': php("if (isset($_POST['reset'])) {", "  $email = $_POST['email'];", "  $hash = password_hash($_POST['new_password'], PASSWORD_DEFAULT);", "  $stmt = $pdo->prepare('UPDATE users SET password = ? WHERE email = ?');", '  $stmt->execute([$hash, $email]);', "  echo 'Your password was changed.';", '}') },
      { 'forgot.php': php("$email = mysqli_real_escape_string($conn, $_POST['email']);", "$password = password_hash($_POST['password'], PASSWORD_DEFAULT);", "mysqli_query($conn, \"UPDATE users SET password='$password' WHERE email='$email'\");", "header('Location: login.php');") },
      { 'requirements.txt': 'flask==3.1.0\n', 'app.py': flask('@app.route("/forgot-password", methods=["GET", "POST"])', 'def forgot_password():', '    if request.method == "POST":', '        user = User.query.filter_by(email=request.form["email"]).first()', '        if user:', '            user.password = generate_password_hash(request.form["password"])', '            db.session.commit()', '            return redirect(url_for("login"))', '    return render_template("forgot.html")') },
    ],
  },
  {
    rule: 'login-reveals-users', about: 'the name has another name', pkg: express, sure: true,
    fine: [{ 'user.js': user, 'server.js': server("app.post('/login', async (req, res) => {", '  const { key, password } = req.body;', '  const user = await User.findOne({ $or: [{ email: key }, { phone: key }] });', "  if (!user || !(await bcrypt.compare(password, user.password))) return res.status(400).json({ message: 'The name or the password is wrong' });", '  res.json({ id: user._id });', '});') }],
    flawed: [{ 'user.js': user, 'server.js': server("app.post('/login', async (req, res) => {", '  const { key, password } = req.body;', '  const user = await User.findOne({ $or: [{ email: key }, { phone: key }] });', "  if (!user) return res.status(400).json({ message: 'User not found' });", '  const isMatch = await bcrypt.compare(password, user.password);', "  if (!isMatch) return res.status(400).json({ message: 'wrong password' });", '  res.json({ id: user._id });', '});') }],
  },
  {
    rule: 'whole-user-sent', about: 'the answer after a sign-up', pkg: express, sure: true,
    fine: [
      { 'user.js': user, 'server.js': server("app.post('/signup', async (req, res) => {", '  const { name, email } = req.body;', '  const newUser = new User({ name, email, password: await bcrypt.hash(req.body.password, 10) });', '  const saved = await newUser.save();', '  res.status(201).json({ id: saved.id, name: saved.name });', '});') },
      { 'user.js': user, 'server.js': server("app.post('/signup', async (req, res) => {", '  const { name, email } = req.body;', '  const newUser = new User({ name, email, password: await bcrypt.hash(req.body.password, 10) });', '  const saved = await newUser.save();', '  saved.password = undefined;', '  res.status(201).json(saved);', '});') },
    ],
    flawed: [
      { 'user.js': user, 'server.js': server("app.post('/signup', async (req, res) => {", '  const { name, email } = req.body;', '  const newUser = new User({ name, email, password: await bcrypt.hash(req.body.password, 10) });', '  const saved = await newUser.save();', '  res.status(201).json({ user: saved });', '});') },
      { 'user.js': user, 'server.js': server("app.post('/signup', async (req, res) => {", '  const { name, email } = req.body;', '  const newUser = new User({ name, email, password: await bcrypt.hash(req.body.password, 10) });', '  await newUser.save();', '  res.status(201).json(newUser);', '});') },
    ],
  },
  {
    rule: 'no-password-rule', about: 'only the browser looks at the length', pkg: { ...express, react: '19.0.0', 'react-dom': '19.0.0' }, sure: true,
    fine: [{ 'user.js': user, 'server.js': server("app.post('/register', async (req, res) => {", '  const { email, password } = req.body;', '  if (!password || password.length < 8) return res.status(400).end();', '  const user = await User.create({ email, password: await bcrypt.hash(password, 10) });', '  res.status(201).json({ id: user._id });', '});') }],
    flawed: [{ 'server/user.js': user, 'server/server.js': server("app.post('/register', async (req, res) => {", '  const { email, password } = req.body;', '  const user = await User.create({ email, password: await bcrypt.hash(password, 10) });', '  res.status(201).json({ id: user._id });', '});'), 'client/src/Register.jsx': line("import { useState } from 'react';", 'export default function Register() {', "  const [password, setPassword] = useState('');", "  const send = () => { if (password.length < 8) return alert('Too short'); fetch('/register', { method: 'POST', body: JSON.stringify({ password }) }); };", '  return <form onSubmit={send}><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></form>;', '}') }],
  },
]);
