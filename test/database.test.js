// Where accounts and reports are kept: a file, or a Postgres database. Both have to do the same.
// The parts about Postgres need one: TEST_DATABASE_URL=postgresql://postgres:password@127.0.0.1/postgres
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { after, test } from 'node:test';
import { openDatabase } from '../src/db.js';
import { isEncrypted } from '../src/storage/postgres.js';
import { dir, newDatabase, tidyUp, wait } from './own-server.js';

const MB = 1024 * 1024;
const DAY = 86_400_000;
const NEEDS = { skip: process.env.TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL is not set', timeout: 60_000 };
const KIND = { rule: 'no-tests', certainty: 'certain', language: 'js', isSerious: false };
const file = async () => openDatabase({ dataDir: await mkdtemp(path.join(dir, 'file-')) });
const postgres = async (more) => openDatabase({ databaseUrl: await newDatabase(), databaseMb: 450, ...more });
after(tidyUp);

async function everythingWorks(db) {
  const user = (id, email) => db.addUser({ id, email, password: `hash of ${id}` });
  assert.deepEqual([await user('u1', 'Ama@example.com'), await user('u2', 'kofi@example.com'), await user('u3', 'ama@EXAMPLE.com')], [true, true, false]);
  assert.deepEqual({ ...(await db.userByEmail('AMA@example.com')) }, { id: 'u1', email: 'Ama@example.com', password: 'hash of u1' });
  assert.equal((await db.userById('u2')).email, 'kofi@example.com');
  assert.equal(await db.userByEmail('nobody@example.com'), undefined);

  await db.addSession('old', 'u1', Date.now() - 1);
  await db.addSession('new', 'u1', Date.now() + 60_000);
  assert.equal(await db.userBySession('old'), undefined);
  assert.deepEqual({ ...(await db.userBySession('new')) }, { id: 'u1', email: 'Ama@example.com' });
  await db.removeSession('new');
  assert.equal(await db.userBySession('new'), undefined);

  // With a new password, only this one person has to sign in again.
  for (const [token, id] of [['here', 'u1'], ['there', 'u1'], ['kofi', 'u2']]) await db.addSession(token, id, Date.now() + 60_000);
  await db.setPassword('u1', 'new hash of u1');
  assert.deepEqual([(await db.userById('u1')).password, (await db.userById('u2')).password], ['new hash of u1', 'hash of u2']);
  assert.deepEqual([await db.userBySession('here'), await db.userBySession('there'), (await db.userBySession('kofi')).id], [undefined, undefined, 'u2']);

  const before = Date.now();
  await db.addScan({ id: 's1', userId: 'u1', name: 'Shop', kind: 'zip', site: 'https://shop.example' });
  const { createdAt, ...rest } = await db.scan('s1', 'u1');
  assert.ok(Number.isInteger(createdAt) && createdAt >= before && createdAt <= Date.now());
  assert.deepEqual(rest, { id: 's1', userId: 'u1', name: 'Shop', kind: 'zip', target: null, site: 'https://shop.example', previousId: null, status: 'waiting', error: null, summary: null, finishedAt: null, mayLearn: false });
  assert.equal(await db.scan('s1', 'u2'), undefined, 'the report of someone else');
  await db.setRunning('s1');
  assert.equal((await db.scan('s1', 'u1')).status, 'running');
  const report = { app: { name: 'Shop – ünïcode 😀' }, findings: Array.from({ length: 500 }, (_, i) => ({ key: `no-tests#${i}` })) };
  await db.finish('s1', 'Shop', { counts: { high: 1 } }, report);
  assert.deepEqual(await db.report('s1', 'u1'), report);
  assert.equal(await db.report('s1', 'u2'), null);
  const done = await db.scan('s1', 'u1');
  assert.deepEqual([done.status, done.summary, Number.isInteger(done.finishedAt)], ['done', { counts: { high: 1 } }, true]);

  // Answers move on to the next report about the same app, and so does the permission.
  await db.setAnswer('s1', 'a', 'right', KIND);
  await db.setAnswer('s1', 'b', 'wrong', { ...KIND, isSerious: true });
  await db.setAnswer('s1', 'b', null, KIND);
  assert.deepEqual(await db.answers('s1'), { a: 'right' });
  assert.deepEqual([await db.unusedAnswers('u1'), await db.unusedAnswers('u2'), await db.evidence()], [1, 0, []]);
  await db.addScan({ id: 's2', userId: 'u1', name: 'Shop 2', kind: 'zip', previousId: 's1', mayLearn: true });
  await db.addScan({ id: 's3', userId: 'u1', name: 'sHOP', kind: 'github', target: 'https://github.com/a/shop' });
  await db.addScan({ id: 's4', userId: 'u2', name: 'Shop', kind: 'zip' });
  assert.deepEqual(await db.answers('s2'), { a: 'right' });
  assert.deepEqual([(await db.scan('s1', 'u1')).mayLearn, (await db.scan('s2', 'u1')).mayLearn, (await db.scan('s4', 'u2')).mayLearn], [true, true, false]);
  assert.deepEqual((await db.evidence()).map((e) => ({ ...e })).slice(0, 1), [{ app: 's1', person: 'u1', key: 'a', answer: 'right', rule: 'no-tests', certainty: 'certain', language: 'js', isSerious: 0 }]);
  await db.setMayLearn('s3', false);
  assert.deepEqual((await db.scans('u1')).map((s) => [s.id, s.mayLearn]).sort(), [['s1', false], ['s2', false], ['s3', false]]);
  assert.deepEqual([await db.countScans('u1'), (await db.scanIds('u1')).sort()], [3, ['s1', 's2', 's3']]);
  assert.equal(await db.lastLike('u1', 'github', 'https://github.com/a/shop'), null);
  await db.finish('s3', 'shop', {}, {});
  assert.equal(await db.lastLike('u1', 'github', 'https://github.com/a/shop'), 's3');

  await db.setLesson('b', true);
  await db.setLesson('a', true);
  await db.setLesson('a', true);
  assert.deepEqual(await db.lessons(), ['a', 'b']);
  await db.setLesson('b', false);
  assert.deepEqual(await db.lessons(), ['a']);

  await db.addMissed({ id: 'm1', scanId: 's1', text: 'It missed this', place: null });
  assert.deepEqual([await db.countMissed('u1'), await db.countMissed('u2'), await db.missed()], [1, 0, []]);
  await db.setMayLearn('s1', true);
  const [{ createdAt: at, ...note }] = await db.missed();
  assert.deepEqual([note, Number.isInteger(at)], [{ id: 'm1', userId: 'u1', app: 'Shop', text: 'It missed this', place: null }, true]);

  assert.equal(await db.failOpen('The server was restarted'), 2);
  assert.deepEqual([(await db.scan('s2', 'u1')).error, (await db.scan('s1', 'u1')).status], ['The server was restarted', 'done']);
  assert.ok((await db.room()) > 100 * MB);
  await db.removeScan('s1', 'u2');
  assert.ok(await db.scan('s1', 'u1'), 'nobody deletes the report of someone else');
  await db.removeScan('s1', 'u1');
  assert.deepEqual([await db.scan('s1', 'u1'), await db.countMissed('u1'), await db.answers('s1')], [undefined, 0, {}]);
  await db.removeUser('u1');
  assert.deepEqual([await db.countScans('u1'), await db.countScans('u2'), await db.evidence()], [0, 1, []]);
}

test('a file keeps accounts, reports and answers', async () => {
  const db = await file();
  await everythingWorks(db);
  await db.close();
});

test('Postgres keeps accounts, reports and answers in the same way', NEEDS, async () => {
  const db = await postgres();
  await everythingWorks(db);
  await db.close();
});

test('in Postgres, everything is still there at the next start, and two servers can start at once', NEEDS, async () => {
  const databaseUrl = await newDatabase();
  const [one, two] = await Promise.all([postgres({ databaseUrl }), postgres({ databaseUrl })]);
  await one.addUser({ id: 'u1', email: 'ama@example.com', password: 'x' });
  assert.equal((await two.userById('u1')).email, 'ama@example.com');
  await Promise.all([one.close(), two.close()]);
  const later = await postgres({ databaseUrl });
  assert.equal((await later.userById('u1')).email, 'ama@example.com');
  await later.close();
});

test('a database that closes its lines, as it does when it goes to sleep, is simply asked again', NEEDS, async () => {
  const databaseUrl = await newDatabase();
  const db = await postgres({ databaseUrl });
  const { default: pg } = await import('pg');
  const other = new pg.Client({ connectionString: databaseUrl.href });
  await other.connect();
  const cut = () => other.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()');
  await db.addUser({ id: 'u1', email: 'ama@example.com', password: 'x' });
  for (let i = 0; i < 5; i++) {
    await cut();
    assert.equal((await db.userById('u1')).id, 'u1');
  }
  // In the middle of the work as well: nothing is lost, and nothing happens twice.
  let isDone = false;
  const cutting = (async () => {
    while (!isDone) {
      await cut();
      await new Promise((r) => setTimeout(r, 40));
    }
  })();
  const ids = Array.from({ length: 60 }, (_, i) => `s${i}`);
  const results = await Promise.allSettled(ids.map((id) => db.addScan({ id, userId: 'u1', name: `Shop ${id}`, kind: 'zip', mayLearn: true })));
  isDone = true;
  await cutting;
  const kept = await db.scans('u1');
  assert.ok(kept.length > 30, `${kept.length} of ${ids.length}`);
  results.forEach((r, i) => assert.ok(r.status === 'rejected' || kept.some((s) => s.id === ids[i]), 'what was promised is there'));
  assert.ok(kept.every((s) => s.mayLearn), 'changes that belong together are all made, or none of them');
  await other.end();
  await db.close();
});

test('reports that are deleted make room again', NEEDS, async () => {
  const db = await postgres({ databaseMb: 60 });
  await db.addUser({ id: 'u1', email: 'ama@example.com', password: 'x' });
  const empty = await db.room();
  const noise = Array.from({ length: 40_000 }, () => Math.random().toString(36));
  for (let i = 0; i < 6; i++) {
    await db.addScan({ id: `s${i}`, userId: 'u1', name: 'Big', kind: 'zip' });
    await db.finish(`s${i}`, 'Big', {}, { noise });
  }
  const full = await db.room();
  assert.ok(empty - full > 2 * MB, `${empty} ${full}`);
  for (let i = 0; i < 6; i++) await db.removeScan(`s${i}`, 'u1');
  assert.ok(Math.abs(empty - (await db.room())) < MB / 2);
  await db.close();
});

test('a database that cannot be reached is named clearly, without its password', { timeout: 30_000 }, async () => {
  const databaseUrl = new URL('postgresql://owner:made-up-password@127.0.0.1:1/sentinel');
  await assert.rejects(openDatabase({ databaseUrl, databaseMb: 450 }), (err) => /The database could not be opened: .*ECONNREFUSED/.test(err.message) && !JSON.stringify([err.message, err.stack, String(err.cause)]).includes('made-up-password'));
});

test('what goes over the internet is encrypted, and what stays inside the network of a hosting company is not', () => {
  const list = (addresses) => addresses.filter((a) => isEncrypted(new URL(`postgresql://owner:made-up@${a}`)));
  const outside = ['ep-made-up-pooler.eu-central-1.aws.neon.tech/db?sslmode=require', 'dpg-made-up-a.frankfurt-postgres.render.com/db', 'db.example.com/db?sslmode=prefer', '10.0.0.5/db', '[2001:db8::1]/db', 'dpg-made-up-a/db?sslmode=require', 'localhost/db?sslmode=verify-full'];
  assert.deepEqual(list(outside), outside);
  assert.deepEqual(list(['dpg-made-up-a/db', 'postgres:5432/db', 'localhost/db', '127.0.0.1:5432/db', '[::1]/db', 'db.example.com/db?sslmode=disable']), []);
});

test('a new database that does not answer yet is waited for, and one with a wrong name is not', { ...NEEDS, timeout: 30_000 }, async (t) => {
  const databaseUrl = await newDatabase();
  const said = t.mock.method(console, 'log', () => {});
  const entrance = net.createServer((a) => {
    const b = net.connect(Number(databaseUrl.port) || 5432, databaseUrl.hostname);
    for (const [from, to] of [[a, b], [b, a]]) from.pipe(to).on('error', () => from.destroy());
  });
  const listen = (port) => new Promise((resolve) => entrance.listen(port, '127.0.0.1', () => resolve(entrance.address().port)));
  const port = await listen(0);
  await new Promise((resolve) => entrance.close(resolve));
  const late = new URL(databaseUrl);
  Object.assign(late, { hostname: '127.0.0.1', port });
  const opening = postgres({ databaseUrl: late, databasePatience: 20 });
  await wait(3500);
  await listen(port);
  const db = await opening;
  await db.addUser({ id: 'u1', email: 'ama@example.com', password: 'x' });
  assert.equal((await db.userById('u1')).email, 'ama@example.com');
  assert.deepEqual(said.mock.calls.map((c) => /^Waiting for the database: .*ECONNREFUSED/.test(c.arguments[0])), [true]);
  await db.close();
  entrance.close();

  const wrong = new URL(databaseUrl);
  wrong.pathname = '/not_there';
  const before = Date.now();
  await assert.rejects(postgres({ databaseUrl: wrong, databasePatience: 20 }), /could not be opened: .*does not exist/);
  assert.ok(Date.now() - before < 5000);
});

test('a trial database says until when everything is kept, and at the end how to go on', async () => {
  const dataDir = await mkdtemp(path.join(dir, 'trial-'));
  const before = Date.now();
  const first = await openDatabase({ dataDir, trialDays: 30 });
  assert.ok(first.keptUntil >= before + 29 * DAY && first.keptUntil <= Date.now() + 29 * DAY);
  await first.close();
  await wait(20);
  const second = await openDatabase({ dataDir, trialDays: 30 });
  assert.equal(second.keptUntil, first.keptUntil, 'the first start counts');
  await second.close();
  const lasting = await openDatabase({ dataDir });
  assert.equal(lasting.keptUntil, null);
  await lasting.close();
  await assert.rejects(openDatabase({ databaseUrl: new URL('postgresql://a:made-up@127.0.0.1:1/b'), databaseMb: 450, trialDays: 30 }), /ECONNREFUSED[^]*deleted after 30 days\. The README explains how to go on/);
});

test('everything moves from a trial database to one that lasts, once', NEEDS, async (t) => {
  const said = t.mock.method(console, 'log', () => {});
  const [trialUrl, lastingUrl] = [await newDatabase(), await newDatabase()];
  const trial = await postgres({ databaseUrl: trialUrl, trialDays: 30 });
  const report = { app: { name: 'Shop – "ünïcode" \\ 😀\n' }, noise: Array.from({ length: 60_000 }, () => Math.random().toString(36)) };
  for (const id of ['u1', 'u2']) await trial.addUser({ id, email: `${id}@Example.com`, password: `hash$of\\${id}` });
  await trial.addSession('open', 'u1', Date.now() + DAY);
  await trial.addScan({ id: 's1', userId: 'u1', name: "Ama's shop \\ 😀", kind: 'zip', mayLearn: true });
  await trial.finish('s1', "Ama's shop \\ 😀", { counts: { high: 1 } }, report);
  await trial.addScan({ id: 's2', userId: 'u2', name: 'Second', kind: 'github', target: 'https://github.com/a/b' });
  await trial.fail('s2', 'It "did not" work');
  for (let i = 0; i < 450; i++) await trial.setAnswer('s1', `no-tests#${i}`, i % 2 ? 'right' : 'wrong', KIND);
  await trial.addMissed({ id: 'm1', scanId: 's1', text: 'Missed this', place: null });
  await trial.setLesson('no-tests|js', true);
  const everything = async (db) => {
    const people = await Promise.all(['u1', 'u2'].map((id) => db.userById(id)));
    const scans = await Promise.all(['u1', 'u2'].map((id) => db.scans(id)));
    return { people, scans, open: await db.userBySession('open'), report: await db.report('s1', 'u1'), answers: await db.answers('s1'), evidence: (await db.evidence()).sort((a, b) => (a.key < b.key ? -1 : 1)), missed: await db.missed(), lessons: await db.lessons() };
  };
  const before = await everything(trial);
  assert.deepEqual([before.report, Object.keys(before.answers).length], [report, 450]);

  const move = () => postgres({ databaseUrl: lastingUrl, moveFrom: trialUrl });
  const lasting = await move();
  assert.deepEqual(await everything(lasting), before);
  assert.equal(lasting.keptUntil, null);
  assert.deepEqual(said.mock.calls.map((c) => c.arguments[0]), ['Everything moved to the new database. Accounts: 2, reports: 2.']);
  assert.deepEqual(await everything(trial), before, 'the old database stays as it is');

  // From now on only the new one counts, also after another start.
  await lasting.removeUser('u2');
  await lasting.close();
  await trial.addUser({ id: 'u3', email: 'late@example.com', password: 'x' });
  const later = await move();
  assert.deepEqual([await later.userById('u2'), await later.userById('u3'), (await later.userById('u1')).id], [undefined, undefined, 'u1']);
  await Promise.all([later.close(), trial.close()]);
});

test('a move that breaks off leaves nothing behind, and an old database that is gone stops nobody', NEEDS, async (t) => {
  const warned = t.mock.method(console, 'warn', () => {});
  const [trialUrl, lastingUrl] = [await newDatabase(), await newDatabase()];
  const trial = await postgres({ databaseUrl: trialUrl });
  await trial.addUser({ id: 'u1', email: 'ama@example.com', password: 'x' });
  await trial.addScan({ id: 's1', userId: 'u1', name: 'Shop', kind: 'zip' });
  await trial.close();
  // A new database in which the reports cannot be stored: the accounts must not stay behind alone.
  const { default: pg } = await import('pg');
  const other = new pg.Client({ connectionString: lastingUrl.href });
  await other.connect();
  await (await postgres({ databaseUrl: lastingUrl })).close();
  await other.query("ALTER TABLE scans ADD CONSTRAINT never CHECK (name <> 'Shop')");
  await assert.rejects(postgres({ databaseUrl: lastingUrl, moveFrom: trialUrl }), /Nothing was moved from the database in TRIAL_DATABASE_URL\. .*violates check constraint/);
  assert.equal((await other.query('SELECT 1 FROM users')).rowCount, 0);
  await other.query('ALTER TABLE scans DROP CONSTRAINT never');
  const moved = await postgres({ databaseUrl: lastingUrl, moveFrom: trialUrl });
  assert.equal((await moved.scan('s1', 'u1')).name, 'Shop');
  await moved.close();
  await other.end();

  // Never used, or gone.
  const empty = await postgres({ moveFrom: await newDatabase() });
  assert.equal(await empty.userById('u1'), undefined);
  await empty.close();
  assert.equal(warned.mock.callCount(), 0);
  const late = await postgres({ moveFrom: new URL('postgresql://a:made-up@127.0.0.1:1/b') });
  assert.equal(await late.addUser({ id: 'u1', email: 'ama@example.com', password: 'x' }), true);
  await late.close();
  assert.match(warned.mock.calls[0].arguments[0], /TRIAL_DATABASE_URL is gone, so nothing could be moved from there: .*ECONNREFUSED/);
});

test('a database that goes away gives people a clear answer', NEEDS, async (t) => {
  const databaseUrl = await newDatabase();
  const db = await postgres({ databaseUrl });
  const said = t.mock.method(console, 'error', () => {});
  const { default: pg } = await import('pg');
  const other = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await other.connect();
  await other.query(`DROP DATABASE ${databaseUrl.pathname.slice(1)} WITH (FORCE)`);
  await other.end();
  await assert.rejects(db.userById('u1'), (err) => err.status === 503 && /cannot reach its database/.test(err.message));
  assert.match(said.mock.calls[0].arguments.join(' '), /The database does not answer: .*does not exist/);
  await db.close();
});
