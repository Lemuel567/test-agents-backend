// Who decides what: roles, payments, secret codes, safety checks that fail, and what others can read or keep.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import DECISIONS from '../src/rules/decisions.js';
import { CORRECT } from './correct-apps.js';
import { express, FLAWED, uses } from './flawed-apps.js';
import { makeProject, rulesOf } from './helpers.js';

// The checks that read the code, find its addresses and then ask who decides what.
const CHECKS = CODE_CHECKS.map((c) => c.check).filter((c) => /^(?:code-\w+|api|accounts|decisions|server-settings)$/.test(c.id));
const OWN = new Set(Object.keys(DECISIONS));

async function look(files) {
  const project = makeProject(files, { pkg: null });
  const hits = [];
  for (const check of CHECKS) if (check.applies(project)) await check.run({ project, report: (h) => hits.push(h), note() {}, cannot() {}, progress: async () => {} });
  return { project, hits, own: hits.filter((h) => OWN.has(h.rule)) };
}
const lineOf = (project, hit) => project.byPath.get(hit.file).text.split('\n')[hit.line - 1].trim();

for (const [rule, title, files, line] of FLAWED) {
  test(`${rule}: ${title}`, async () => {
    const { project, hits } = await look(files);
    const lines = hits.filter((h) => h.rule === rule).map((h) => lineOf(project, h));
    assert.ok(lines.some((l) => l.startsWith(line)), `found ${JSON.stringify(rulesOf(hits))} at ${JSON.stringify(lines)}`);
  });
}

for (const [title, files] of CORRECT) {
  test(`nothing to report: ${title}`, async () => {
    const { own } = await look(files);
    assert.deepEqual(own.map((h) => `${h.rule} ${h.file}:${h.line} ${h.note}`), []);
  });
}

