// What an AI model gets to see of an app, and what becomes of its answers
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_CHECK, isAlike, isNamed, markOf, readFound, readJudged, rowOf } from '../src/ai/answers.js';
import { chooseFiles } from '../src/ai/choose.js';
import { clean } from '../src/ai/clean.js';
import { createQuestions } from '../src/ai/questions.js';
import { fairShare, readWithAi } from '../src/ai/reader.js';
import { AiProblem } from '../src/ai/service.js';
import { isCovered, isOneTopic, topicOf } from '../src/ai/topics.js';
import { buildReport } from '../src/engine/report.js';
import { RULES } from '../src/rules/index.js';
import { makeProject } from './helpers.js';

const SERVER = `const express = require('express');
const app = express();
const Order = require('./order');

app.get('/orders/:id', async (req, res) => {
  const order = await Order.findById(req.params.id);
  res.json(order);
});

app.delete('/orders/:id', async (req, res) => {
  await Order.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});
app.listen(3000);
`;
const ORDER = "const mongoose = require('mongoose');\nmodule.exports = mongoose.model('Order', { total: Number, owner: String });\n";
const flaw = (more) => ({
  file: 'server.js', line: '  const order = await Order.findById(req.params.id);', inside: 'GET /orders/:id', kind: 'access', title: 'Everyone can read every order',
  why: 'The address /orders/:id gives any order to anyone who knows its number.', fix: 'Ask for a login and compare the owner of the order with the person who asks.', severity: 'high', certain: true, ...more,
});
const texts = (file, options) => clean(file, options).map((r) => r.text).join('\n');
const fileOf = (path, text) => makeProject({ [path]: text }, { pkg: null }).byPath.get(path);

test('passwords, keys and data about people are not sent', () => {
  const shown = texts(fileOf('app.js', `const db = connect('mongodb://boss:hunting4trees@db.example.net/shop');
const secret = "hunting4trees";
const key = 'AKIA${'Q7ZP'.repeat(4)}';
mail('ama.mensah@school.edu.gh', 'Kofi.Boateng@school.edu.gh', 'ama.mensah@school.edu.gh', 'info@example.com');
call("+233 24 123 4567"); call('0241234567'); const max = 1000000000;`), { secrets: ['hunting4trees'], people: new Map() });
  for (const word of ['hunting4trees', 'Q7ZPQ7ZP', 'mensah', 'Boateng', 'school.edu', '123 4567', '0241234567']) assert.ok(!shown.includes(word), `${word} is still there:\n${shown}`);
  assert.match(shown, /mail\('person1@example\.com', 'person2@example\.com', 'person1@example\.com', 'info@example\.com'\)/);
  assert.match(shown, /max = 1000000000/);
});

test('rows of a table keep their form and lose their values', () => {
  const shown = texts(fileOf('data.sql', `CREATE TABLE users (id INT, name VARCHAR(50), age INT);
INSERT INTO users (id, name, age) VALUES
(1, 'Ama Mensah', 21),
(2, 'Kofi O''Brien', 22);
CREATE TABLE votes (id INT);`), {});
  assert.doesNotMatch(shown, /Mensah|Kofi|Brien|21|22/);
  assert.match(shown, /INSERT INTO users \(id, name, age\) VALUES/);
  assert.match(shown, /CREATE TABLE votes/);
});

test('what only takes up room is left out, and every row keeps the number of its line', () => {
  const rows = clean(fileOf('page.php', `<?php\n\n/*\n|--------------------\n| Login\n*/\n?>\n<style>\nbody { color: red; }\n.a { margin: 0; }\n</style><p>Hi</p>\n<div class="flex items-center justify-between rounded-lg px-4">\n<svg><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z"/></svg>\n`));
  const shown = rows.map((r) => r.text).join('\n');
  assert.doesNotMatch(shown, /color: red|margin|-----|items-center|6\.48/);
  assert.deepEqual([rows.find((r) => /Login/.test(r.text)).line, rows.find((r) => /<p>Hi/.test(r.text)).line, rows.find((r) => /<div>/.test(r.text)).line], [5, 11, 12]);
});

test('a long list of entries is cut, and a long program is not', () => {
  const list = `const QUESTIONS = [\n${Array.from({ length: 90 }, (_, i) => `  { question: 'What is ${i} + 1?', answer: ${i + 1}, level: "easy" },`).join('\n')}\n];\nexport const pick = () => QUESTIONS[0];`;
  const shown = clean(fileOf('questions.js', list));
  assert.ok(shown.length < 20);
  assert.match(shown.map((r) => r.text).join('\n'), /more lines like these[\s\S]*export const pick/);
  const program = Array.from({ length: 90 }, (_, i) => `save(${i});`).join('\n');
  assert.equal(clean(fileOf('run.js', program)).length, 90);
});

