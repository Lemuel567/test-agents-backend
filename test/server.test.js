import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { readConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { kindOf } from '../src/engine/learn.js';
import { createQueue } from '../src/queue.js';
import { APP, dir, newDatabase, PASSWORD, startServer, tidyUp, wait, worker } from './own-server.js';

let main;
before(async () => {
  main = await startServer({ signUpsPerHour: 1000 });
});
after(async () => {
  await main.stop();
  await tidyUp();
});

test('sign up, sign out and sign in again', async () => {
  const p = main.person();
  assert.equal((await p.get('/auth/me')).body.user, null);
  assert.equal((await p.get('/scans')).status, 401);
  const { email, answer } = await p.signUp();
  assert.match(answer.set, /^sentinel_session=[\w-]{43}; Max-Age=2592000; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Strict$/);
  assert.equal((await p.get('/auth/me')).body.user.email, email);
  assert.equal((await p.post('/auth/logout')).status, 204);
  assert.equal((await p.get('/auth/me')).body.user, null);
  assert.equal((await p.post('/auth/login', { email: email.toUpperCase(), password: PASSWORD })).status, 200);
  assert.equal((await p.get('/scans')).status, 200);
});

test('a session that was ended cannot be used again', async () => {
  const p = main.person();
  const { answer } = await p.signUp();
  const old = answer.set.split(';')[0];
  await p.post('/auth/logout');
  assert.equal((await fetch(`${main.base}/api/scans`, { headers: { cookie: old } })).status, 401);
});

test('someone can change the password, and every other browser is signed out', async () => {
  const [computer, phone] = [main.person(), main.person()];
  const { email } = await computer.signUp();
  assert.equal((await phone.post('/auth/login', { email, password: PASSWORD })).status, 200);
  const change = (who, password, newPassword) => who.ask('PUT', '/auth/me/password', { password, newPassword });
  const [next, stored] = ['four green lanterns', (await main.db.userByEmail(email)).password];

  for (const [password, newPassword, status, message] of [
    ['wrong password', next, 403, /The password is not right/], [undefined, next, 403, /not right/], [{ $ne: 1 }, next, 403, /not right/],
    [PASSWORD, 'short', 400, /at least 10/], [PASSWORD, undefined, 400, /at least 10/], [PASSWORD, 'password123', 400, /too easy/], [PASSWORD, email, 400, /./],
    [PASSWORD, PASSWORD, 400, /that you have now/],
  ]) {
    const { status: got, body } = await change(computer, password, newPassword);
    assert.equal(got, status, JSON.stringify([password, newPassword, body]));
    assert.match(body.error, message);
  }
  assert.equal((await main.db.userByEmail(email)).password, stored);
  assert.equal((await phone.get('/scans')).status, 200, 'nothing has changed so far');
  assert.equal((await change(main.person(), PASSWORD, next)).status, 401);

  const done = await change(computer, PASSWORD, next);
  assert.equal(done.status, 204);
  assert.match(done.set, /^sentinel_session=[\w-]{43}; .*HttpOnly; SameSite=Strict$/);
  assert.deepEqual([(await computer.get('/scans')).status, (await phone.get('/scans')).status], [200, 401]);
  assert.equal((await phone.post('/auth/login', { email, password: PASSWORD })).status, 401);
  assert.equal((await phone.post('/auth/login', { email, password: next })).status, 200);
});

test('at an open browser, nobody can try out passwords without end', async () => {
  const p = main.person();
  await p.signUp();
  const tries = [];
  for (let i = 0; i < 10; i++) tries.push((await p.ask(...(i % 2 ? ['PUT', '/auth/me/password', { password: `wrong ${i}`, newPassword: 'four green lanterns' }] : ['DELETE', '/auth/me', { password: `wrong ${i}` }]))).status);
  assert.deepEqual(tries, [...Array(8).fill(403), 429, 429]);
  assert.equal((await p.ask('DELETE', '/auth/me', { password: PASSWORD })).status, 429);
  assert.equal((await p.get('/scans')).status, 200);
});

test('bad sign-up details get a clear answer', async () => {
  const p = main.person();
  for (const [email, password, message] of [['nobody', PASSWORD, /email address/], ['a@example.com', 'short', /at least 10/], ['a@example.com', 'password123', /too easy/], ['a@example.com', undefined, /at least 10/], [{ $ne: 1 }, PASSWORD, /email address/]]) {
    const { status, body } = await p.post('/auth/register', { email, password });
    assert.equal(status, 400);
    assert.match(body.error, message);
  }
  const { email } = await p.signUp();
  assert.equal((await main.person().post('/auth/register', { email, password: PASSWORD })).status, 409);
});

test('guessing passwords is slowed down, and says nothing about who has an account', async () => {
  const s = await startServer();
  try {
    const { email } = await s.person().signUp();
    const guess = (who, password = 'wrong password') => s.person().post('/auth/login', { email: who, password });
    const [known, unknown] = [await guess(email), await guess('nobody@example.com')];
    assert.equal(known.status, 401);
    assert.deepEqual(known.body, unknown.body);
    const all = await Promise.all(Array.from({ length: 12 }, () => guess(email)));
    assert.deepEqual([...new Set(all.map((a) => a.status))].sort(), [401, 429]);
    assert.equal((await guess(email, PASSWORD)).status, 429);
  } finally {
    await s.stop();
  }
});

test('one connection cannot make endless accounts', async () => {
  const s = await startServer({ signUpsPerHour: 2 });
  try {
    await s.person().signUp();
    await s.person().signUp();
    assert.equal((await s.person().post('/auth/register', { email: 'third@example.com', password: PASSWORD })).status, 429);
  } finally {
    await s.stop();
  }
});

test('passwords and sessions are not stored as they are', async () => {
  const p = main.person();
  const { email, answer } = await p.signUp();
  const stored = (await main.db.userByEmail(email)).password;
  assert.match(stored, /^scrypt:/);
  assert.ok(!stored.includes(PASSWORD));
  const token = answer.set.split('=')[1].split(';')[0];
  assert.equal(await main.db.userBySession(token), undefined);
});

test('checks an uploaded app and deletes the upload', { timeout: 60_000 }, async () => {
  const p = main.person();
  await p.signUp();
  const { status, body } = await p.upload(APP);
  assert.equal(status, 201, JSON.stringify(body));
  assert.equal(body.scan.name, 'Shop');
  assert.equal(body.scan.userId, undefined);
  const scan = await p.finished(body.scan.id);
  assert.equal(scan.status, 'done');
  assert.equal(scan.verdict.level, 'stop');
  const { report } = (await p.get(`/scans/${scan.id}/report`)).body;
  assert.ok(report.findings.some((f) => f.rule === 'command-injection'));
  const file = await p.get(`/scans/${scan.id}/report.md`);
  assert.match(file.headers.get('content-disposition'), /^attachment; filename="?Shop-report\.md"?$/);
  assert.match(file.body, /^# Report: Shop/);
  assert.deepEqual(await readdir(main.queue.uploads), []);
});

test('nobody can see, download or delete the report of someone else', { timeout: 60_000 }, async () => {
  const [ama, kofi] = [main.person(), main.person()];
  await ama.signUp();
  await kofi.signUp();
  const { id } = (await ama.upload(APP)).body.scan;
  await ama.finished(id);
  for (const answer of [await kofi.get(`/scans/${id}`), await kofi.get(`/scans/${id}/report`), await kofi.get(`/scans/${id}/report.md`), await kofi.ask('DELETE', `/scans/${id}`)]) assert.equal(answer.status, 404);
  assert.equal((await kofi.upload(APP, `mayTest=1&previousId=${id}`)).status, 400);
  assert.deepEqual((await kofi.get('/scans')).body.scans, []);
  for (const a of [`/scans/${id}`, `/scans/${id}/report`, `/scans/${id}/report.md`]) assert.equal((await main.person().get(a)).status, 401);
  assert.equal((await ama.get(`/scans/${id}`)).status, 200);
  assert.equal((await ama.ask('DELETE', `/scans/${id}`)).status, 204);
  assert.equal((await ama.get(`/scans/${id}`)).status, 404);
});

test('a second check says what changed', { timeout: 60_000 }, async () => {
  const p = main.person();
  await p.signUp();
  const first = (await p.upload(APP)).body.scan;
  await p.finished(first.id);
  const second = (await p.upload({ ...APP, 'shop/server.js': strToU8("const app = require('express')();\napp.disable('x-powered-by');\napp.listen(3000);\n") }, `mayTest=1&previousId=${first.id}`)).body.scan;
  await p.finished(second.id);
  const { comparison } = (await p.get(`/scans/${second.id}/report`)).body.report;
  assert.ok(comparison.fixed.some((f) => /system commands|command/i.test(f.title)), JSON.stringify(comparison));
});

test('someone can say what they think of a finding, and it stays said', { timeout: 60_000 }, async () => {
  const p = main.person();
  await p.signUp();
  const { id } = (await p.upload(APP)).body.scan;
  await p.finished(id);
  const before = (await p.get(`/scans/${id}/report`)).body.report;
  const [{ key }, second] = before.findings;
  const say = (answer, who = p, about = key) => who.ask('PUT', `/scans/${id}/answers`, { key: about, answer });
  for (const answer of ['wrong', 'fine']) {
    const { body } = await say(answer);
    assert.deepEqual([body.hidden, body.answers], [[key], { [key]: answer }]);
    assert.ok(body.verdict.score > before.verdict.score);
    assert.equal((await p.get(`/scans/${id}`)).body.scan.verdict.score, body.verdict.score);
  }
  assert.match((await p.get(`/scans/${id}/report.md`)).body, /## Left out by a person/);
  assert.deepEqual((await say('right')).body.hidden, []);
  assert.equal((await say('wrong', p, 'made-up')).status, 400);
  assert.equal((await say('maybe')).status, 400);
  const stranger = main.person();
  await stranger.signUp();
  assert.equal((await say('wrong', stranger)).status, 404);

  // The next report about the same app starts with these answers.
  await say('wrong');
  await say('fine', p, second.key);
  const next = (await p.upload(APP, `mayTest=1&previousId=${id}`)).body.scan;
  await p.finished(next.id);
  assert.deepEqual((await p.get(`/scans/${next.id}/report`)).body.report.answers, { [key]: 'wrong', [second.key]: 'fine' });
  assert.deepEqual((await p.ask('PUT', `/scans/${next.id}/answers`, { key })).body.answers, { [second.key]: 'fine' });
});

test('what SENTINEL learned is used for the next check', { timeout: 60_000 }, async () => {
  const s = await startServer();
  try {
    const p = s.person();
    const { email } = await p.signUp();
    const first = (await p.upload(APP, 'name=Shop&mayTest=1&mayLearn=1')).body.scan;
    assert.equal(first.mayLearn, true);
    await p.finished(first.id);
    const { report } = (await p.get(`/scans/${first.id}/report`)).body;
    const about = report.findings.find((f) => /medium|low|info/.test(f.severity) && f.certainty !== 'potential');
    // The same kind of finding is called wrong in four apps.
    await p.ask('PUT', `/scans/${first.id}/answers`, { key: about.key, answer: 'wrong' });
    for (const name of ['one', 'two', 'three']) {
      await s.db.addScan({ id: name, userId: (await s.db.userByEmail(email)).id, name, kind: 'zip', mayLearn: true });
      await s.db.setAnswer(name, about.key, 'wrong', kindOf(about));
    }
    const again = async () => {
      const { id } = (await p.upload(APP, `name=Other${Math.random()}&mayTest=1`)).body.scan;
      await p.finished(id);
      return (await p.get(`/scans/${id}/report`)).body.report;
    };
    assert.equal((await again()).findings.find((f) => f.key === about.key).learned, undefined, 'nobody has chosen the lesson yet');
    const { lessons } = (await p.get('/learning')).body.learning;
    assert.equal(lessons.length, 1);
    await p.ask('PUT', '/learning/lessons', { ids: [lessons[0].id], isUsed: true });
    const taught = await again();
    const now = taught.findings.find((f) => f.key === about.key);
    assert.deepEqual([now.certainty, now.learned], ['potential', { from: about.certainty, right: 0, all: 4 }]);
    assert.ok(taught.findings.filter((f) => f.key !== about.key).every((f) => !f.learned));
  } finally {
    await s.stop();
  }
});

test('uploads that cannot be used get a clear answer', { timeout: 60_000 }, async () => {
  const s = await startServer({ maxUpload: 50_000 });
  try {
    const p = s.person();
    await p.signUp();
    const send = (body) => p.ask('POST', '/scans/upload?mayTest=1', body, { 'content-type': 'application/zip' });
    assert.match((await send(strToU8('hello there'))).body.error, /not a ZIP/);
    assert.equal((await send(new Uint8Array(60_000))).status, 413);
    assert.match((await p.upload(APP, 'name=x')).body.error, /confirm/);
    const broken = await send(zipSync(APP).slice(0, 200));
    assert.match((await p.finished(broken.body.scan.id)).error, /could not be opened/);
    assert.deepEqual(await readdir(s.queue.uploads), []);
  } finally {
    await s.stop();
  }
});

test('addresses and links are checked before anything is opened', async () => {
  const p = main.person();
  await p.signUp();
  for (const [body, message] of [
    [{ site: 'http://127.0.0.1:4000', mayTest: true }, /private network/], [{ site: 'http://localhost/', mayTest: true }, /private network/], [{ site: 'http://169.254.169.254/latest', mayTest: true }, /private network/], [{ site: 'http://[::1]/', mayTest: true }, /private network/],
    [{ site: 'file:///etc/passwd', mayTest: true }, /website address/], [{ github: 'https://gitlab.com/a/b', mayTest: true }, /GitHub link/], [{ github: 'a/../b', mayTest: true }, /GitHub link/],
    [{ mayTest: true }, /Add a GitHub link/], [{ site: 'https://example.com' }, /confirm/], [{ site: 'https://example.com', mayTest: 'yes' }, /confirm/], [{ github: { a: 1 }, mayTest: true }, /GitHub link/],
  ]) {
    const { status, body: answer } = await p.post('/scans', body);
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(answer.error, message);
  }
  assert.deepEqual((await p.get('/scans')).body.scans, []);
});

test('other websites cannot send anything', async () => {
  const p = main.person();
  const { email } = await p.signUp();
  const from = (headers) => p.ask('POST', '/auth/login', { email, password: PASSWORD }, headers);
  assert.equal((await from({ origin: 'https://evil.example' })).status, 403);
  assert.equal((await from({ origin: 'null' })).status, 403);
  assert.equal((await from({ origin: '', 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await from({})).status, 200);
  const ask = (host, address) => new Promise((resolve) => http.get({ port: new URL(main.base).port, host: '127.0.0.1', path: address, headers: { host } }, (res) => resolve(res.resume().statusCode)));
  assert.equal(await ask('rebound.evil.example', '/api/fields'), 421);
  assert.equal(await ask('localhost:4000', '/api/fields'), 200);
  // The hosting company asks for this one under a name of its own.
  assert.equal(await ask('health.host.example', '/api/health'), 200);
});

test('answers carry the safety headers and tell nothing about the inside', async () => {
  const response = await fetch(`${main.base}/api/health`);
  assert.match(response.headers.get('content-security-policy'), /script-src 'self'.*frame-ancestors 'none'/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-powered-by'), null);
  const bad = await fetch(`${main.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":' });
  assert.equal(bad.status, 400);
  assert.deepEqual(await bad.json(), { error: 'The server could not read this request.' });
  assert.equal((await fetch(`${main.base}/api/nothing`)).status, 404);
});

test('deleting an account deletes everything in it', { timeout: 60_000 }, async () => {
  const p = main.person();
  const { email } = await p.signUp();
  const { id } = (await p.upload(APP)).body.scan;
  await p.finished(id);
  const userId = (await main.db.userByEmail(email)).id;
  assert.equal((await p.ask('DELETE', '/auth/me', { password: 'not this one' })).status, 403);
  assert.equal((await p.ask('DELETE', '/auth/me', { password: PASSWORD })).status, 204);
  assert.equal(await main.db.userByEmail(email), undefined);
  assert.equal(await main.db.report(id, userId), null);
  assert.equal((await p.get('/scans')).status, 401);
});

test('a check that hangs or crashes is ended with a clear message', { timeout: 30_000 }, async () => {
  const hangs = await startServer({ workerFile: await worker('hangs', "process.on('message', () => { for (;;); });"), maxMinutes: 0.01 });
  const crashes = await startServer({ workerFile: await worker('crashes', "process.on('message', () => process.exit(9));") });
  try {
    const [a, b] = [hangs.person(), crashes.person()];
    await Promise.all([a.signUp(), b.signUp()]);
    const [x, y] = await Promise.all([a.upload(APP).then((r) => a.finished(r.body.scan.id)), b.upload(APP).then((r) => b.finished(r.body.scan.id))]);
    assert.match(x.error, /took longer/);
    assert.match(y.error, /too large for this server/);
    assert.deepEqual(await readdir(hangs.queue.uploads), []);
  } finally {
    await hangs.stop();
    await crashes.stop();
  }
});

test('a check that gets stuck or crashes is left out, and the rest of the report is still made', { timeout: 60_000 }, async () => {
  const code = (end) => `import { runJob } from ${JSON.stringify(new URL('../src/job.js', import.meta.url).href)};
    process.once('message', async ({ job, options }) => {
      if (!options.skip.length) return process.send({ type: 'progress', percent: 40, step: 'Reading', check: 'code-js' }, () => { ${end} });
      process.send({ type: 'done', report: await runJob(job, { ...options, online: false }) }, () => process.exit(0));
    });`;
  const stuck = await startServer({ workerFile: await worker('one-stuck', code('for (;;);')), maxSilence: 1 });
  const crash = await startServer({ workerFile: await worker('one-crashes', code('process.exit(3);')) });
  const full = await startServer({ workerFile: await worker('one-too-large', code('process.abort();')) });
  try {
    for (const [server, why] of [[stuck, /took too long on this app/], [crash, /crashed on this app/], [full, /needed more memory/]]) {
      const p = server.person();
      await p.signUp();
      const { id } = (await p.upload(APP)).body.scan;
      const scan = await p.finished(id);
      assert.equal(scan.error ?? null, null);
      const { report } = (await p.get(`/scans/${id}/report`)).body;
      const missing = report.coverage.filter((c) => c.status === 'failed');
      assert.deepEqual(missing.map((c) => c.id), ['code-js']);
      assert.match(missing[0].why, why);
      assert.ok(report.notes.some((n) => why.test(n)));
      assert.ok(report.coverage.some((c) => c.status === 'checked'));
      assert.deepEqual(await readdir(server.queue.uploads), []);
    }
  } finally {
    await stuck.stop();
    await crash.stop();
    await full.stop();
  }
});

test('one person cannot fill the queue, and stopping frees it', { timeout: 30_000 }, async () => {
  const s = await startServer({ workerFile: await worker('waits', "process.on('message', () => process.send({ type: 'progress', percent: 7, step: 'Reading' })); setInterval(() => {}, 1000);") });
  try {
    const [ama, kofi] = [s.person(), s.person()];
    await ama.signUp();
    await kofi.signUp();
    const mine = [];
    for (let i = 0; i < 3; i++) mine.push((await ama.upload(APP)).body.scan.id);
    assert.equal((await ama.upload(APP)).status, 429);
    const his = (await kofi.upload(APP)).body.scan.id;
    await wait(700);
    const state = async (p, id) => (await p.get(`/scans/${id}`)).body.scan;
    assert.deepEqual((await state(ama, mine[0])).progress, { percent: 7, step: 'Reading' });
    assert.equal((await state(ama, mine[1])).status, 'waiting');
    assert.equal((await state(kofi, his)).status, 'running');
    await ama.ask('DELETE', `/scans/${mine[0]}`);
    await wait(100);
    assert.equal((await state(ama, mine[1])).status, 'running');
    assert.equal((await readdir(s.queue.uploads)).length, 3);
  } finally {
    await s.stop();
  }
});

test('a stopped check tidies up after itself, and a stuck one is stopped anyway', { timeout: 30_000 }, async () => {
  const note = path.join(dir, 'tidy.txt');
  const say = "process.on('message', () => process.send({ type: 'progress', percent: 1, step: String(process.pid) }";
  const tidy = await startServer({ workerFile: await worker('tidies', `import { writeFileSync } from 'node:fs';\n${say}));\nprocess.once('disconnect', () => process.exit(0));\nprocess.on('exit', () => writeFileSync(${JSON.stringify(note)}, 'done'));`) });
  const stuck = await startServer({ workerFile: await worker('stuck', `${say}, () => { for (;;); }));`) });
  const isAlive = (pid) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  const begin = async (server) => {
    const p = server.person();
    await p.signUp();
    const { id } = (await p.upload(APP)).body.scan;
    for (;;) {
      const { step } = (await p.get(`/scans/${id}`)).body.scan.progress;
      if (/^\d+$/.test(step)) return { pid: Number(step), stop: () => p.ask('DELETE', `/scans/${id}`) };
      await wait(50);
    }
  };
  try {
    const [a, b] = await Promise.all([begin(tidy), begin(stuck)]);
    await Promise.all([a.stop(), b.stop()]);
    await wait(1500);
    assert.equal(await readFile(note, 'utf8'), 'done');
    assert.ok(!isAlive(a.pid));
    await stuck.stop();
    await wait(300);
    assert.ok(!isAlive(b.pid));
  } finally {
    await tidy.stop();
  }
});

test('checks that were open when the server stopped are marked', async () => {
  const dataDir = await mkdtemp(path.join(dir, 'restart-'));
  const config = { ...readConfig({ DATA_DIR: dataDir }, []), databaseUrl: await newDatabase(), maxRunning: 1 };
  const db = await openDatabase(config);
  await db.addUser({ id: 'u', email: 'a@example.com', password: 'x' });
  await db.addScan({ id: 's', userId: 'u', name: 'App', kind: 'zip' });
  // After a crash, the next start marks them.
  const queue = await createQueue({ db, config, workerFile: await worker('waits-on', "process.on('message', () => {}); setInterval(() => {}, 1000);") });
  const old = await db.scan('s', 'u');
  assert.deepEqual([old.status, /restarted/.test(old.error)], ['failed', true]);
  // A server that is stopped does it by itself: for the check that runs, and for the one that waits.
  for (const id of ['runs', 'waits']) {
    await db.addScan({ id, userId: 'u', name: 'App', kind: 'zip' });
    queue.add({ id, userId: 'u', job: {} });
  }
  await wait(200);
  assert.deepEqual([(await db.scan('runs', 'u')).status, (await db.scan('waits', 'u')).status], ['running', 'waiting']);
  await queue.close();
  for (const id of ['runs', 'waits']) assert.match((await db.scan(id, 'u')).error, /restarted/);
  await db.close();
});

test('settings that make no sense are refused', () => {
  assert.throws(() => readConfig({ PORT: 'abc' }, []), /PORT has to be a whole number/);
  assert.throws(() => readConfig({ PUBLIC_URL: 'example.com' }, []), /PUBLIC_URL has to be a full address/);
  assert.equal(readConfig({}, ['--allow-local-sites']).allowLocalSites, true);
});
