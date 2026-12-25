import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReport, judge } from '../src/engine/report.js';
import { COMBINATIONS } from '../src/engine/together.js';
import { TRYOUTS, tryoutsFor } from '../src/engine/tryouts.js';
import { toMarkdown } from '../src/report/markdown.js';
import { RULES } from '../src/rules/index.js';
import { makeProject } from './helpers.js';

const runs = [{ id: 'code-js', surface: 'Code', fields: ['security'], status: 'checked', why: null }];
const hit = (rule, certainty = 'likely') => ({ rule, certainty, check: 'code-js', file: 'app.js', line: 1 });
const report = (...hits) => buildReport({ name: 'shop', project: makeProject({ 'app.js': 'start();\n' }), hits, runs });

test('every chain is made of rules that exist, with something to say', () => {
  for (const c of COMBINATIONS) {
    assert.ok(c.parts.length > 1 && c.parts.every((p) => p.length && p.every((id) => RULES[id])), c.id);
    assert.ok(c.title.length > 9 && c.why.length > 30, c.id);
  }
  assert.equal(new Set(COMBINATIONS.map((c) => c.id)).size, COMBINATIONS.length);
});

test('two flaws that make each other worse are shown together', () => {
  const both = report(hit('sql-injection'), hit('plain-text-password'), hit('no-tests'));
  assert.deepEqual(both.together.map((c) => [c.id, c.findings]), [['all-passwords', ['sql-injection', 'plain-text-password']]]);
  assert.deepEqual(report(hit('sql-injection')).together, []);
  const guess = report(hit('sql-injection'), hit('plain-text-password', 'potential'));
  assert.deepEqual(guess.together, [], 'a guess proves nothing');
  assert.equal(judge(guess, { 'plain-text-password': 'right' }).together.length, 1, 'a person confirmed it');
  for (const answer of ['wrong', 'fine']) assert.deepEqual(judge(both, { 'plain-text-password': answer }).together, [], 'a finding that is no problem breaks the chain');
  const text = toMarkdown(both);
  assert.match(text, /## Flaws that make each other worse[\s\S]*One flaw gives away every password[\s\S]*SENTINEL-001[\s\S]*SENTINEL-002[\s\S]*## Findings/);
});

const shop = makeProject({
  'server.js': "import stripe from 'stripe';\napp.post('/login', (req, res) => check(req.body.password));\nconst total = item.price * item.quantity;\nif (user.isAdmin) applyCoupon(code);\n",
  'src/App.jsx': 'export default () => <form><input type="date" /></form>;\n',
});
shop.endpoints = [
  { method: 'GET', path: '/api/orders/:id', file: 'server.js', line: 2, login: 'yes' },
  { method: 'PUT', path: '/api/orders/:id', file: 'server.js', line: 3, login: 'yes' },
  { method: 'POST', path: '/login', file: 'server.js', line: 1, login: 'public' },
];

test('codes, roles and payments join the chains', () => {
  const ids = (...rules) => report(...rules.map((r) => hit(r))).together.map((c) => c.id);
  assert.deepEqual(ids('code-no-limit', 'short-code'), ['guessed-codes']);
  assert.deepEqual(ids('password-change-no-check', 'csrf-off'), ['kept-account']);
  assert.deepEqual(ids('price-from-browser', 'paid-from-browser'), ['free-orders']);
  assert.deepEqual(ids('login-lasts-years', 'token-in-redirect'), ['lasting-login']);
  assert.deepEqual(ids('table-open-to-all', 'plain-text-password'), ['all-passwords']);
  assert.deepEqual(ids('short-code'), []);
});

test('an app that sends codes gets a test for wrong codes', () => {
  const ids = (code) => tryoutsFor(makeProject({ 'server.js': code })).map((t) => t.id);
  assert.ok(ids('app.post("/verify", (req, res) => check(user.loginOtp, req.body.code));').includes('wrong-codes'));
  assert.ok(ids('const verificationCode = makeCode();').includes('wrong-codes'));
  assert.ok(!ids('const statusCode = 200;\nconst zipCode = req.body.zip;').includes('wrong-codes'));
});

test('the things to try fit the app', () => {
  const found = tryoutsFor(shop);
  const ids = found.map((t) => t.id);
  for (const id of ['someone-elses', 'logged-out', 'odd-amounts', 'without-paying', 'code-twice', 'two-windows', 'odd-dates', 'no-mouse']) assert.ok(ids.includes(id), id);
  for (const id of ['phone-update', 'assistant', 'odd-files', 'reset-link', 'many-messages']) assert.ok(!ids.includes(id), id);
  assert.deepEqual(found[0].places.map((p) => p.address), ['GET /api/orders/:id', 'PUT /api/orders/:id']);
  assert.deepEqual(tryoutsFor(makeProject({ 'sum.js': 'export const sum = (a, b) => a + b;\n' })), [], 'a small library has no screens or accounts');
  assert.ok(tryoutsFor(null, { url: 'https://shop.example', pages: [] }).some((t) => t.id === 'large-letters'), 'a live site alone');
});

test('every thing to try says what to do and what should happen', () => {
  for (const t of TRYOUTS) assert.ok(t.title && t.steps.length && t.steps.every((s) => /[.%]$/.test(s)) && /\.$/.test(t.good) && t.part, t.id);
  assert.deepEqual([...new Set(TRYOUTS.map((t) => t.part))].length, 3);
  const order = TRYOUTS.map((t) => t.part);
  assert.deepEqual(order, [...new Set(order)].flatMap((p) => order.filter((o) => o === p)), 'things of one part stand together');
});

test('the text report lists them with the addresses they are about', () => {
  const text = toMarkdown(buildReport({ name: 'shop', project: shop, hits: [], runs }));
  assert.match(text, /## Try these yourself[\s\S]*Open something that belongs to someone else[\s\S]*This should happen: The second account gets an error every time\.[\s\S]*`GET \/api\/orders\/:id`[\s\S]*## Not tested/);
});
