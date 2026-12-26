// Codes that protect something and are made with ordinary random numbers, also a few functions further on.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import { CODE_CHECKS } from '../src/checks/index.js';
import { makeProject, runCheck } from './helpers.js';

const checks = CODE_CHECKS.map((c) => c.check).filter((c) => /^code-(?:js|php|python|other)$/.test(c.id));
const found = async (files, only = checks) => {
  const project = makeProject(files);
  const hits = [];
  for (const check of only) if (check.applies(project)) hits.push(...await runCheck(check, project));
  return hits.filter((h) => h.rule === 'predictable-token').map((h) => `${h.file}:${h.line} ${h.certainty}`);
};

test('a function whose name says that it makes a code', async () => {
  const code = (name, sign) => ({ 'src/codes.js': `const SIGNS = 'abcdef0123456789';\nfunction ${name}() {\n  let text = '';\n  for (let i = 0; i < 32; i++) text += SIGNS[${sign}];\n  return text;\n}\nmodule.exports = { ${name} };\n` });
  const random = 'Math.floor(Math.random() * SIGNS.length)';
  assert.deepEqual(await found(code('createResetToken', random)), ['src/codes.js:4 likely']);
  assert.deepEqual(await found(code('generateOTP', random)), ['src/codes.js:4 likely']);
  assert.deepEqual(await found(code('makeActivationCode', random)), ['src/codes.js:4 likely']);
  assert.deepEqual(await found(code('createResetToken', 'crypto.randomInt(SIGNS.length)')), []);
  assert.deepEqual(await found(code('makeColor', random)), []);
  assert.deepEqual(await found(code('makeFootprint', random)), []);
  assert.deepEqual(await found({ 'src/codes.js': `const fakeTokens = () => Array.from({ length: 4 }, () => Math.random());\nexport default fakeTokens;\n` }), []);
});

test('a function that makes any random text, used for a code', async () => {
  const code = (use) => ({ 'src/users.js': `const randomText = (length) => Array.from({ length }, () => 'abcdef0123456789'[Math.floor(Math.random() * 16)]).join('');\nexports.invite = (user) => {\n  ${use}\n  return user;\n};\n` });
  assert.deepEqual(await found(code('user.resetToken = randomText(32);')), ['src/users.js:1 likely']);
  assert.deepEqual(await found(code('const apiKey = `shop_${randomText(32)}`;\n  user.key = apiKey;')), ['src/users.js:1 likely']);
  assert.deepEqual(await found(code('user.fileName = randomText(8);')), []);
});

test('the same in another file', async () => {
  const files = (use, how = "'abcdef'[Math.floor(Math.random() * 6)]") => ({
    'src/lib/random.js': `exports.randomText = (length) => {\n  let text = '';\n  while (text.length < length) text += ${how};\n  return text;\n};\n`,
    'src/users.js': `const { randomText } = require('./lib/random');\nexports.forgot = async (user) => {\n  ${use}\n};\n`,
  });
  assert.deepEqual(await found(files('const resetToken = randomText(32);\n  await save(user, resetToken);')), ['src/lib/random.js:3 likely']);
  assert.deepEqual(await found(files('await save({ user, otp: randomText(6) });')), ['src/lib/random.js:3 likely']);
  assert.deepEqual(await found(files('const fileName = randomText(8);\n  await save(user, fileName);')), []);
  assert.deepEqual(await found(files('const resetToken = randomText(32);\n  await save(user, resetToken);', "'abcdef'[crypto.randomInt(6)]")), []);
  const note = (await runCheck(js, makeProject(files('const resetToken = randomText(32);\n  await save(user, resetToken);')))).find((h) => h.rule === 'predictable-token').note;
  assert.match(note, /"resetToken".+src\/users\.js, line 3/);
});

