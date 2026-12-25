// A login that is written into the code, in the languages that are read as text. The others are in languages-login.test.js and js-server.test.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { fixedLogins } from '../src/checks/text/fixed-login.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

async function find(files) {
  const project = makeProject(files, { pkg: null });
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  return hits.filter((h) => h.rule === 'hardcoded-login').map((h) => [h.file, h.line, h.certainty]);
}

const LOGINS = {
  'login.php': "<?php\nsession_start();\nif ($_POST['username'] == 'admin' && $_POST['password'] == 'admin123') {\n    $_SESSION['admin'] = true;\n}\n",
  'login.py': "from flask import Flask, request, session\napp = Flask(__name__)\n\n@app.post('/login')\ndef login():\n    if request.form['username'] == 'admin' and request.form['password'] == 'admin123':\n        session['admin'] = True\n    return 'ok'\n",
  'login.dart': "void login() {\n  if (nameController.text == 'admin' && passwordController.text == 'admin123') {\n    openHome();\n  }\n}\n",
  'Login.swift': 'func login() {\n    if usernameField.text == "admin" && passwordField.text == "admin123" {\n        openHome()\n    }\n}\n',
  'login.rs': 'fn login(username: &str, password: &str) -> bool {\n    username == "admin" && password == "admin123"\n}\n',
  'Login.scala': 'object Login {\n  def isRight(username: String, password: String) = username == "admin" && password == "admin123"\n}\n',
  'login.c': '#include <string.h>\nint login(const char *username, const char *password) {\n    return strcmp(username, "admin") == 0 && strcmp(password, "admin123") == 0;\n}\n',
};

test('a login with a fixed password is found in every language', async () => {
  const line = { 'login.php': 3, 'login.py': 6, 'login.dart': 2, 'Login.swift': 2, 'login.rs': 2, 'Login.scala': 2, 'login.c': 3 };
  for (const [path, text] of Object.entries(LOGINS)) assert.deepEqual(await find({ [path]: text }), [[path, line[path], 'confirmed']], path);
});

const value = (code) => fixedLogins(code)[0]?.value ?? null;

test('the many ways to compare a password with a fixed text', () => {
  for (const [code, expected] of [
    ["if ($password === \"letmein\") {", 'letmein'],
    ["if ('admin123' == trim($_POST['password'])) {", 'admin123'],
    ["if (strcmp($pass, 'x7Kq-91') === 0) {", 'x7Kq-91'],
    ["if (hash_equals('boss-2031', $request->input('password'))) {", 'boss-2031'],
    ["if request.form.get('password') != 'admin123':", 'admin123'],
    ['if form.password.data.strip() == "secret99":', 'secret99'],
    ["if hmac.compare_digest(password, b'boss-2031'):", 'boss-2031'],
    ['if (password.compare("admin123") == 0) {', 'admin123'],
    ['if password.trim() == "admin123" {', 'admin123'],
    ["if passwordEntry.get() == 'hunter22':", 'hunter22'],
    ['if (pass == "1234")', '1234'],
  ]) assert.equal(value(code), expected, code);
});

test('other comparisons stay out', () => {
  for (const code of [
    "if ($password == '') {", "if ($type == 'password') {", "if ($password == $user['password']) {", "if password == 'None':", "if user.password_type == 'bcrypt':", "if pass == 'second':", 'if (strlen($password) == 8) {',
    'if (strcmp(argv[1], "--password") == 0) {', "if ($field === 'password' && $value === 'admin123') {", 'if password == "your password":', "if (passwordError == 'empty') {", "if passwords_match == 'yes':",
    "if ($row['password'] == md5($password)) {", "if password == '{{ password }}':", "if pass.status == 'ok':", 'if (strcmp(a, "password") == 0)', "while (pass == 'first') {",
  ]) assert.equal(value(code), null, code);
});

test('it is only certain when the same condition also checks the name', () => {
  assert.deepEqual(fixedLogins("if password == 'admin123':").map((f) => f.certainty), ['likely'], 'the word "admin" in the password is no name');
  assert.deepEqual(fixedLogins("if email == 'boss@shop.com' and password == 'k7-Rm-2v':").map((f) => f.certainty), ['confirmed']);
});
