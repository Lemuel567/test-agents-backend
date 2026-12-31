// The whole way: someone allows an AI model to read their app, and a stand-in for the service answers.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { strToU8 } from 'fflate';
import { startServer, tidyUp, wait } from './own-server.js';

const KEY = 'made-up-key-for-tests';
const SHOP = {
  'shop/package.json': strToU8('{"name":"shop","dependencies":{"express":"5.1.0"}}'),
  'shop/server.js': strToU8("const app = require('express')();\nconst db = require('./db');\nconst password = 'hunting4trees';\napp.get('/orders/:id', async (req, res) => {\n  res.json(await db.orders.findOne({ id: req.params.id }));\n});\ndb.connect('boss', password);\napp.listen(3000);\n"),
};
const FLAW = {
  file: 'server.js', line: '  res.json(await db.orders.findOne({ id: req.params.id }));', inside: 'GET /orders/:id', kind: 'access', title: 'Everyone can read every order',
  why: 'The address /orders/:id gives any order to anyone.', fix: 'Compare the owner of the order with the person who asks.', severity: 'high', certain: true,
};
const agree = (text) => ({ answers: [...text.matchAll(/^Claim (\d+):/gm)].map(([, n]) => ({ number: Number(n), verdict: 'true', reason: 'Nothing checks it', severity: 'high', same_as: 0 })) });
const usual = (text) => (/^Claim 1:/m.test(text) ? agree(text) : /who may do what/.test(text) ? { flaws: [FLAW] } : { flaws: [] });

// The stand-in. answer: gets the question and returns an object, a status, or a promise that never ends
const service = { asked: [], gone: 0, answer: usual, url: '' };
const standIn = http.createServer(async (req, res) => {
  let body = '';
  for await (const piece of req) body += piece;
  const question = JSON.parse(body);
  service.asked.push({ key: req.headers.authorization, model: question.model, text: question.messages[1].content });
  res.on('close', () => !res.writableEnded && service.gone++);
  const answer = await service.answer(question.messages[1].content);
  if (typeof answer === 'number') return res.writeHead(answer, { 'content-type': 'application/json' }).end('{"error":{"message":"No."}}');
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  return res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(answer) }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
});
before(async () => {
  await new Promise((resolve) => standIn.listen(0, '127.0.0.1', resolve));
  service.url = `http://127.0.0.1:${standIn.address().port}/v1`;
});
after(async () => {
  standIn.closeAllConnections();
  standIn.close();
  await tidyUp();
});
const start = (env, more) => {
  Object.assign(service, { asked: [], gone: 0, answer: usual });
  return startServer({ env: { AI_URL: service.url, AI_MODEL: 'some-model', AI_KEY: KEY, ...env }, ...more });
};
const allowed = 'name=Shop.zip&mayTest=1&withAi=1';
// The way it runs at a hosting company
const PUBLIC = { HOST: '0.0.0.0', OWNER_EMAIL: 'boss@example.com', LOCK_CHECKS: '1' };

test('with permission, an AI model reads the app, and the report says so', { timeout: 60_000 }, async () => {
  const server = await start();
  const me = server.person();
  await me.signUp();
  assert.deepEqual((await me.get('/auth/me')).body.settings.ai, { name: 'the AI model on this computer', place: 'computer', isGoogle: false, mayUse: true });
  const { body: { scan } } = await me.upload(SHOP, allowed);
  const done = await me.finished(scan.id);
  assert.deepEqual([done.status, done.withAi], ['done', true]);
  const { report } = (await me.get(`/scans/${scan.id}/report`)).body;
  const found = report.findings.find((f) => f.check === 'ai-reader');
  assert.deepEqual([found.title, found.certainty, found.severity, found.places[0].file, found.places[0].line], ['Everyone can read every order', 'potential', 'high', 'server.js', 5]);
  assert.match(report.coverage.find((c) => c.id === 'ai-reader').why, /some-model read all 2 files/);
  assert.equal(service.asked.length, 3);
  assert.ok(service.asked.every((a) => a.key === `Bearer ${KEY}` && a.model === 'some-model'));
  assert.ok(!JSON.stringify(service.asked).includes('hunting4trees'));
  assert.ok(!JSON.stringify(report).includes(KEY) && !JSON.stringify(report).includes('hunting4trees'));

  // The next time the model finds nothing by itself. What it found before is still looked at.
  service.asked = [];
  service.answer = (text) => (/^Claim 1:/m.test(text) ? agree(text) : { flaws: [] });
  const { body: { scan: again } } = await me.upload(SHOP, `${allowed}&previousId=${scan.id}`);
  await me.finished(again.id);
  const { report: second } = (await me.get(`/scans/${again.id}/report`)).body;
  assert.ok(second.comparison.remaining.some((f) => f.title === 'Everyone can read every order'));
  await server.stop();
});

