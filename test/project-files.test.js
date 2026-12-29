import assert from 'node:assert/strict';
import { test } from 'node:test';
import containers from '../src/checks/project/containers.js';
import docs from '../src/checks/project/docs.js';
import privateData from '../src/checks/project/private-data.js';
import secrets from '../src/checks/project/secrets.js';
import { makeProject, runCheck } from './helpers.js';

const list = async (check, files, options) => (await runCheck(check, makeProject(files, { pkg: null, ...options }))).map((h) => `${h.rule} ${h.file}:${h.line} ${h.certainty}`).sort();
// Built from parts, so that no scanner takes this test file for a leak.
const random = 'q7Zp2LmX9vRt4KsW8nYc3HbJ';
const stripe = ['sk', 'live', random].join('_');
const jwt = (claims) => ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', Buffer.from(JSON.stringify(claims)).toString('base64url'), `${random}${random}`].join('.');

test('real keys are found in any file, made-up ones are not', async () => {
  assert.deepEqual(await list(secrets, { 'src/pay.js': `const k = '${stripe}';\n` }), ['leaked-key src/pay.js:1 confirmed']);
  assert.deepEqual(await list(secrets, { 'src/pay.js': `const k = '${['sk', 'live', 'xxxxxxxxxxxxxxxxxxxxxxxx'].join('_')}';\nconst a = 'AKIA${'IOSFODNN7EXAMPLE'}';\n` }), []);
  assert.deepEqual(await list(secrets, { 'README.md': `Key: ${stripe}\n` }), ['leaked-key README.md:1 potential']);
});

test('a .env file is judged by where the code came from', async () => {
  const env = `PORT=3000\nJWT_SECRET=${random}\nSTRIPE_KEY=${stripe}\n`;
  assert.deepEqual(await list(secrets, { '.env': env, '.gitignore': '.env\n' }), ['env-file-in-zip .env:1 confirmed']);
  assert.deepEqual(await list(secrets, { '.env': env }), ['env-file-included .env:1 likely']);
  assert.deepEqual(await list(secrets, { '.env': env, '.gitignore': '.env\n' }, { origin: 'github' }), ['env-file-included .env:1 confirmed']);
  assert.deepEqual(await list(secrets, { '.env': 'PORT=3000\nAPI_URL=https://a.example\n' }), []);
  assert.deepEqual(await list(secrets, { '.env.example': 'JWT_SECRET=change-me\nDB_PASSWORD=\nSTRIPE_KEY=sk_live_xxx\n' }), []);
});

test('a sample settings file may hold words, but no real password', async () => {
  assert.deepEqual(await list(secrets, { '.env.example': 'SMTP_PASSWORD=email-server-password\nJWT_SECRET=thisisasamplesecret\nDB_PASSWORD=postgres\n' }), []);
  assert.deepEqual(await list(secrets, { '.env.example': `JWT_SECRET=${random}\n` }), ['hardcoded-secret .env.example:1 potential']);
});

test('settings that the system provides need no explanation, own ones do', async () => {
  const files = { 'app.py': "import os\nos.environ['PYTHONSTARTUP']\nos.environ['VIRTUAL_ENV']\nos.environ['SHOP_API_URL']\n", 'README.md': '# Shop\n' };
  const found = (await runCheck(docs, makeProject(files, { pkg: null }))).filter((h) => h.rule === 'settings-not-documented');
  assert.deepEqual(found.map((h) => h.note), ['SHOP_API_URL']);
});

test('very private details that are stored as plain text', async () => {
  const model = (field) => ({ 'models/user.js': `const { Schema, model } = require('mongoose');\nconst schema = new Schema({\n  name: String,\n  ${field}\n});\nmodule.exports = model('User', schema);\n` });
  assert.deepEqual(await list(privateData, model('cardNumber: { type: String },')), ['sensitive-data-plain models/user.js:4 likely']);
  assert.deepEqual(await list(privateData, model('cardLast4: { type: String },')), []);
  assert.deepEqual(await list(privateData, model('cardNumber: { type: String, set: encryptText },')), []);
  assert.deepEqual(await list(privateData, { 'db.sql': 'CREATE TABLE people (\n  id INT PRIMARY KEY,\n  passport_number VARCHAR(20),\n  ssn_encrypted TEXT\n);\n' }), []);
  assert.deepEqual(await list(privateData, { 'db.sql': 'CREATE TABLE people (\n  id INT PRIMARY KEY,\n  passport_number VARCHAR(20)\n);\n' }), ['sensitive-data-plain db.sql:3 likely']);
  assert.deepEqual(await list(privateData, { 'schema.prisma': 'model User {\n  id Int @id\n  // ssn String\n  cvv String\n}\n' }), ['sensitive-data-plain schema.prisma:4 likely']);
  assert.deepEqual(await list(privateData, { 'shop/models.py': 'from django.db import models\n\nclass Person(models.Model):\n    ssn = models.CharField(max_length=9)\n' }), ['sensitive-data-plain shop/models.py:4 likely']);
  assert.deepEqual(await list(privateData, { 'dao.js': 'exports.save = (users, ssn, iban) => {\n  const user = {};\n  /* user.ssn = encrypt(ssn); */\n  user.ssn = ssn;\n  user.iban = iban;\n  return users.updateOne({}, { $set: user });\n};\n' }), ['sensitive-data-plain dao.js:4 likely', 'sensitive-data-plain dao.js:5 potential']);
});

