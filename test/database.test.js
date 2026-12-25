// Where accounts and reports are kept: a file, or a Postgres database. Both have to do the same.
// The parts about Postgres need one: TEST_DATABASE_URL=postgresql://postgres:password@127.0.0.1/postgres
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { after, test } from 'node:test';
import { openDatabase } from '../src/db.js';
import { dir, newDatabase, tidyUp } from './own-server.js';

const MB = 1024 * 1024;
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
  await assert.rejects(openDatabase({ databaseUrl, databaseMb: 450 }), (err) => /DATABASE_URL could not be opened: .*ECONNREFUSED/.test(err.message) && !JSON.stringify([err.message, err.stack, String(err.cause)]).includes('made-up-password'));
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