test('the most telling files are read, and tests, libraries and settings with secrets are not', () => {
  const project = makeProject({
    'README.md': '# Shop\n', '.env': 'KEY=abc', '.env.example': 'KEY=', 'src/server.js': SERVER, 'src/order.js': ORDER, 'src/style.css': 'a{}', 'src/server.test.js': 'test()', 'vite.config.js': 'export default {}',
    'src/components/ui/button.jsx': 'export const Button = () => <button />;', 'data/people.json': '[]',
  });
  const { parts, read, all } = chooseFiles([project], { room: 100_000, most: 2 });
  assert.deepEqual(parts.map((p) => p.map((c) => c.file.path)), [['README.md', '.env.example', 'package.json', 'src/order.js', 'src/server.js']]);
  assert.deepEqual([read, all], [5, 7]);
});

test('a large app is read in parts, each with the files that say who is logged in', () => {
  const page = (i) => `export function Page${i}() {\n${Array.from({ length: 80 }, (_, n) => `  show(${i}, ${n});`).join('\n')}\n}`;
  const project = makeProject({ 'middleware/auth.js': 'export const isLoggedIn = (req) => req.session.user;', ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`pages/p${i}.js`, page(i)])) });
  const { parts, read, all } = chooseFiles([project], { room: 15_000, most: 2 });
  assert.equal(parts.length, 2);
  for (const part of parts) {
    assert.ok(part.some((c) => c.file.path === 'middleware/auth.js'));
    assert.ok(part.reduce((n, c) => n + c.size, 0) <= 15_000);
  }
  assert.ok(read < all);
});

test('parts are about equally large, and a little too much still goes into one', () => {
  const file = (i) => [`pages/p${i}.js`, `export function show${i}() {\n${Array.from({ length: 40 }, (_, n) => `  show(${i}, ${n});`).join('\n')}\n}`];
  const sizes = (count, room) => chooseFiles([makeProject(Object.fromEntries(Array.from({ length: count }, (_, i) => file(i))))], { room, most: 3 }).parts.map((part) => part.reduce((n, c) => n + c.size, 0));
  const [whole] = sizes(12, 100_000);
  assert.equal(sizes(12, Math.round(whole / 1.1)).length, 1);
  const two = sizes(12, Math.round(whole / 1.3));
  assert.equal(two.length, 2);
  assert.ok(Math.min(...two) > whole * 0.4, String(two));
});

test('the code comes first and is the same in every question about it', () => {
  const [part] = chooseFiles([makeProject({ 'server.js': SERVER })], { room: 50_000, most: 1 }).parts;
  const { searches, judge, word } = createQuestions(part, { isWhole: true });
  const questions = [...searches.map((s) => s(['server.js: No limit'])), judge([{ number: 1, file: 'server.js', line: 'x', title: 'A', why: 'B.' }])];
  const end = questions[0].text.indexOf('END OF THE CODE');
  assert.ok(end > 0);
  for (const q of questions) assert.equal(q.text.slice(0, end), questions[0].text.slice(0, end));
  assert.match(word, /^[0-9a-f]{10}$/);
  assert.notEqual(createQuestions(part).word, word);
  assert.match(questions[0].text, /Already found:\n- server\.js: No limit/);
});

const partOf = (files) => chooseFiles([makeProject(files)], { room: 100_000, most: 1 }).parts[0];
test('a flaw only counts when its line stands in the app', () => {
  const part = partOf({ 'server.js': SERVER, 'src/order.js': ORDER });
  const { claims, lost } = readFound({ flaws: [
    flaw(), flaw({ kind: 'input', file: './server.js', line: 'const order=await Order.findById( req.params.id )', title: 'The number of the order is not checked' }), flaw({ file: 'order.js', line: "module.exports = mongoose.model('Order', { total: Number, owner: String });", kind: 'data-lost', severity: 'terrible' }),
    flaw({ line: 'if (user.isAdmin) return next();' }), flaw({ file: 'missing.js' }), flaw({ kind: 'magic' }), flaw({ line: '});' }), flaw({ why: '' }), flaw(), null, 'text',
  ] }, part);
  assert.deepEqual(claims.map((c) => [c.file.path, c.row.line, c.kind, c.severity]), [['server.js', 6, 'access', 'high'], ['server.js', 6, 'input', 'high'], ['src/order.js', 2, 'data-lost', 'medium']]);
  assert.equal(lost, 7);
  for (const answer of [null, {}, { flaws: 'none' }, { flaws: {} }]) assert.deepEqual(readFound(answer, part), { claims: [], lost: 0 });
});