test('without permission, nothing is sent', { timeout: 60_000 }, async () => {
  const server = await start();
  const me = server.person();
  await me.signUp();
  const { body: { scan } } = await me.upload(SHOP);
  const done = await me.finished(scan.id);
  const { report } = (await me.get(`/scans/${scan.id}/report`)).body;
  assert.deepEqual([done.withAi, service.asked.length, report.coverage.some((c) => c.id === 'ai-reader')], [false, 0, false]);
  await server.stop();
});

test('on a server for everyone, only the owner can use it until the owner opens it', { timeout: 60_000 }, async () => {
  const server = await start(PUBLIC);
  const [boss, guest] = [server.person(), server.person()];
  await boss.signUp('boss@example.com');
  await guest.signUp();
  const mayUse = async (who) => (await who.get('/auth/me')).body.settings.ai.mayUse;
  assert.deepEqual([await mayUse(boss), await mayUse(guest), await mayUse(server.person())], [true, false, false]);
  assert.equal((await guest.upload(SHOP, allowed)).status, 403);
  assert.equal((await guest.post('/scans', { github: 'https://github.com/owner/project', mayTest: true, withAi: true })).status, 403);
  assert.deepEqual([(await guest.get('/ai')).status, (await guest.post('/ai/test')).status], [403, 403]);
  assert.equal((await boss.upload(SHOP, allowed)).status, 201);
  await server.stop();

  const open = await start({ ...PUBLIC, AI_FOR: 'everyone' }, { maxRunning: 4 });
  const other = open.person();
  await other.signUp();
  for (let i = 0; i < 3; i++) {
    const { body: { scan } } = await other.upload(SHOP, allowed);
    await other.finished(scan.id);
  }
  const fourth = await other.upload(SHOP, allowed);
  assert.deepEqual([fourth.status, /3 of your apps today/.test(fourth.body.error)], [429, true]);
  assert.equal((await other.upload(SHOP)).status, 201);
  await open.stop();
});

test('when the key is wrong, the report is still made, and only the owner hears why', { timeout: 60_000 }, async () => {
  const server = await start({ ...PUBLIC, AI_FOR: 'everyone' });
  service.answer = () => 401;
  const say = async (who) => {
    const { body: { scan } } = await who.upload(SHOP, allowed);
    assert.equal((await who.finished(scan.id)).status, 'done');
    const { report } = (await who.get(`/scans/${scan.id}/report`)).body;
    assert.ok(report.findings.length);
    return report.coverage.find((c) => c.id === 'ai-reader');
  };
  const [boss, guest] = [server.person(), server.person()];
  await boss.signUp('boss@example.com');
  await guest.signUp();
  assert.deepEqual([(await say(boss)).status, (await say(boss)).why], ['failed', 'The AI model on this computer does not accept the key of this server. A new key can take a minute until it works. If it still fails then, copy it once more or make a new one.']);
  assert.match((await say(guest)).why, /not set up right/);
  const tried = (await boss.post('/ai/test')).body;
  assert.deepEqual([tried.ok, /does not accept the key/.test(tried.problem), tried.ai.last.ok], [false, true, false]);
  service.answer = () => ({ colour: 'blue' });
  assert.deepEqual([(await boss.post('/ai/test')).body.ok, (await boss.get('/ai')).body.ai.last.ok], [true, true]);
  assert.ok(!JSON.stringify((await boss.get('/ai')).body).includes(KEY));
  await server.stop();
});

