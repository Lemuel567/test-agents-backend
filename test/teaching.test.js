// Teaching SENTINEL through the server: who may allow it, who decides, and what is gone when someone changes their mind.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { createApp } from '../src/app.js';
import { newId } from '../src/auth.js';
import { readConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { buildReport } from '../src/engine/report.js';
import { createQueue, summaryOf } from '../src/queue.js';
import { makeProject } from './helpers.js';
import { dir, newDatabase, tidyUp } from './own-server.js';

const PASSWORD = 'seven blue kettles';
after(tidyUp);

async function serve(t, env = {}) {
  const dataDir = await mkdtemp(path.join(dir, 'data-'));
  const config = { ...readConfig({ DATA_DIR: dataDir, FRONTEND_DIR: path.join(dir, 'none'), ...env }, []), signUpsPerHour: 1000, databaseUrl: await newDatabase() };
  const db = await openDatabase(config);
  // Checks are not run here. The finished reports are put into the database directly.
  const queue = { ...(await createQueue({ db, config })), add() {} };
  const server = await new Promise((resolve) => {
    const s = createApp({ config, db, queue }).listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    await queue.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await db.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const person = async (email) => {
    let cookie = '';
    const ask = async (method, address, body) => {
      const response = await fetch(`${base}/api${address}`, { method, body: body && JSON.stringify(body), headers: { origin: base, cookie, ...(body && { 'content-type': 'application/json' }) } });
      cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return { status: response.status, body: await response.json().catch(() => null) };
    };
    assert.equal((await ask('POST', '/auth/register', { email, password: PASSWORD })).status, 201);
    const userId = (await db.userByEmail(email)).id;
    return {
      ask, userId,
      learning: async () => (await ask('GET', '/learning')).body.learning,
      // A finished check of an app with a picture that has no text.
      async app(name, { mayLearn = true, previousId, hits = [{ rule: 'image-no-alt', certainty: 'likely', check: 'x', file: 'index.html', line: 1 }] } = {}) {
        const id = newId();
        const project = makeProject({ 'index.html': '<img src="a.png">\n' }, { pkg: null });
        const report = buildReport({ name, project, hits: hits.map((h) => ({ ...h })), runs: [{ id: 'x', surface: 'X', fields: ['accessibility'], status: 'checked' }] });
        await db.addScan({ id, userId, name, kind: 'zip', previousId });
        if (mayLearn) await db.setMayLearn(id, true);
        await db.finish(id, name, summaryOf(report), report);
        return id;
      },
      say: async (id, answer, key = 'image-no-alt') => {
        const { status, body } = await ask('PUT', `/scans/${id}/answers`, { key, answer });
        assert.equal(status, 200, JSON.stringify(body));
        return body;
      },
    };
  };
  return { db, config, person };
}

test('answers become a lesson, and the owner chooses to use it', async (t) => {
  const { person, db } = await serve(t);
  const ama = await person('ama@example.com');
  assert.deepEqual(await ama.learning(), { mayDecide: true, hasOwner: true, answers: 0, apps: 0, people: 0, unused: 0, lessons: [], next: [], missed: [] });
  const ids = [await ama.app('one'), await ama.app('two'), await ama.app('three')];
  for (const id of ids) await ama.say(id, 'wrong');
  const soon = await ama.learning();
  assert.deepEqual([soon.answers, soon.apps, soon.people, soon.lessons], [3, 3, 1, []]);
  assert.deepEqual(soon.next.map((n) => [n.title, n.language, n.from, n.right, n.all, n.needed]), [['Images have no description', 'HTML', 'likely', 0, 3, 1]]);

  await ama.say(await ama.app('four'), 'wrong');
  const { lessons: [lesson], next } = await ama.learning();
  assert.deepEqual(next, []);
  assert.deepEqual({ from: lesson.from, to: lesson.to, before: lesson.before, after: lesson.after, isUsed: lesson.isUsed }, { from: 'likely', to: 'potential', before: 4, after: 0, isUsed: false });

  // Not used before somebody decided so.
  assert.deepEqual(await db.lessons(), []);
  const choose = (isUsed, chosen = [lesson.id]) => ama.ask('PUT', '/learning/lessons', { ids: chosen, isUsed });
  assert.equal((await choose(true)).body.learning.lessons[0].isUsed, true);
  assert.equal((await choose(true, ['made-up|likely|html|other'])).status, 409);
  assert.equal((await choose(true, [])).status, 400);
  assert.equal((await choose('yes')).status, 400);
  assert.equal((await choose(false)).body.learning.lessons[0].isUsed, false);

  // When an answer is taken back or a report is deleted, the lesson has too little behind it and ends.
  await choose(true);
  await ama.say(ids[0], null);
  assert.deepEqual((await ama.learning()).lessons, []);
  await ama.say(ids[0], 'wrong');
  assert.equal((await ama.learning()).lessons.length, 1);
  assert.equal((await ama.ask('DELETE', `/scans/${ids[1]}`)).status, 204);
  assert.deepEqual([(await ama.learning()).lessons, (await ama.learning()).apps], [[], 3]);
});

test('without permission nothing is learned, and it can be taken back', async (t) => {
  const { person } = await serve(t);
  const ama = await person('ama@example.com');
  const ids = [];
  for (const name of ['one', 'two', 'three', 'four']) ids.push(await ama.app(name, { mayLearn: false }));
  for (const id of ids) await ama.say(id, 'wrong');
  const none = await ama.learning();
  assert.deepEqual([none.answers, none.unused, none.lessons, none.next], [0, 4, [], []]);
  assert.equal((await ama.ask('GET', `/scans/${ids[0]}`)).body.scan.mayLearn, false);
  const allow = (id, mayLearn) => ama.ask('PUT', `/scans/${id}/learning`, { mayLearn });
  for (const id of ids) assert.equal((await allow(id, true)).body.scan.mayLearn, true);
  assert.equal((await ama.learning()).lessons.length, 1);
  await allow(ids[3], false);
  assert.deepEqual([(await ama.learning()).lessons, (await ama.learning()).answers], [[], 3]);
  assert.equal((await allow(ids[0], 'yes')).status, 400);
  const kofi = await person('kofi@example.com');
  assert.equal((await kofi.ask('PUT', `/scans/${ids[0]}/learning`, { mayLearn: true })).status, 404);
});

test('several reports about one app count as one app, and share the permission', async (t) => {
  const { person, db } = await serve(t);
  const ama = await person('ama@example.com');
  const first = await ama.app('shop-v1', { mayLearn: false });
  await ama.say(first, 'wrong');
  // Checked again under another name, and handed in once more under the same name.
  const second = await ama.app('shop-v2', { mayLearn: false, previousId: first });
  const third = await ama.app('Shop-V2', { mayLearn: false });
  await ama.say(third, 'wrong');
  const other = await ama.app('bakery', { mayLearn: false });
  await ama.say(other, 'wrong');
  await ama.ask('PUT', `/scans/${third}/learning`, { mayLearn: true });
  for (const [id, mayLearn] of [[first, true], [second, true], [third, true], [other, false]]) assert.equal((await db.scan(id, ama.userId)).mayLearn, mayLearn);
  const { answers, apps } = await ama.learning();
  assert.deepEqual([answers, apps], [1, 1]);
  // Taking the answer back in the newest report is what counts, whatever the older ones say.
  await ama.say(third, null);
  assert.equal((await ama.learning()).answers, 0);
});

test('on a server that others can reach, only the owner decides', async (t) => {
  const site = { PUBLIC_URL: 'https://sentinel.example.com' };
  const nobody = await serve(t, site);
  const guest = await nobody.person('guest@example.com');
  for (const name of ['one', 'two', 'three', 'four']) await guest.say(await guest.app(name), 'wrong');
  const seen = await guest.learning();
  assert.deepEqual([seen.mayDecide, seen.hasOwner, seen.lessons, seen.next, seen.answers], [false, false, [], [], 4]);
  assert.equal((await guest.ask('PUT', '/learning/lessons', { ids: ['image-no-alt|likely|html|other'], isUsed: true })).status, 403);

  const { person } = await serve(t, { ...site, OWNER_EMAIL: ' Boss@Example.com ' });
  const [boss, stranger] = [await person('boss@example.com'), await person('stranger@example.com')];
  for (const name of ['one', 'two', 'three', 'four']) await stranger.say(await stranger.app(name), 'wrong');
  assert.deepEqual([(await stranger.learning()).mayDecide, (await stranger.learning()).lessons], [false, []]);
  // Everybody is told what they are, right after signing in and later.
  const isOwner = async (who) => (await who.ask('GET', '/auth/me')).body.user.isOwner;
  assert.deepEqual([await isOwner(boss), await isOwner(stranger), await isOwner(guest)], [true, false, false]);
  const { mayDecide, lessons: [lesson] } = await boss.learning();
  assert.deepEqual([mayDecide, lesson.people], [true, 1]);
  assert.equal((await stranger.ask('PUT', '/learning/lessons', { ids: [lesson.id], isUsed: true })).status, 403);
  assert.equal((await boss.ask('PUT', '/learning/lessons', { ids: [lesson.id], isUsed: true })).status, 200);
  assert.equal((await stranger.learning()).lessons.length, 1, 'everybody can see what is in use');
});

test('a flaw that was missed goes on the list, for its writer and the owner', async (t) => {
  const { person } = await serve(t, { PUBLIC_URL: 'https://sentinel.example.com', OWNER_EMAIL: 'boss@example.com' });
  const [boss, ama, kofi] = [await person('boss@example.com'), await person('ama@example.com'), await person('kofi@example.com')];
  const id = await ama.app('shop', { mayLearn: false });
  const note = (body, who = ama) => who.ask('POST', `/scans/${id}/missed`, body);
  assert.equal((await note({ text: 'The login has an easy password' })).status, 403);
  await ama.ask('PUT', `/scans/${id}/learning`, { mayLearn: true });
  assert.equal((await note({ text: 'too short' })).status, 400);
  assert.equal((await note({ text: { a: 1 } })).status, 400);
  assert.equal((await note({ text: 'The login has an easy password' }, kofi)).status, 404);
  const madeUp = ['Kumasi', 2031, 'rain'].join('-');
  assert.equal((await note({ text: `The first account has password = '${madeUp}'`, place: 'schema.sql' })).status, 201);
  assert.equal((await note({ text: 'Second note, without a place' })).status, 201);
  const [mine, owners, others] = [await ama.learning(), await boss.learning(), await kofi.learning()];
  assert.deepEqual(mine.missed.map((m) => [m.app, m.place ?? 'no place']).sort(), [['shop', 'no place'], ['shop', 'schema.sql']]);
  assert.deepEqual([owners.missed.length, owners.missed[0].app, others.missed], [2, null, []]);
  assert.ok(!JSON.stringify(owners).includes('Kumasi'), 'passwords are blanked out');
  const [first, second] = owners.missed;
  assert.equal((await kofi.ask('DELETE', `/learning/missed/${first.id}`)).status, 404);
  assert.equal((await boss.ask('DELETE', `/learning/missed/${first.id}`)).body.learning.missed.length, 1);
  assert.equal((await ama.ask('DELETE', `/learning/missed/${second.id}`)).body.learning.missed.length, 0);
  // Without the permission, the notes about this app are not shown any more. Without the report, they are gone.
  await note({ text: 'One more flaw that was missed' });
  await ama.ask('PUT', `/scans/${id}/learning`, { mayLearn: false });
  assert.equal((await boss.learning()).missed.length, 0);
  await ama.ask('PUT', `/scans/${id}/learning`, { mayLearn: true });
  assert.equal((await boss.learning()).missed.length, 1);
  await ama.ask('DELETE', `/scans/${id}`);
  assert.equal((await boss.learning()).missed.length, 0);
});

test('a database of an earlier version keeps its reports and marks', async () => {
  const dataDir = await mkdtemp(path.join(dir, 'old-'));
  const old = new DatabaseSync(path.join(dataDir, 'sentinel.sqlite'));
  old.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
    CREATE TABLE scans (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL, kind TEXT NOT NULL, target TEXT, site TEXT, previous_id TEXT,
      status TEXT NOT NULL, error TEXT, summary TEXT, report BLOB, created_at INTEGER NOT NULL, finished_at INTEGER
    ) STRICT;
    CREATE TABLE hidden (scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE, key TEXT NOT NULL, PRIMARY KEY (scan_id, key)) STRICT;
    INSERT INTO users VALUES ('u1', 'ama@example.com', 'x', 1), ('u2', 'kofi@example.com', 'x', 1);
    INSERT INTO scans (id, user_id, name, kind, status, created_at) VALUES ('s1', 'u1', 'Shop', 'zip', 'done', 10), ('s2', 'u1', 'shop', 'zip', 'done', 20), ('s3', 'u2', 'Shop', 'zip', 'done', 30);
    INSERT INTO hidden VALUES ('s1', 'no-tests'), ('s1', 'old-package#left-pad'), ('s3', 'no-tests');
  `);
  old.close();
  // Opening it a second time changes nothing.
  for (let i = 0; i < 2; i++) {
    const db = await openDatabase({ dataDir });
    try {
      assert.deepEqual(await db.answers('s1'), { 'no-tests': 'fine', 'old-package#left-pad': 'fine' });
      assert.deepEqual(await db.answers('s2'), {});
      assert.deepEqual((await db.scans('u1')).map((s) => [s.id, s.mayLearn]), [['s2', false], ['s1', false]]);
      assert.deepEqual(await db.evidence(), []);
      // Reports about one app belong together, for each person apart.
      await db.setMayLearn('s2', true);
      assert.deepEqual([(await db.scan('s1', 'u1')).mayLearn, (await db.scan('s3', 'u2')).mayLearn], [true, false]);
      assert.deepEqual((await db.evidence()).map((e) => [e.app, e.key, e.rule, e.answer]), [['s1', 'no-tests', 'no-tests', 'fine'], ['s1', 'old-package#left-pad', 'old-package', 'fine']]);
      await db.setMayLearn('s2', false);
    } finally {
      await db.close();
    }
  }
});