test('the same line in two functions is told apart by the name of the function', () => {
  const rows = ['function readOne() {', '  const a = await find(id);', '}', 'async function removeOne() {', '  const a = await find(id);', '}'].map((text, i) => ({ text, line: i + 1 }));
  assert.equal(rowOf('const a = await find(id);', 'removeOne', rows).line, 5);
  assert.equal(rowOf('const a = await find(id);', 'function readOne', rows).line, 2);
  assert.equal(rowOf('const a = await find(id);', '', rows).line, 2);
  assert.equal(rowOf('\n}\nconst a = await find(id);\n', 'removeOne', rows).line, 5);
  // Several lines at once: the one that the answer talks about
  const php = ["<?php", "session_start();", "$db = new mysqli('localhost', 'app', $password, 'school');", "function check_csrf(){ if (!hash_equals($_SESSION['csrf'], $_POST['csrf'])) die('No.'); }"].map((text, i) => ({ line: i + 1, text }));
  const all = php.map((r) => r.text).join('\n');
  assert.equal(rowOf(all, '', php, 'The session cookie can be read by scripts. The session starts without its protections.').line, 2);
  assert.equal(rowOf(all, '', php, 'When the database cannot be reached, the page stays empty. Nobody checks the new mysqli connection.').line, 3);
  assert.equal(rowOf(all, '', php).line, 4);
  assert.equal(rowOf('} // ;', '', rows), null);
});

test('texts of the model are plain, short and lead nowhere', () => {
  const part = partOf({ 'server.js': `${SERVER}// See https://shop.example/help\n` });
  const { claims: [c] } = readFound({ flaws: [flaw({ title: 'Everyone\ncan read\u202E every order.', why: `Look at https://evil.example/login or https://shop.example/help. ${'It goes on. '.repeat(100)}`, fix: 'Ask for a login', severity: 'critical' })] }, part);
  assert.equal(c.title, 'Everyone can read every order');
  assert.match(c.why, /^Look at an address or https:\/\/shop\.example\/help\. It goes on\./);
  assert.ok(c.why.length <= 600 && c.why.endsWith('.'));
  assert.deepEqual([c.fix, c.severity], ['Ask for a login.', 'medium']);
});

test('the second look is only believed about claims that exist', () => {
  const judged = readJudged({ answers: [
    { number: 2, verdict: 'false', reason: 'It is checked before', severity: 'low', same_as: 0 }, { number: 9, verdict: 'true' }, { number: 1, verdict: 'maybe' }, { number: 3, verdict: 'true', reason: '', severity: '', same_as: 2 }, { number: 4, verdict: 'true', same_as: 7 }, null,
  ] }, [1, 2, 3, 4], partOf({ 'server.js': SERVER }));
  assert.deepEqual([...judged], [
    [2, { verdict: 'false', reason: 'It is checked before.', severity: 'low', sameAs: null }], [3, { verdict: 'true', reason: '', severity: null, sameAs: 2 }], [4, { verdict: 'true', reason: '', severity: null, sameAs: null }],
  ]);
});

// answers: what the model says to the first, second and third question of each part
const read = (project, answers, more = {}) => {
  const asked = [];
  return readWithAi({
    project, site: null, hits: [], room: 100_000, most: 2, ...more,
    ask: async (question) => {
      asked.push(question);
      const next = answers[asked.length - 1];
      if (next instanceof Error) throw next;
      return { answer: typeof next === 'function' ? next(question) : next ?? { flaws: [] }, model: 'some-model' };
    },
  }).then((result) => ({ ...result, asked }));
};
const own = (more) => ({ rule: 'no-login-check', check: 'api', file: 'server.js', line: 10, certainty: 'likely', ...more });
const yes = (...numbers) => ({ answers: numbers.map((number) => ({ number, verdict: 'true', reason: 'Nothing checks it.', severity: 'high', same_as: 0 })) });

