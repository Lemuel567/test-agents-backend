// Whether people who made an account can delete it again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import api from '../src/checks/project/api.js';
import privateData from '../src/checks/project/private-data.js';
import php from '../src/checks/text/php.js';
import python from '../src/checks/text/python.js';
import { makeProject, runCheck } from './helpers.js';

async function stuck(files, pkg = { dependencies: { express: '^5.0.0' } }) {
  const project = makeProject(files, { pkg });
  for (const check of [js, python, php, api]) if (check.applies(project)) await runCheck(check, project);
  return (await runCheck(privateData, project)).filter((h) => h.rule === 'no-account-deletion');
}
const app = (routes) => `const express = require('express');\nconst app = express();\n${routes}\napp.listen(process.env.PORT);\n`;

test('servers where people sign up', async () => {
  const [hit, ...more] = await stuck({ 'server.js': app("app.post('/api/register', (req, res) => add(req.body));") });
  assert.deepEqual([hit.file, hit.line, hit.certainty, hit.note, more.length], ['server.js', 3, 'potential', 'People make an account here: POST /api/register', 0]);
  const flawed = {
    'a handler with a name': { 'server.js': app("app.post('/users', registerUser);") },
    Flask: { 'app.py': "from flask import Flask\napp = Flask(__name__)\n\n@app.route('/signup', methods=['POST'])\ndef signup():\n    return save(request.form)\n" },
    Laravel: { 'routes/api.php': "<?php\nuse Illuminate\\Support\\Facades\\Route;\nRoute::post('/register', [AuthController::class, 'store']);\n" },
    Firebase: { 'src/auth.js': "import { createUserWithEmailAndPassword } from 'firebase/auth';\nexport const join = (auth, email, password) => createUserWithEmailAndPassword(auth, email, password);\n" },
  };
  for (const [name, files] of Object.entries(flawed)) assert.equal((await stuck(files)).length, 1, name);
});

test('apps that let people go, and apps without a sign-up', async () => {
  const signUp = "app.post('/register', (req, res) => add(req.body));\n";
  const clean = {
    'an address': { 'server.js': app(`${signUp}app.delete('/users/:id', auth, (req, res) => drop(req.user));`) },
    'an address about oneself': { 'server.js': app(`${signUp}app.delete('/api/me', auth, (req, res) => drop(req.user));`) },
    'a function': { 'server.js': app(`${signUp}app.post('/bye', auth, (req, res) => deleteAccount(req.user));`) },
    'a model': { 'server.js': app(`${signUp}app.post('/bye', auth, async (req, res) => { await User.findByIdAndDelete(req.user.id); });`) },
    SQL: { 'server.js': app(`${signUp}app.post('/bye', auth, (req, res) => db.query('DELETE FROM users WHERE id = $1', [req.user.id]));`) },
    'a button': { 'server.js': app(signUp), 'views/settings.html': '<button>Delete my account</button>' },
    'a German button': { 'server.js': app(signUp), 'locales/de.json': '{ "leave": "Konto löschen" }' },
    Django: { 'views.py': "from django.contrib.auth.forms import UserCreationForm\n\ndef leave(request):\n    request.user.delete()\n" },
    Firebase: { 'src/auth.js': "import { createUserWithEmailAndPassword, deleteUser } from 'firebase/auth';\nexport const leave = (auth) => deleteUser(auth.currentUser);\n" },
    'no accounts': { 'server.js': app("app.post('/orders', (req, res) => add(req.body));") },
    'only a login': { 'server.js': app("app.post('/login', (req, res) => check(req.body));") },
    'a list of customers': { 'server.js': app("app.post('/customers', (req, res) => add(req.body));") },
    'only in a test': { 'test/server.js': app(signUp) },
  };
  for (const [name, files] of Object.entries(clean)) assert.deepEqual((await stuck(files)).map((h) => h.note), [], name);
});

test('phone apps have to offer it', async () => {
  const pubspec = 'name: shop\ndependencies:\n  flutter:\n    sdk: flutter\n  firebase_auth: ^5.0.0\n';
  const signUp = "import 'package:firebase_auth/firebase_auth.dart';\n\nFuture<void> join(String email, String password) async {\n  await FirebaseAuth.instance.createUserWithEmailAndPassword(email: email, password: password);\n}\n";
  const [hit] = await stuck({ 'pubspec.yaml': pubspec, 'lib/auth.dart': signUp }, null);
  assert.deepEqual([hit.file, hit.line, hit.severity], ['lib/auth.dart', 4, 'medium']);
  assert.match(hit.why, /Apple and Google/);
  assert.equal(hit.links.length, 2);
  assert.deepEqual(await stuck({ 'pubspec.yaml': pubspec, 'lib/auth.dart': `${signUp}\nFuture<void> leave() async {\n  await FirebaseAuth.instance.currentUser?.delete();\n}\n` }, null), []);
});