// language, file, flawed code, correct code, line
const OTHERS = [
  ['PHP, a telling name', 'a.php', "<?php\nfunction generate_token() {\n  $text = '';\n  for ($i = 0; $i < 32; $i++) $text .= SIGNS[rand(0, 61)];\n  return $text;\n}\n", "<?php\nfunction generate_token() {\n  return bin2hex(random_bytes(16));\n}\n", 4],
  ['PHP, any random text', 'a.php', "<?php\nfunction randomText($length) {\n  $text = '';\n  for ($i = 0; $i < $length; $i++) $text .= SIGNS[mt_rand(0, 61)];\n  return $text;\n}\n$reset_token = randomText(32);\n", "<?php\nfunction randomText($length) {\n  $text = '';\n  for ($i = 0; $i < $length; $i++) $text .= SIGNS[mt_rand(0, 61)];\n  return $text;\n}\n$file_name = randomText(8);\n", 4],
  ['Python, a telling name', 'a.py', "import random\n\ndef generate_token():\n    return ''.join(random.choice(SIGNS) for _ in range(32))\n", "import secrets\n\ndef generate_token():\n    return ''.join(secrets.choice(SIGNS) for _ in range(32))\n", 4],
  ['Python, any random text', 'a.py', "import random\n\ndef random_text(length):\n    return ''.join(random.choice(SIGNS) for _ in range(length))\n\ndef forgot(user):\n    user.reset_token = random_text(32)\n", "import random\n\ndef random_text(length):\n    return ''.join(random.choice(SIGNS) for _ in range(length))\n\ndef upload(user):\n    user.file_name = random_text(8)\n", 7],
  ['Java, a telling name', 'src/Codes.java', 'import java.util.Random;\npublic class Codes {\n  public String generateToken() {\n    StringBuilder text = new StringBuilder();\n    Random random = new Random();\n    for (int i = 0; i < 32; i++) text.append(SIGNS.charAt(random.nextInt(62)));\n    return text.toString();\n  }\n}\n', 'import java.security.SecureRandom;\npublic class Codes {\n  public String generateToken() {\n    StringBuilder text = new StringBuilder();\n    SecureRandom random = new SecureRandom();\n    for (int i = 0; i < 32; i++) text.append(SIGNS.charAt(random.nextInt(62)));\n    return text.toString();\n  }\n}\n', null],
  ['C#, a telling name', 'Codes.cs', 'public class Codes {\n  public string GenerateToken() {\n    var random = new Random();\n    return new string(Enumerable.Range(0, 32).Select(_ => Signs[random.Next(62)]).ToArray());\n  }\n}\n', 'public class Codes {\n  public string GenerateToken() {\n    return Convert.ToHexString(RandomNumberGenerator.GetBytes(16));\n  }\n}\n', null],
  ['Go, a telling name', 'codes.go', 'package a\n\nimport "math/rand"\n\nfunc GenerateToken() string {\n\tb := make([]byte, 32)\n\tfor i := range b {\n\t\tb[i] = signs[rand.Intn(62)]\n\t}\n\treturn string(b)\n}\n', 'package a\n\nimport "crypto/rand"\n\nfunc GenerateToken() string {\n\treturn rand.Text()\n}\n', null],
  ['Go, any random text', 'codes.go', 'package a\n\nimport "math/rand"\n\nfunc randomText(n int) string {\n\tb := make([]byte, n)\n\tfor i := range b {\n\t\tb[i] = signs[rand.Intn(62)]\n\t}\n\treturn string(b)\n}\n\nfunc forgot(u *User) {\n\tu.ResetToken = randomText(32)\n}\n', 'package a\n\nimport "math/rand"\n\nfunc randomText(n int) string {\n\tb := make([]byte, n)\n\tfor i := range b {\n\t\tb[i] = signs[rand.Intn(62)]\n\t}\n\treturn string(b)\n}\n\nfunc upload(u *User) {\n\tu.FileName = randomText(8)\n}\n', null],
  ['Ruby, a telling name', 'codes.rb', "def generate_token\n  Array.new(32) { SIGNS[rand(62)] }.join\nend\n", "def generate_token\n  SecureRandom.hex(16)\nend\n", null],
];
for (const [about, path, flawed, clean, line] of OTHERS) test(`predictable-token: ${about}`, async () => {
  const hits = await found({ [path]: flawed });
  assert.equal(hits.length, 1, `missed, or more than one finding for one place: ${hits}`);
  if (line) assert.equal(hits[0], `${path}:${line} likely`);
  assert.deepEqual(await found({ [path]: clean }), [], 'false alarm');
});

test('JavaScript: ways to put a random text together', async () => {
  const count = async (code) => (await found({ 'src/codes.js': code })).length;
  assert.equal(await count("exports.start = () => { const sessionId = 'xxxx-xxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16)); return { sessionId }; };\n"), 1);
  assert.equal(await count("exports.start = (user) => { user.password = 'abcdefgh'.split('').sort(() => 0.5 - Math.random()).join(''); };\n"), 1);
  assert.equal(await count("exports.start = (user) => { const signs = []; for (let i = 0; i < 6; i++) signs.push(Math.floor(Math.random() * 10)); user.otp = signs.join(''); };\n"), 1);
  assert.equal(await count("const _ = require('lodash');\nexports.start = (user) => { user.apiKey = _.sampleSize('abcdef0123456789', 32).join(''); };\n"), 1);
  assert.equal(await count("import { nanoid } from 'nanoid/non-secure';\nexport const start = (user) => { user.resetToken = nanoid(); };\n"), 1);
  assert.equal(await count("exports.start = (req, res) => { res.cookie('session_id', Math.random().toString(36)); res.end(); };\n"), 1);
  assert.equal(await count("class Codes {\n  text(n) { return Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join(''); }\n  start(user) { user.otp = this.text(6); }\n}\nmodule.exports = Codes;\n"), 1);
  assert.equal(await count("function createPassword() {\n  let text = '';\n  text += 'abc'[Math.floor(Math.random() * 3)];\n  text += 'ABC'[Math.floor(Math.random() * 3)];\n  text += '123'[Math.floor(Math.random() * 3)];\n  return text;\n}\nmodule.exports = createPassword;\n"), 1, 'one weak function is one flaw');
  assert.equal(await count("import { nanoid } from 'nanoid';\nexport const start = (user) => { user.resetToken = nanoid(); };\n"), 0);
});