test('a flaw that the second look confirms is likely, and all others are to be checked by hand', async () => {
  const project = makeProject({ 'server.js': SERVER });
  const second = flaw({ line: '  await Order.findByIdAndDelete(req.params.id);', title: 'Everyone can delete every order' });
  const slow = flaw({ line: "app.listen(3000);", kind: 'slow', title: 'It gets slow with many orders', severity: 'high' });
  const wrong = flaw({ line: "const app = express();", kind: 'setup', title: 'The app does not start' });
  const { hits, run, asked } = await read(project, [{ flaws: [flaw(), second] }, { flaws: [slow, wrong] }, { answers: [...yes(1).answers, { number: 2, verdict: 'unclear', reason: '', severity: 'high', same_as: 0 }, { number: 4, verdict: 'false', reason: 'It starts.', severity: 'low', same_as: 0 }] }]);
  assert.deepEqual(hits.map((h) => [h.rule, h.line, h.certainty, h.severity]), [['by-ai-access', 6, 'likely', 'high'], ['by-ai-access', 11, 'potential', 'high'], ['by-ai-slow', 14, 'potential', 'medium']]);
  assert.deepEqual([run.status, run.why, asked.length], ['checked', 'The AI model some-model read all 2 files.', 3]);
  assert.match(asked[1].text, /Already found:[\s\S]*server\.js: Everyone can delete every order/);
  assert.match(asked[2].text, /Claim 4: The app does not start/);
});

test('two claims about the same flaw become one', async () => {
  const twice = flaw({ line: '  res.json(order);', kind: 'private-data', title: 'Orders of others are shown' });
  const { hits } = await read(makeProject({ 'server.js': SERVER }), [{ flaws: [flaw(), twice] }, undefined, { answers: [...yes(1).answers, { ...yes(2).answers[0], same_as: 1 }] }]);
  assert.deepEqual(hits.map((h) => h.title), ['Everyone can read every order']);
  const { hits: other } = await read(makeProject({ 'server.js': SERVER }), [{ flaws: [flaw(), twice] }, undefined, { answers: [{ number: 1, verdict: 'false', reason: '', severity: 'low', same_as: 0 }, { ...yes(2).answers[0], same_as: 1 }] }]);
  assert.deepEqual(other.map((h) => h.title), ['Orders of others are shown']);
});

test('two names mean the same flaw when they share most of what they say', () => {
  const same = [
    ['No password reset mechanism', 'Password reset functionality missing'], ['Session cookie lacks security flags', 'Session cookie not configured with security flags'],
    ['No check for existing unfinished exam attempt', 'No check for unfinished exam attempts'], ['Hard‑coded secret key', 'Hard-coded secret key in app.py'],
  ];
  const different = [
    ['No login attempt lockout', 'No password reset mechanism', 'def login():'], ['No server-side time limit on exam submit', 'No rate limiting on exam submission', 'def submit_exam():'],
    ['Everyone can read every order', 'Everyone can delete every order'], ['The login has no limit', 'The login tells which names exist', 'def login():'], ['No CSRF protection on the login', 'No account deletion', 'def login():'],
  ];
  for (const [a, b, line] of same) assert.equal(isAlike(a, b, line), true, a);
  for (const [a, b, line] of different) assert.equal(isAlike(a, b, line), false, a);
  assert.equal(isAlike('Cookies of the session are open to scripts', 'The session cookie is open to every script'), true);
  assert.deepEqual([isNamed('Debug mode enabled in production', RULES['debug-mode-on'].title), isNamed('Hard‑coded secret key', RULES['hardcoded-secret'].title), isNamed('No way to get a new password', RULES['login-no-rate-limit'].title)], [true, true, false]);
  assert.deepEqual([isAlike('', 'No limit'), isAlike('Missing check', 'No limit'), isAlike('login', 'No limit', 'def login():')], [null, null, null]);
});

const LOGIN = `${SERVER}app.post('/login', async (req, res) => {
  const user = await User.findOne({ name: req.body.name });
  if (user && user.password === req.body.password) return res.json({ token: sign(user) });
  res.status(401).json({ error: 'Wrong name or password' });
});
`;
const atLogin = (more) => flaw({ line: "app.post('/login', async (req, res) => {", inside: 'POST /login', kind: 'login', title: 'Passwords can be guessed without a limit', ...more });
const noReset = atLogin({ title: 'There is no way to get a new password', severity: 'medium' });