// rule → [file, flawed text, clean text]
const SETTINGS = {
  'short-key': [
    ['keys.js', "crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });", "crypto.generateKeyPairSync('rsa', { modulusLength: 3072 });"],
    ['keys.py', 'from cryptography.hazmat.primitives.asymmetric import rsa\nkey = rsa.generate_private_key(public_exponent=65537, key_size=1024)\n', 'from cryptography.hazmat.primitives.asymmetric import rsa\nkey = rsa.generate_private_key(public_exponent=65537, key_size=3072)\n'],
    ['keys.php', "<?php\n$key = openssl_pkey_new(['private_key_bits' => 1024, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);\n", "<?php\n$key = openssl_pkey_new(['private_key_bits' => 4096, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);\n"],
    ['Keys.java', 'class Keys {\n  KeyPair make() throws Exception {\n    KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");\n    g.initialize(1024);\n    return g.generateKeyPair();\n  }\n}\n', 'class Keys {\n  KeyPair make() throws Exception {\n    KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");\n    g.initialize(3072);\n    return g.generateKeyPair();\n  }\n}\n'],
    ['Keys.cs', 'class Keys {\n  RSA Make() => RSA.Create(1024);\n}\n', 'class Keys {\n  RSA Make() => RSA.Create(3072);\n}\n'],
    ['keys.go', 'package main\n\nfunc make() {\n\tkey, err := rsa.GenerateKey(rand.Reader, 1024)\n\tuse(key, err)\n}\n', 'package main\n\nfunc make() {\n\tkey, err := rsa.GenerateKey(rand.Reader, 3072)\n\tuse(key, err)\n}\n'],
    ['keys.rb', 'KEY = OpenSSL::PKey::RSA.new(1024)\n', 'KEY = OpenSSL::PKey::RSA.new(3072)\n'],
    ['make-key.sh', '#!/bin/sh\nopenssl genrsa -out key.pem 1024\n', '#!/bin/sh\nopenssl genrsa -out key.pem 3072\n'],
  ],
  'login-lasts-years': [
    ['token.js', "const jwt = require('jsonwebtoken');\nexports.make = (id) => jwt.sign({ id }, process.env.KEY, { expiresIn: '2y' });\n", "const jwt = require('jsonwebtoken');\nexports.make = (id) => jwt.sign({ id }, process.env.KEY, { expiresIn: '7d' });\n"],
    ['token.js', "const jwt = require('jsonwebtoken');\nexports.make = (id) => jwt.sign({ id }, process.env.KEY, { expiresIn: 60 * 60 * 24 * 365 });\n", "const jwt = require('jsonwebtoken');\nexports.make = (id) => jwt.sign({ id }, process.env.KEY, { expiresIn: 60 * 60 * 24 });\n"],
    ['token.ts', "import { SignJWT } from 'jose';\nexport const make = (id: string) => new SignJWT({ id }).setExpirationTime('10 years').sign(key);\n", "import { SignJWT } from 'jose';\nexport const make = (id: string) => new SignJWT({ id }).setExpirationTime('2h').sign(key);\n"],
    ['token.py', "def make(user):\n    return jwt.encode({'id': user.id, 'exp': datetime.now(UTC) + timedelta(days=365)}, KEY)\n", "def make(user):\n    return jwt.encode({'id': user.id, 'exp': datetime.now(UTC) + timedelta(days=1)}, KEY)\n"],
    ['settings.py', 'SESSION_COOKIE_AGE = 60 * 60 * 24 * 365 * 2\n', 'SESSION_COOKIE_AGE = 60 * 60 * 24 * 14\n'],
    ['token.php', "<?php\n$token = JWT::encode(['id' => $id, 'exp' => time() + 60 * 60 * 24 * 365], $key, 'HS256');\n", "<?php\n$token = JWT::encode(['id' => $id, 'exp' => time() + 3600], $key, 'HS256');\n"],
    ['Tokens.java', 'class Tokens {\n  static final long JWT_EXPIRATION = 1000L * 60 * 60 * 24 * 365;\n}\n', 'class Tokens {\n  static final long JWT_EXPIRATION = 1000L * 60 * 60 * 24;\n}\n'],
    ['Tokens.kt', 'object Tokens {\n  const val JWT_EXPIRATION: Long = 1000L * 60 * 60 * 24 * 365\n}\n', 'object Tokens {\n  const val JWT_EXPIRATION: Long = 1000L * 60 * 60\n}\n'],
    ['Tokens.cs', 'class Tokens {\n  JwtSecurityToken Make(Claim[] claims) => new JwtSecurityToken(claims: claims, expires: DateTime.UtcNow.AddYears(1));\n}\n', 'class Tokens {\n  JwtSecurityToken Make(Claim[] claims) => new JwtSecurityToken(claims: claims, expires: DateTime.UtcNow.AddHours(1));\n}\n'],
    ['token.go', 'package main\n\nfunc make(id int) *jwt.Token {\n\treturn jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"id": id, "exp": time.Now().Add(time.Hour * 24 * 365).Unix()})\n}\n', 'package main\n\nfunc make(id int) *jwt.Token {\n\treturn jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"id": id, "exp": time.Now().Add(time.Hour * 24).Unix()})\n}\n'],
    ['token.rb', "def make(id)\n  JWT.encode({ id: id, exp: 2.years.from_now.to_i }, ENV['KEY'])\nend\n", "def make(id)\n  JWT.encode({ id: id, exp: 2.days.from_now.to_i }, ENV['KEY'])\nend\n"],
  ],
  'loose-http-reading': [
    ['server.js', "http.createServer({ insecureHTTPParser: true }, app).listen(8080);", "http.createServer({ insecureHTTPParser: false }, app).listen(8080);"],
    ['start.sh', '#!/bin/sh\nnode --insecure-http-parser server.js\n', '#!/bin/sh\nnode server.js\n'],
    ['package.json', '{\n  "scripts": { "start": "node --insecure-http-parser server.js" }\n}\n', '{\n  "scripts": { "start": "node server.js" }\n}\n'],
    ['Dockerfile', 'FROM node:24\nENV NODE_OPTIONS=--insecure-http-parser\nCMD ["node", "server.js"]\n', 'FROM node:24\nCMD ["node", "server.js"]\n'],
    ['Dockerfile', 'FROM node:24\nCMD ["node", "--insecure-http-parser", "server.js"]\n', 'FROM node:24\nCMD ["node", "server.js"]\n'],
    ['start.sh', '#!/bin/sh\nexport NODE_OPTIONS="--insecure-http-parser"\nnode server.js\n', '#!/bin/sh\n# Never start this with --insecure-http-parser\nnode server.js\n'],
    ['haproxy.cfg', 'defaults\n    mode http\n    option accept-invalid-http-request\n', 'defaults\n    mode http\n    # option accept-invalid-http-request\n'],
    ['gunicorn.conf.py', "bind = '0.0.0.0:8000'\npermit_obsolete_folding = True\n", "bind = '0.0.0.0:8000'\npermit_obsolete_folding = False\n"],
    ['server.xml', '<Server>\n  <Connector port="8080" rejectIllegalHeader="false" />\n</Server>\n', '<Server>\n  <Connector port="8080" rejectIllegalHeader="true" />\n</Server>\n'],
  ],
  'cookie-for-subdomains': [
    ['server.js', "app.use(session({ secret: process.env.KEY, cookie: { secure: true, httpOnly: true, domain: '.shop.example' } }));", "app.use(session({ secret: process.env.KEY, cookie: { secure: true, httpOnly: true } }));"],
    ['login.ts', "res.cookie('session', id, { httpOnly: true, secure: true, domain: 'shop.example' });", "res.cookie('theme', name, { domain: 'shop.example' });"],
    ['settings.py', 'SESSION_COOKIE_DOMAIN = ".shop.example"\n', 'SESSION_COOKIE_DOMAIN = None\n'],
    ['config/initializers/session_store.rb', "Rails.application.config.session_store :cookie_store, key: '_shop', domain: :all\n", "Rails.application.config.session_store :cookie_store, key: '_shop'\n"],
    ['application/config/config.php', "<?php\n$config['cookie_domain'] = '.shop.example';\n", "<?php\n$config['cookie_domain'] = '';\n"],
    ['Startup.cs', 'class Startup {\n  void Add(CookieAuthenticationOptions options) { options.Cookie.Domain = ".shop.example"; }\n}\n', 'class Startup {\n  void Add(CookieAuthenticationOptions options) { options.Cookie.Name = "shop"; }\n}\n'],
  ],
  'outside-login-unsigned': [
    ['saml.js', "module.exports = new Strategy({ issuer: 'shop', idpCert, wantAssertionsSigned: false, wantAuthnResponseSigned: false }, done);", "module.exports = new Strategy({ issuer: 'shop', idpCert, wantAssertionsSigned: true, wantAuthnResponseSigned: false }, done);"],
    ['saml.py', "CONFIG = {'service': {'sp': {'want_assertions_signed': False, 'want_response_signed': False}}}\n", "CONFIG = {'service': {'sp': {'want_assertions_signed': True, 'want_response_signed': False}}}\n"],
  ],
};
const firstOther = (text, other) => text.split('\n').find((l) => !other.includes(l)).trim().slice(0, 60);
for (const [rule, list] of Object.entries(SETTINGS)) for (const [path, flawed, clean] of list) {
  test(`${rule} in ${path}: ${firstOther(flawed, clean)}`, async () => {
    assert.ok(rulesOf((await look({ [path]: flawed })).hits).includes(rule));
    assert.ok(!rulesOf((await look({ [path]: clean })).hits).includes(rule), 'the clean text is reported as well');
  });
}