test('databases and lists of people between the code', async () => {
  const people = (n, at) => Array.from({ length: n }, (_, i) => `INSERT INTO users VALUES (${i}, 'person${i}@${at}');`).join('\n');
  const copies = async (files, options) => (await runCheck(privateData, makeProject(files, options))).filter((h) => h.rule === 'database-copy-included').map((h) => `${h.file} ${h.certainty}`);
  assert.deepEqual(await copies({ 'dump.sql': people(6, 'gmail.com'), 'app.js': 'start();\n' }), ['dump.sql likely']);
  assert.deepEqual(await copies({ 'db/seeds/users.sql': people(6, 'gmail.com') }), ['db/seeds/users.sql potential']);
  assert.deepEqual(await copies({ 'dump.sql': people(60, 'example.com'), 'package.json': JSON.stringify({ contributors: people(9, 'gmail.com') }) }, { pkg: null }), []);
  assert.deepEqual(await copies({ 'app.js': 'start();\n' }, { assets: [{ path: 'data/shop.sqlite3', size: 90000, kind: 'binary' }, { path: 'tests/shop.db', size: 90000, kind: 'binary' }, { path: 'logo.pdf', size: 90000, kind: 'binary' }] }), ['data/shop.sqlite3 potential']);
});

test('secrets with a public name, database addresses and settings files', async () => {
  assert.deepEqual(await list(secrets, { '.env.example': 'VITE_DATABASE_URL=https://school.firebaseio.com\nREACT_APP_FIREBASE_DATABASE_URL=your-url\n' }), []);
  assert.deepEqual(await list(secrets, { '.env.example': 'VITE_STRIPE_SECRET_KEY=your-key\nVITE_API_URL=http://localhost\nNEXT_PUBLIC_SUPABASE_ANON_KEY=your-key\n' }), ['secret-in-public-setting .env.example:1 likely']);
  assert.deepEqual(await list(secrets, { 'db.js': `connect('mongodb+srv://shop:${random}@cluster0.abc.mongodb.net/x');\nconnect('postgres://postgres:postgres@localhost:5432/x');\n` }), ['database-password-in-url db.js:1 confirmed']);
  assert.deepEqual(await list(secrets, { 'config/app.yml': `db:\n  password: "Tr0ub4dor&3xy"\n  host: a\n  token: \${TOKEN}\n` }), ['hardcoded-secret config/app.yml:2 likely']);
  assert.deepEqual(await list(secrets, { 'locales/en.json': '{ "password": "Enter1234", "token": "Kode12345" }' }), []);
});

test('Supabase service keys are found, public ones are not', async () => {
  assert.deepEqual(await list(secrets, { 'src/db.js': `const k = '${jwt({ role: 'service_role' })}';\n` }), ['leaked-key src/db.js:1 confirmed']);
  assert.deepEqual(await list(secrets, { 'src/db.js': `const k = '${jwt({ role: 'anon' })}';\n` }), []);
  assert.deepEqual(await list(secrets, { 'supabase/seed.sql': `select set_key('${jwt({ iss: 'supabase-demo', role: 'service_role' })}');\n` }), [], 'the key that every local copy has');
});