test('two different flaws at the same line both count, and each has its own name', async () => {
  const project = makeProject({ 'server.js': LOGIN });
  const again = atLogin({ kind: 'access', title: 'Password guessing without any limit' });
  const { hits, asked } = await read(project, [{ flaws: [atLogin(), noReset] }, { flaws: [again] }, yes(1, 2)]);
  const mark = markOf('server.js', "app.post('/login', async (req, res) => {");
  assert.deepEqual(hits.map((h) => [h.title, h.rule, h.line, h.certainty, h.group]), [
    ['Passwords can be guessed without a limit', 'by-ai-login', 15, 'likely', mark], ['There is no way to get a new password', 'by-ai-login', 15, 'likely', `${mark}~2`],
  ]);
  assert.equal(asked[2].text.match(/^Claim \d/gm).length, 2);
  const report = buildReport({ project, site: null, hits, runs: [], notes: [], target: 'shop.zip', durationMs: 1 });
  assert.deepEqual(report.findings.filter((f) => f.check === AI_CHECK).map((f) => [f.title, f.places.length]), [['Passwords can be guessed without a limit', 1], ['There is no way to get a new password', 1]]);

  // In the next check, each keeps its name, also when they come in another order or one of them is not noticed again.
  const earlier = report.findings.filter((f) => f.check === AI_CHECK);
  const names = (found) => Object.fromEntries(found.map((h) => [h.title, h.group]));
  const { hits: turned } = await read(project, [{ flaws: [noReset, atLogin()] }, undefined, yes(1, 2)], { earlier });
  assert.deepEqual(names(turned), names(hits));
  const { hits: half } = await read(project, [{ flaws: [noReset] }, undefined, yes(1, 2)], { earlier });
  assert.deepEqual(names(half), names(hits));
  const { hits: more } = await read(project, [{ flaws: [atLogin({ title: 'The token never ends' }), noReset] }, undefined, yes(1, 2, 3)], { earlier: earlier.slice(1) });
  assert.deepEqual(names(more), { 'The token never ends': mark, 'There is no way to get a new password': `${mark}~2` });
});

test('what the first search found is not taken again from the second one, also at another line', async () => {
  const at = (line, title) => flaw({ line, title, kind: 'data-lost' });
  const { asked } = await read(makeProject({ 'server.js': SERVER }), [
    { flaws: [at("const app = express();", 'Links between tables are not enforced'), at("app.listen(3000);", 'Links between tables are not enforced'), at("  res.json({ ok: true });", 'Everyone can delete every order')] },
    { flaws: [at("const express = require('express');", 'Links between the tables are not enforced'), at("  res.json(order);", 'The delete button of an order does nothing')] }, yes(1),
  ]);
  assert.deepEqual([...asked[2].text.matchAll(/^Claim \d+: ([^.]+)/gm)].map((m) => m[1]), ['Links between tables are not enforced', 'Links between tables are not enforced', 'Everyone can delete every order', 'The delete button of an order does nothing']);
});

test('what SENTINEL already found at a line is not asked about twice', async () => {
  const hits = [own({ rule: 'no-login-check', line: 6 })];
  const title = 'No check of the login before the data is read';
  const { asked } = await read(makeProject({ 'server.js': SERVER }), [{ flaws: [flaw(), flaw({ kind: 'login', title: RULES['no-login-check'].title }), flaw({ title, line: "app.listen(3000);" })] }, undefined, yes(1)], { hits });
  assert.deepEqual([...asked[2].text.matchAll(/^Claim \d+: ([^.]+)/gm)].map((m) => m[1]), [RULES['no-login-check'].title, 'Everyone can read every order', title]);
});

test("a second opinion changes how sure SENTINEL is by one step, and never hides anything", async () => {
  const hits = [own(), own({ rule: 'sql-injection', line: 6, certainty: 'potential' }), own({ rule: 'login-no-rate-limit', line: 5, certainty: 'potential' }), own({ rule: 'image-no-alt', line: 1 })];
  const { hits: after, asked } = await read(makeProject({ 'server.js': SERVER }), [undefined, undefined, (q) => ({ answers: [...q.text.matchAll(/^Claim (\d+): (.*)/gm)].map(([, n, claim]) => ({ number: Number(n), verdict: /database query/.test(claim) ? 'true' : /password guessing/.test(claim) ? 'unclear' : 'false', reason: 'A reason', severity: 'high', same_as: 0 })) })], { hits });
  assert.deepEqual(after.map((h) => [h.rule, h.certainty]), [['no-login-check', 'potential'], ['sql-injection', 'likely'], ['login-no-rate-limit', 'potential'], ['image-no-alt', 'likely']]);
  assert.deepEqual(after.map((h) => h.second), [{ agrees: false, reason: 'A reason.' }, { agrees: true, reason: 'A reason.' }, undefined, undefined]);
  assert.equal(asked.length, 3);
});

test('what was found the last time is looked at again while its line is there', async () => {
  const before = (line, more) => ({ check: AI_CHECK, key: `by-ai-access#${markOf('server.js', line)}`, title: 'Everyone can read every order', why: 'It is open.', fix: 'Ask for a login.', severity: 'high', places: [{ file: 'server.js' }], ...more });
  const project = makeProject({ 'server.js': `// A new first line\n${SERVER}` });
  const { hits, asked } = await read(project, [undefined, undefined, yes(1)], { earlier: [before('  const order = await Order.findById(req.params.id);'), before('  removed();')] });
  assert.deepEqual(hits.map((h) => [h.line, h.certainty, h.group]), [[7, 'likely', markOf('server.js', 'const order = await Order.findById(req.params.id);')]]);
  assert.equal((asked[2].text.match(/^Claim \d/gm) ?? []).length, 1);
});