test('cookie-for-subdomains: settings outside the code', async () => {
  const rules = async (files) => rulesOf((await look(files)).hits).filter((r) => r === 'cookie-for-subdomains');
  const php = { 'routes/web.php': "<?php\nRoute::get('/', fn () => view('home'));\n" };
  const java = { 'src/main/java/shop/App.java': 'package shop;\n@SpringBootApplication\npublic class App {}\n' };
  assert.equal((await rules({ ...php, '.env.example': 'APP_NAME=Shop\nSESSION_DOMAIN=.shop.example\n' })).length, 1);
  assert.equal((await rules({ ...php, '.env.example': 'APP_NAME=Shop\nSESSION_DOMAIN=null\n' })).length, 0);
  assert.equal((await rules({ ...java, 'src/main/resources/application.properties': 'server.servlet.session.cookie.domain=shop.example\n' })).length, 1);
  assert.equal((await rules({ ...java, 'src/main/resources/application.properties': 'server.servlet.session.cookie.name=shop\n' })).length, 0);
});

const VERIFY = `app.post('/verify-otp', async (req, res) => {
  const { email, otp } = req.body;
  if (!email || !otp) return res.status(400).end();
  const user = await User.findOne({ email: String(email) });
  if (!user || user.otp !== otp) return res.status(400).end();
  res.json({ token: jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' }) });
});`;
const withoutLimit = (files) => ({ ...files, ...uses('express', 'jsonwebtoken', 'mongoose', 'bcryptjs'), 'server.js': files['server.js'].replace(/^.*rateLimit.*\n/gm, '') });

test('codes that can be tried again and again are only reported when nothing limits the tries', async () => {
  const found = async (files) => (await look(files)).own.filter((h) => h.rule === 'code-no-limit');
  const [hit, ...more] = await found(withoutLimit(express(VERIFY)));
  assert.equal(hit.note, 'POST /verify-otp');
  assert.equal(more.length, 0);
  assert.deepEqual(await found(express(`app.use(rateLimit({ windowMs: 60000, limit: 20 }));\n${VERIFY}`)), []);
  assert.deepEqual(await found(withoutLimit(express(VERIFY.replace('user.otp !== otp', 'user.otp !== otp || user.attempts > 5')))), []);
});

test('a header that says who is asking is only "check by hand" when another server may add it', async () => {
  const app = express("app.get('/orders', async (req, res) => {\n  const userId = req.headers['x-user-id'];\n  res.json(await Order.find({ owner: String(userId) }).limit(50));\n});");
  const sure = async (files) => (await look(files)).own.find((h) => h.rule === 'identity-from-browser').certainty;
  assert.equal(await sure(app), 'likely');
  assert.equal(await sure({ ...app, 'traefik.yml': 'http:\n  middlewares:\n    login:\n      forwardAuth:\n        address: http://traefik-login\n' }), 'potential');
});