test('settings that only point to another place are no secrets', async () => {
  assert.deepEqual(await list(secrets, { 'supabase/config.toml': '[auth.external.apple]\nsecret = "env(SUPABASE_AUTH_EXTERNAL_APPLE_SECRET)"\nauth_token = "env(TWILIO_AUTH_TOKEN)"\n' }), []);
  assert.deepEqual(await list(secrets, { 'main.tf': 'resource "x" "y" {\n  admin_password = random_string.password.result\n  secret_key = var.secret_key\n}\n' }), []);
  assert.deepEqual(await list(secrets, { 'main.tf': 'resource "x" "y" {\n  admin_password = "Tr0ub4dor&3xy"\n}\n' }), ['hardcoded-secret main.tf:2 likely']);
  assert.deepEqual(await list(secrets, { '.env.example': 'NEXT_PUBLIC_OPENAI_ORGANIZATION_ID=\nNEXT_PUBLIC_OPENAI_MODEL=small\nVITE_DATABASE_URL=your-url\nVITE_OPENAI_API_KEY=your-key\n' }), ['secret-in-public-setting .env.example:3 likely', 'secret-in-public-setting .env.example:4 likely']);
});

test('private keys and open Firebase rules', async () => {
  const pem = `-----BEGIN ${'PRIVATE KEY'}-----\n${`${random}${random}abcdefQWERTY0987`.repeat(3)}\n-----END ${'PRIVATE KEY'}-----\n`;
  assert.deepEqual(await list(secrets, { 'certs/server.key': pem }), ['private-key-file certs/server.key:1 confirmed']);
  assert.deepEqual(await list(secrets, { 'docs.js': "const header = '-----BEGIN PRIVATE KEY-----';\n" }), []);
  assert.deepEqual(await list(secrets, { 'firestore.rules': 'match /a/{b} {\n  allow read, write: if true;\n}\n' }), ['firebase-open-rules firestore.rules:2 confirmed']);
  // Everybody can make an account, so being signed in is not enough to change what belongs to others.
  assert.deepEqual(await list(secrets, { 'firestore.rules': 'match /a/{b} {\n  allow read, write: if request.auth != null;\n}\n' }), ['firebase-open-rules firestore.rules:2 confirmed']);
  assert.deepEqual(await list(secrets, { 'firestore.rules': 'match /a/{b} {\n  allow read, write: if request.auth.uid == b;\n}\n' }), []);
});

test('Dockerfiles', async () => {
  assert.deepEqual(await list(containers, { Dockerfile: `FROM node\nENV API_SECRET=${random}\nCOPY .env ./\nCMD ["node", "a.js"]\n` }), ['docker-latest Dockerfile:1 confirmed', 'docker-root Dockerfile:1 likely', 'docker-secret Dockerfile:2 confirmed', 'docker-secret Dockerfile:3 confirmed']);
  assert.deepEqual(await list(containers, { Dockerfile: 'ARG V=22\nFROM node:${V}-alpine AS build\nRUN npm ci\nFROM node:22-alpine\nCOPY --from=build /app /app\nUSER node\nCMD ["node", "a.js"]\n' }), []);
  // The user of an earlier part stays, and so does the lack of one.
  assert.deepEqual(await list(containers, { Dockerfile: 'FROM node:24 AS base\nUSER node\nFROM base\nCMD ["node", "a.js"]\n' }), []);
  assert.deepEqual(await list(containers, { Dockerfile: 'FROM node:24 AS base\nFROM base\nCMD ["node", "a.js"]\n' }), ['docker-root Dockerfile:2 likely']);
  assert.deepEqual(await list(containers, { Dockerfile: 'FROM node:24 AS base\nUSER node\nFROM base\nUSER root\n' }), ['docker-root Dockerfile:3 confirmed']);
  // Kubernetes and Compose can choose the user too.
  assert.deepEqual(await list(containers, { Dockerfile: 'FROM node:24\n', 'k8s/app.yaml': 'kind: Deployment\nspec:\n  securityContext:\n    runAsNonRoot: true\n' }), ['docker-root Dockerfile:1 potential']);
  assert.deepEqual(await list(containers, { Dockerfile: 'FROM node:24\n', 'compose.yml': 'services:\n  app:\n    build: .\n    user: "1000:1000"\n' }), ['docker-root Dockerfile:1 potential']);
  assert.deepEqual(await list(containers, { Dockerfile: 'FROM node:24\n', 'compose.yml': 'services:\n  app:\n    build: .\n    user: root\n' }), ['docker-root Dockerfile:1 likely']);
  // A start script that goes on as an ordinary user.
  const start = (line) => ({ Dockerfile: 'FROM node:24\nCOPY docker/start.sh /start.sh\nENTRYPOINT ["/start.sh"]\n', 'docker/start.sh': `#!/bin/sh\nchown -R app /data\n${line}\n` });
  for (const line of ['exec gosu app "$@"', 'exec su-exec app:app "$@"', 'exec setpriv --reuid=app --regid=app --init-groups "$@"']) assert.deepEqual(await list(containers, start(line)), [], line);
  for (const line of ['exec "$@"', 'exec gosu root "$@"', '# exec gosu app "$@"']) assert.deepEqual(await list(containers, start(line)), ['docker-root Dockerfile:1 likely'], line);
  assert.deepEqual(await list(containers, { ...start('exec gosu app "$@"'), Dockerfile: 'FROM node:24\nCMD ["node", "a.js"]\n' }), ['docker-root Dockerfile:1 likely']);
  assert.deepEqual(await list(containers, { Dockerfile: 'FROM node:24\nCMD ["gosu", "app", "node", "a.js"]\n' }), []);
});