test('a problem with the model never costs the rest of the report', async () => {
  const hits = [own()];
  const project = makeProject({ 'server.js': SERVER });
  const none = await read(project, [new AiProblem('used-up', 'The free limit is used up.')], { hits });
  assert.deepEqual([none.hits, none.run.status, none.asked.length], [hits, 'failed', 1]);
  assert.match(none.notes[0], /No AI model read this app: The free limit is used up\./);
  const half = await read(project, [{ flaws: [flaw()] }, new AiProblem('used-up', 'The free limit is used up.')], { hits });
  assert.deepEqual([half.hits.length, half.hits[1].certainty, half.run.status, half.asked.length], [2, 'potential', 'partial', 2]);
  const found = [flaw(), flaw({ line: '  res.json(order);', title: 'The answer holds too much', severity: 'low' }), flaw({ line: 'app.listen(3000);', title: 'The port may be taken', certain: false })];
  const unchecked = await read(project, [{ flaws: found }, undefined, new AiProblem('used-up', 'The free limit is used up.')]);
  assert.deepEqual(unchecked.hits.map((h) => [h.title, h.certainty, h.note]), [['Everyone can read every order', 'potential', 'The AI model did not check this a second time']]);
  assert.deepEqual((await read(project, [{ flaws: found }, undefined, yes(1, 2, 3)])).hits.map((h) => [h.certainty, h.note]), [['likely', undefined], ['likely', undefined], ['potential', undefined]]);
  const broken = await read(project, [new AiProblem('broken', 'No good answer.'), { flaws: [flaw()] }, yes(1, 2)], { hits });
  assert.deepEqual([broken.hits.at(-1).certainty, broken.run.status, broken.run.why], ['likely', 'partial', 'The AI model some-model did not finish. No good answer.']);
  const slow = await read(project, [new AiProblem('slow', 'The AI model took too long.'), { flaws: [flaw()] }, yes(1, 2)], { hits });
  assert.deepEqual([slow.hits.length, slow.run.why, slow.asked.length], [2, 'The AI model some-model did not finish. It took too long.', 3]);
  const late = await read(project, [], { hits, end: Date.now() + 5000 });
  assert.deepEqual([late.run.status, late.asked.length], ['failed', 0]);
  const empty = await read(makeProject({ 'a.css': 'a{}' }, { pkg: null }), []);
  assert.equal(empty.run.status, 'not-applicable');
  const crashed = await read(project, [], { hits, skip: [{ id: AI_CHECK, why: 'It crashed.' }] });
  assert.deepEqual([crashed.run.status, crashed.run.why, crashed.asked.length], ['failed', 'It crashed.', 0]);
});

test('no question can use up all of the time', async () => {
  const minutes = (left, questions) => fairShare(left * 60_000, questions) / 60_000;
  assert.deepEqual([minutes(60, 3), minutes(60, 6), minutes(20, 1), minutes(12, 9), minutes(3, 9), fairShare(Infinity, 3)], [40, 20, 20, 4, 3, Infinity]);
  for (const more of [0, 1, 2]) {
    const { run, asked } = await read(makeProject({ 'server.js': SERVER }), [{ flaws: [flaw()] }, undefined, yes(1)], { end: Date.now() + 60 * 60_000 + more });
    assert.deepEqual([run.status, asked.length], ['checked', 3]);
  }
});

test('a small model is asked to think briefly', async () => {
  const project = makeProject({ 'server.js': SERVER });
  const { asked } = await read(project, [{ flaws: [flaw()] }, undefined, yes(1)], { isBrief: true });
  assert.deepEqual(asked.map((q) => /\n\nThink briefly\. [^\n]+\n\nAnswer only with JSON/.test(q.text)), [true, true, true]);
  const { asked: large } = await read(project, [{ flaws: [flaw()] }, undefined, yes(1)]);
  assert.ok(!large.some((q) => /Think briefly/.test(q.text)));
});

test('what a small model finds is always to be checked by hand', async () => {
  const project = makeProject({ 'server.js': SERVER });
  const certainty = async (more) => (await read(project, [{ flaws: [flaw()] }, undefined, yes(1)], more)).hits.map((h) => h.certainty);
  assert.deepEqual([await certainty({ isBrief: true }), await certainty({})], [['potential'], ['likely']]);
});