test('the command line and the text report say what an AI model found', { timeout: 60_000 }, async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'sentinel-cli-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(path.join(folder, 'shop'));
  for (const [name, content] of Object.entries(SHOP)) await writeFile(path.join(folder, name), content);
  Object.assign(service, { asked: [], answer: usual });
  const check = (env, ...options) => promisify(execFile)(process.execPath, ['src/cli.js', path.join(folder, 'shop'), '--offline', ...options], {
    cwd: path.dirname(import.meta.dirname), env: { ...process.env, NODE_NO_WARNINGS: '1', NODE_TEST_CONTEXT: undefined, GEMINI_API_KEY: '', AI_KEY: '', AI_URL: '', AI_MODEL: '', ...env },
  });
  const mine = { AI_URL: service.url, AI_MODEL: 'some-model' };
  const { stdout } = await check(mine, '--ai', '--out', path.join(folder, 'report.md'));
  assert.match(stdout, /Everyone can read every order[^\n]*\n?[^\n]*found by AI/);
  const text = await readFile(path.join(folder, 'report.md'), 'utf8');
  assert.match(text, /Potential \(found by an AI model, so please check by hand\)/);
  assert.match(text, /With permission, an AI model read the code as well\./);
  assert.match(text, /An AI model looked at this too and agrees: Nothing checks it/);

  const asked = service.asked.length;
  assert.doesNotMatch((await check(mine)).stdout, /found by AI/);
  assert.equal(service.asked.length, asked);
  await assert.rejects(check({}, '--ai'), (err) => /No AI model is set up/.test(err.stderr + err.stdout));
  await assert.rejects(check({ GEMINI_API_KEY: KEY }, '--ai'), (err) => /do not go together/.test(err.stderr + err.stdout));
});

test('without an AI model, everything is as before', async () => {
  const server = await startServer();
  const me = server.person();
  await me.signUp();
  assert.equal((await me.get('/auth/me')).body.settings.ai, null);
  assert.equal((await me.get('/ai')).body.ai, null);
  assert.equal((await me.post('/ai/test')).status, 400);
  assert.equal((await me.upload(SHOP, allowed)).status, 403);
  await server.stop();
});

test('deleting a report ends the question that is still open', { timeout: 60_000 }, async () => {
  const server = await start();
  service.answer = () => new Promise(() => {});
  const me = server.person();
  await me.signUp();
  const { body: { scan } } = await me.upload(SHOP, allowed);
  for (let i = 0; i < 400 && !service.asked.length; i++) await wait(50);
  const { progress } = (await me.get(`/scans/${scan.id}`)).body.scan;
  assert.deepEqual([progress.step, progress.percent >= 56], ['An AI model is reading the app', true]);
  assert.equal((await me.ask('DELETE', `/scans/${scan.id}`)).status, 204);
  for (let i = 0; i < 100 && !service.gone; i++) await wait(20);
  assert.equal(service.gone, 1);
  await server.stop();
});

test('a model that never answers does not hold up the report for ever', { timeout: 60_000 }, async () => {
  const server = await start({ AI_MINUTES: '0', MAX_MINUTES: '1' });
  service.answer = () => new Promise(() => {});
  const me = server.person();
  await me.signUp();
  const { body: { scan } } = await me.upload(SHOP, allowed);
  const from = Date.now();
  for (let i = 0; i < 600; i++) {
    if (/done|failed/.test((await me.get(`/scans/${scan.id}`)).body.scan.status)) break;
    await wait(50);
  }
  const { report } = (await me.get(`/scans/${scan.id}/report`)).body;
  assert.ok(Date.now() - from < 50_000);
  assert.deepEqual([report.coverage.find((c) => c.id === 'ai-reader').why, report.findings.length > 0], ['The AI model took too long.', true]);
  await server.stop();
});