test('JavaScript: random numbers that no secret is made of', async () => {
  const count = async (code) => (await found({ 'src/codes.js': code })).length;
  assert.equal(await count("export function play() { const secretNumber = Math.floor(Math.random() * 100) + 1; return secretNumber; }\n"), 0, 'a game');
  assert.equal(await count("export function start(user) { user.tokenExpires = Date.now() + Math.random() * 1000; }\n"), 0);
  assert.equal(await count("const crypto = require('crypto');\nexports.createToken = () => { if (Math.random() < 0.01) cleanUp(); return crypto.randomBytes(16).toString('hex'); };\n"), 0, 'only decides when to clean up');
  assert.equal(await count("export const refreshToken = async () => { await wait(Math.random() * 1000); return fetch('/token'); };\n"), 0);
  assert.equal(await count("export function next(tokens) { const token = tokens[Math.floor(Math.random() * tokens.length)]; return token; }\n"), 0, 'takes one that is there already');
  assert.equal(await count("export function show(password) { const passwordStrength = Math.random(); return passwordStrength; }\n"), 0);
  assert.equal(await count("export function mint(owner) { const tokenId = Math.floor(Math.random() * 10000); return { owner, tokenId }; }\n"), 0);
});

test('JavaScript: the time, and a safe part beside it', async () => {
  const count = async (code) => (await found({ 'src/codes.js': code })).length;
  assert.equal(await count("exports.start = (user) => { user.resetToken = Date.now().toString(36); };\n"), 1);
  assert.equal(await count("exports.start = (user) => { user.tokenCreatedAt = Date.now().toString(36); };\n"), 0);
  assert.equal(await count("const { randomBytes } = require('crypto');\nexports.start = (user) => { user.resetToken = Date.now().toString(36) + randomBytes(16).toString('hex'); };\n"), 0);
  assert.equal(await count("const { randomUUID } = require('crypto');\nexports.start = (user) => { user.resetToken = `${Math.random()}-${randomUUID()}`; };\n"), 0);
  assert.equal(await count("exports.createFakeUsers = () => [1, 2].map((id) => ({ id, password: Math.random().toString(36) }));\n"), 0, 'only for show');
});

test('JavaScript: only when the safe way is missing', async () => {
  const files = { 'src/codes.js': "export function createToken() {\n  if (globalThis.crypto?.getRandomValues) return hex(crypto.getRandomValues(new Uint8Array(16)));\n  return Math.random().toString(36).slice(2);\n}\n" };
  assert.deepEqual(await found(files), ['src/codes.js:3 potential']);
});

test('PHP: ways to put a random text together', async () => {
  const count = async (code) => (await found({ 'a.php': `<?php\n${code}` })).length;
  assert.equal(await count("$_SESSION['otp'] = rand(100000, 999999);\n"), 1);
  assert.equal(await count("$user->reset_token = md5(uniqid(rand(), true));\n"), 1);
  assert.equal(await count("$user = User::create([\n  'name' => $name,\n  'otp' => rand(1000, 9999),\n  'email' => $email,\n]);\n"), 1);
  assert.equal(await count("setcookie('session_token', md5(mt_rand()));\n"), 1);
  assert.equal(await count("$signs = array_merge(range('a', 'z'), range(0, 9));\nshuffle($signs);\n$password = implode('', array_slice($signs, 0, 10));\n"), 1);
  assert.equal(await count("$reset_token = md5($email . time());\n"), 1, 'the time is no secret');
  assert.equal(await count("$token = md5($email . time() . SECRET_KEY);\n"), 0);
  assert.equal(await count("$token = rand() . bin2hex(random_bytes(16));\n"), 0);
  assert.equal(await count("$secret_number = rand(1, 100);\n"), 0, 'a game');
  assert.equal(await count("$token_expires = time() + rand(100, 200);\n"), 0);
  assert.equal(await count("function create_token() {\n  if (rand(1, 100) === 1) clean_up();\n  return bin2hex(random_bytes(16));\n}\n"), 0);
  assert.equal(await count("$password = password_hash($_POST['password'], PASSWORD_DEFAULT);\n$color = rand(0, 255);\n"), 0);
  assert.equal(await count("$row = ['token' => $token, 'color' => rand(0, 255)];\n"), 0);
});

test('PHP: a function in another file', async () => {
  const files = (use) => ({
    'lib/text.php': "<?php\nclass Text {\n  public static function random($length) {\n    $text = '';\n    while (strlen($text) < $length) {\n      $text .= chr(mt_rand(97, 122));\n    }\n    return $text;\n  }\n}\n",
    'users.php': `<?php\nrequire 'lib/text.php';\n${use}\n`,
  });
  assert.deepEqual(await found(files('$reset_token = Text::random(32);')), ['lib/text.php:6 likely']);
  assert.deepEqual(await found(files('$file_name = Text::random(8);')), []);
});