test('Compose files', async () => {
  assert.deepEqual(await list(containers, { 'docker-compose.yml': 'services:\n  db:\n    image: postgres:17\n    ports:\n      - "5432:5432"\n  app:\n    privileged: true\n' }), ['compose-open-database docker-compose.yml:5 likely', 'compose-privileged docker-compose.yml:7 confirmed']);
  assert.deepEqual(await list(containers, { 'docker-compose.yml': 'services:\n  db:\n    image: postgres:17\n    ports:\n      - "127.0.0.1:5432:5432"\n  app:\n    ports:\n      - "3000:3000"\n' }), []);
});

test('GitHub Actions: machines and steps that GitHub has switched off', async () => {
  const flow = (job, steps = '') => ({ '.github/workflows/a.yml': `on: push\njobs:\n  a:\n${job}\n    steps:\n      - run: npm test\n${steps}` });
  const lines = async (...parts) => (await list(containers, flow(...parts))).map((x) => x.replace(/^job-cannot-run .*yml:(\d+) confirmed$/, '$1'));
  assert.deepEqual(await lines('    runs-on: ubuntu-20.04'), ['4']);
  assert.deepEqual(await lines('    runs-on:\n      - macos-13'), ['5']);
  assert.deepEqual(await lines('    runs-on: ${{ matrix.os }}\n    strategy:\n      matrix:\n        os: [ubuntu-latest, "windows-2019"]'), ['7']);
  assert.deepEqual(await lines('    runs-on: ${{ matrix.on.image }}\n    strategy:\n      matrix:\n        on:\n          - { name: Linux, image: ubuntu-20.04 }\n          - { name: Windows, image: windows-latest }'), ['8']);
  assert.deepEqual(await lines('    runs-on: ${{ matrix.os }}\n    strategy:\n      matrix:\n        include:\n          - os: ubuntu-latest\n          - os: ubuntu-18.04'), ['9']);
  assert.deepEqual(await lines('    runs-on: ubuntu-latest', '      - uses: actions/upload-artifact@v3\n      - uses: actions/cache@v2 # faster\n      - uses: "actions/cache/restore@v3.0.11"\n'), ['7', '8', '9']);
  // Fine: what is still there, machines of their own, names, and lists that no job runs on.
  assert.deepEqual(await lines('    runs-on: ubuntu-24.04', '      - uses: actions/upload-artifact@v4\n      - uses: actions/cache@v3\n      - uses: actions/cache@v4.2.0\n'), []);
  assert.deepEqual(await lines('    runs-on: [self-hosted, ubuntu-20.04]'), []);
  assert.deepEqual(await lines('    name: Build on ubuntu-20.04\n    # runs-on: ubuntu-20.04\n    runs-on: ubuntu-latest'), []);
  assert.deepEqual(await lines('    runs-on: ubuntu-latest\n    container: our/${{ matrix.image }}\n    strategy:\n      matrix:\n        image: [ubuntu-20.04]'), []);
  for (const odd of ['jobs: a\n', 'jobs:\n  a:\n  b: [1]\n', '[1, 2', '- a\n- b\n', 'jobs:\n  a:\n    runs-on: ${{ matrix.__proto__ }}\n    strategy: x\n']) assert.deepEqual(await list(containers, { '.github/workflows/a.yml': odd }), []);
});

test('GitHub Actions', async () => {
  assert.deepEqual(await list(containers, { '.github/workflows/a.yml': 'on: pull_request_target\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v5\n        with:\n          ref: ${{ github.event.pull_request.head.sha }}\n      - run: |\n          echo "${{ github.event.pull_request.title }}"\n      - uses: someone/deploy@main\n' }),
    ['workflow-runs-strangers-code .github/workflows/a.yml:7 likely', 'workflow-runs-strangers-code .github/workflows/a.yml:9 likely', 'workflow-unpinned-action .github/workflows/a.yml:10 confirmed']);
  assert.deepEqual(await list(containers, { '.github/workflows/a.yml': 'on: push\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v5\n      - run: npm test\n' }), []);
});