test('a topic holds what means the same flaw, and nothing else', () => {
  const same = {
    'csrf-off': ['Missing CSRF protection on login form', 'No CSRF token in the delete form', 'Forged requests can change the profile'],
    'login-no-rate-limit': ['No login attempt lockout', 'Passwords can be guessed without a limit', 'No rate limiting on the login', 'Sign-in has no brute-force protection'],
    'no-password-reset': ['No password reset mechanism', 'Password reset functionality missing', 'There is no way to get a new password', 'People who forgot their password cannot get back in'],
    'no-account-deletion': ['No account deletion endpoint', 'People cannot delete their own account'],
    'email-not-verified': ['Email addresses are never verified', 'No confirmation that an email belongs to the person'],
    'weak-login-cookie': ['Session cookie lacks security flags', 'Session cookie not configured as Secure or HttpOnly'],
    'debug-mode-on': ['Debug mode enabled in production'],
    'time-limit-in-browser': ['No server-side time limit enforcement on exam submit', 'The exam timer runs only in the browser', 'Answers are accepted after the deadline'],
    'no-password-rule': ['No password complexity enforcement beyond length', 'Weak passwords are accepted'],
    'login-reveals-users': ['The login tells which names exist', 'User enumeration at the login'],
    'hardcoded-secret': ['Hard‑coded secret key', 'Default admin password in the seed file'],
    'sql-injection': ['SQL injection in the search', 'The query is built by joining strings'],
    'xss-from-input': ['Unescaped comments are shown – XSS risk'],
    'race-on-balance': ['Stock race condition', 'No stock check at checkout', 'Two people can book the last seat at the same time'],
    'error-details-leak': ['Database errors are shown with internal details'],
  };
  for (const [rule, titles] of Object.entries(same)) for (const title of titles) assert.ok(topicOf(title)?.rules.includes(rule), `${rule}: ${title} → ${topicOf(title)?.rules[0]}`);
  for (const title of [
    'No rate limiting on exam submission', 'No email format validation', 'Everyone can read every order', 'A new exam can be started while another is unfinished', 'Password reset tokens never expire', 'Reset codes can be guessed without a limit',
    'No check who deletes an account', 'Anyone can delete the accounts of others', 'Deleting an account leaves its posts behind', 'The old password is not asked for when it is changed', 'Order confirmation emails are never sent', 'The trace of an order is lost',
    'The timer keeps running on the next page', 'Debug output fills the log', 'No message when the login fails', 'The cookie banner cannot be closed', 'Login time is shown in the wrong time zone', 'The error message stays after a new try',
  ]) assert.equal(topicOf(title), null, `${title} → ${topicOf(title)?.rules[0]}`);
  const at = (title, line, file = 'a.js') => ({ title, file, line });
  const hits = [{ rule: 'login-no-rate-limit', file: 'login.js', line: 3 }, { rule: 'sql-injection', file: 'a.js', line: 20 }];
  assert.deepEqual([isCovered('No login attempt lockout', at('', 90), hits), isCovered('SQL injection in the search', at('', 25), hits), isCovered('SQL injection in the search', at('', 90), hits), isCovered('SQL injection in the search', at('', 25, 'b.js'), hits)], [true, true, false, false]);
  assert.deepEqual([isOneTopic('No CSRF token', 'Forged requests are possible'), isOneTopic('XSS in the name', 'XSS in the comment'), isOneTopic('Debug mode is on', 'No CSRF token'), isOneTopic('A', 'A')], [true, false, false, false]);
});

test('what SENTINEL found itself is not reported again by the model, whatever words and line it chooses', async () => {
  const project = makeProject({ 'server.js': LOGIN, 'pages/login.html': '<form method="post" action="/login"><input name="name"></form>\n' });
  const hits = [own({ rule: 'login-no-rate-limit', line: 15 })];
  const lockout = flaw({ line: 'app.listen(3000);', kind: 'login', title: 'No login attempt lockout' });
  const { asked } = await read(project, [{ flaws: [lockout, noReset] }, { flaws: [atLogin({ title: 'Brute-force of passwords is not prevented' })] }, yes(1, 2)], { hits });
  assert.deepEqual([...asked[2].text.matchAll(/^Claim \d+: ([^.]+)/gm)].map((m) => m[1]), [RULES['login-no-rate-limit'].title, 'There is no way to get a new password']);
  // Without that finding, it counts once.
  const { hits: found } = await read(project, [{ flaws: [lockout, noReset] }, { flaws: [atLogin({ title: 'Brute-force of passwords is not prevented' })] }, yes(1, 2, 3)]);
  assert.deepEqual(found.map((h) => h.title), ['No login attempt lockout', 'There is no way to get a new password']);
});