test('a role from the browser does no harm in an app that knows no administrator', async () => {
  const signUp = "app.post('/register', async (req, res) => {\n  const user = await User.create({ email: String(req.body.email), role: req.body.role });\n  res.json({ id: user.id });\n});";
  const plain = { 'user.js': "const { Schema, model } = require('mongoose');\nmodule.exports = model('User', new Schema({ email: String, role: String }));\n", 'auth.js': 'exports.protect = (req, res, next) => next();\n' };
  const found = async (files) => rulesOf((await look(files)).own).includes('role-from-browser');
  assert.equal(await found(express(signUp)), true);
  const app = express(signUp, plain);
  assert.equal(await found({ ...app, 'server.js': app['server.js'].replace(', admin', '') }), false);
});

test('a login check may let everyone through when each address asks for itself', async () => {
  const read = "const readToken = (req, res, next) => {\n  try {\n    req.user = jwt.verify(req.cookies.token, process.env.JWT_SECRET);\n  } catch (err) {\n    console.log(err.message);\n  }\n  next();\n};\napp.use(readToken);\n";
  const found = async (body) => rulesOf((await look(express(`${read}${body}`))).own).includes('check-fails-open');
  assert.equal(await found("app.get('/orders', async (req, res) => {\n  if (!req.user) return res.status(401).end();\n  res.json(await Order.find({ owner: req.user.id }).limit(50));\n});"), false);
});

test('sign-ups that never check the address', async () => {
  const signUp = "app.post('/register', async (req, res) => {\n  if (String(req.body.password).length < 10) return res.status(400).end();\n  const user = await User.create({ email: String(req.body.email), password: await bcrypt.hash(String(req.body.password), 12) });\n  res.json({ id: user.id });\n});";
  const user = { 'user.js': "const { Schema, model } = require('mongoose');\nmodule.exports = model('User', new Schema({ email: { type: String, unique: true }, password: String }));\n" };
  const found = async (body) => (await look(express(body, user))).own.filter((h) => h.rule === 'email-not-verified').map((h) => h.note);
  assert.deepEqual(await found(signUp), ['POST /register']);
  assert.deepEqual(await found(signUp.replace('res.json(', "await sendMail(user.email, verificationLink(user));\n  res.json(")), []);
});

test('Supabase tables: later files count, and reading is only open when something private is in it', async () => {
  const project = (files) => ({ ...uses('@supabase/supabase-js'), 'client.js': "import { createClient } from '@supabase/supabase-js';\nexport const db = createClient(process.env.URL, process.env.ANON_KEY);\n", ...files });
  const found = async (files) => (await look(project(files))).own.filter((h) => h.rule === 'table-open-to-all').map((h) => `${h.certainty}: ${h.note}`);
  const table = 'create table public.notes (id bigint primary key, owner uuid, body text);\n';
  const lock = 'alter table public.notes enable row level security;\n';
  assert.equal((await found({ 'supabase/migrations/1.sql': table })).length, 1);
  assert.deepEqual(await found({ 'supabase/migrations/1.sql': table, 'supabase/migrations/2.sql': lock }), []);
  assert.deepEqual(await found({ 'supabase/migrations/1.sql': `${table}${lock}create policy "read" on public.notes for select using (true);\n` }), []);
  assert.deepEqual(await found({ 'supabase/migrations/1.sql': `${table}${lock}create policy "server" on public.notes for all to service_role using (true);\n` }), []);
  assert.deepEqual(await found({ 'supabase/migrations/1.sql': `${table}${lock}create policy "open" on public.notes for all using (true);\n`, 'supabase/migrations/2.sql': 'drop policy "open" on public.notes;\n' }), []);
  assert.deepEqual(await found({ 'supabase/migrations/1.sql': `${table}${lock}create policy "open" on public.notes for delete to authenticated using (true);\n` }), ['likely: the rule "open" lets everyone with an account delete everything in notes']);
  const people = `create table people (id bigint primary key, email text);\nalter table people enable row level security;\ncreate policy "read" on people for select using (true);\n`;
  assert.deepEqual(await found({ 'supabase/migrations/1.sql': people }), ['potential: everyone can read people, and it has the column email']);
});

test('weak settings are found without any program code, and comments do not count', async () => {
  const { hits } = await look({ 'deploy/haproxy.cfg': 'defaults\n    mode http\n    option accept-invalid-http-request\n' });
  assert.deepEqual(hits.filter((h) => h.rule === 'loose-http-reading').map((h) => `${h.file}:${h.line} ${h.note}`), ['deploy/haproxy.cfg:3 option accept-invalid-http-request']);
  assert.deepEqual(rulesOf((await look({ 'server.js': "// http.createServer({ insecureHTTPParser: true })\nconst tls = { minVersion: 'TLSv1.2' }; // not 'TLSv1'\nmodule.exports = tls;\n" })).own), []);
});