test('of several claims about one thing in the whole app, the worst one counts, and it keeps its name', async () => {
  const project = makeProject({ 'server.js': LOGIN, 'pages/login.html': '<form method="post" action="/login"><input name="name"></form>\n', 'pages/join.html': '<form method="post" action="/join"><input name="name"></form>\n' });
  const forged = (more) => flaw({ kind: 'input', severity: 'medium', ...more });
  const pages = [forged({ file: 'pages/login.html', line: '<form method="post" action="/login"><input name="name"></form>', title: 'Missing CSRF protection on login form' }), forged({ file: 'pages/join.html', line: '<form method="post" action="/join"><input name="name"></form>', title: 'Missing CSRF protection on the sign-up' })];
  const { hits } = await read(project, [{ flaws: [...pages, forged({ line: 'app.listen(3000);', title: 'No CSRF protection at all', severity: 'high' })] }, undefined, yes(1, 2, 3)]);
  assert.deepEqual(hits.map((h) => [h.title, h.file, h.severity]), [['No CSRF protection at all', 'server.js', 'high']]);
  const { findings: earlier } = buildReport({ project, site: null, hits, runs: [], notes: [], target: 'shop.zip', durationMs: 1 });
  // When the second look refuses one of them, the others still count.
  const but = (number) => ({ answers: yes(1, 2, 3).answers.map((a) => (a.number === number ? { ...a, verdict: 'false' } : a)) });
  assert.deepEqual((await read(project, [{ flaws: pages }, undefined, but(1)])).hits.map((h) => h.title), ['Missing CSRF protection on the sign-up']);
  const { hits: again } = await read(project, [{ flaws: pages }, undefined, yes(1, 2)], { earlier });
  assert.deepEqual(again.map((h) => [h.title, h.file, h.group]), [['Missing CSRF protection on login form', 'server.js', hits[0].group]]);
  // Now SENTINEL finds it by itself. Then the model's finding from the last time is not needed any more.
  assert.deepEqual((await read(project, [undefined, undefined, yes(1)], { earlier, hits: [own({ rule: 'csrf-off', line: 2 })] })).hits.map((h) => h.rule), ['csrf-off']);
});

test('a claim about what SENTINEL has hidden is not about the app', () => {
  const part = partOf({ 'server.js': SERVER });
  const line = "app.listen(3000);";
  const { claims, lost } = readFound({ flaws: [flaw({ line, kind: 'breaks', title: 'The header has a wrong name', why: 'The code sends a header named "•••• (hidden)", which nobody knows.' }), flaw({ line, kind: 'secret', title: 'The password of the database is in the code', why: 'It stands there as "•••• (hidden)".' })] }, part);
  assert.deepEqual([claims.map((c) => c.kind), lost], [['secret'], 1]);
});

test('an empty line before <?php can be seen by the model', () => {
  const rows = (text) => clean(fileOf('login.php', text)).map((r) => [r.line, r.text]);
  assert.deepEqual(rows('\r\n<?php\r\nsession_start();\r\n'), [[1, '(This file begins with an empty line, before <?php)'], [2, '<?php'], [3, 'session_start();']]);
  assert.deepEqual(rows('<?php\n\nsession_start();\n'), [[1, '<?php'], [3, 'session_start();']]);
});

test('when somebody stops the check, the reader stops as well', async () => {
  const over = new AbortController();
  over.abort(new Error('Stopped'));
  await assert.rejects(read(makeProject({ 'server.js': SERVER }), [], { signal: over.signal }), /Stopped/);
});

test('in the report, a flaw found by AI has its own words, its place and its kind', async () => {
  const project = makeProject({ 'server.js': SERVER });
  const { hits, run } = await read(project, [{ flaws: [flaw()] }, undefined, yes(1)]);
  const report = buildReport({ name: 'Shop', project, hits, runs: [run] });
  const [f] = report.findings;
  assert.deepEqual([f.title, f.severity, f.certainty, f.field, f.cwe, f.check, f.places[0].file, f.places[0].line], ['Everyone can read every order', 'high', 'likely', 'security', 'CWE-862', AI_CHECK, 'server.js', 6]);
  assert.match(f.fix, /Ask for a login/);
  assert.match(f.places[0].code.lines.join('\n'), /findById/);
  assert.equal(report.coverage[0].why, run.why);
  // Without the main check of a field, reading by a model alone gives no score.
  assert.equal(report.fields.find((x) => x.id === 'security').score, null);
});
