// SENTINEL on a server on the internet: strangers sign up, memory and disk are small, and proxies stand in front.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, test } from 'node:test';
import { zipSync } from 'fflate';
import { clientOf, isRightPassword } from '../src/auth.js';
import { memoryHere, readConfig } from '../src/config.js';
import { projectFromGithub } from '../src/engine/source.js';
import { HttpError } from '../src/http-error.js';
import { APP, dir, PASSWORD, startServer, tidyUp, wait, worker } from './own-server.js';

const MB = 1024 * 1024;
const RENDER = { HOST: '0.0.0.0', MEMORY_MB: '512', RENDER: 'true', RENDER_EXTERNAL_URL: 'https://sentinel-a1b2.onrender.com' };
const waits = () => worker('waits-online', "process.on('message', () => process.send({ type: 'progress', percent: 7, step: 'Reading' })); setInterval(() => {}, 1000);");
after(tidyUp);

test('a small server gets settings that fit it, and knows its own address', () => {
  const small = readConfig(RENDER, []);
  assert.equal(small.publicUrl.origin, 'https://sentinel-a1b2.onrender.com');
  assert.deepEqual([small.isPrivate, small.isSecure, small.maxRunning, small.checkMemory, small.maxUpload, small.maxReports], [false, true, 1, 252, 25 * MB, 100]);
  // A slow server gets more time, but not more than it stays awake without visitors.
  assert.deepEqual([small.maxMinutes, small.maxSilence], [14, 240]);
  assert.equal(readConfig({ ...RENDER, MAX_MINUTES: '30' }, []).maxMinutes, 30);
  assert.equal(readConfig({ ...RENDER, PUBLIC_URL: 'https://sentinel.example.com' }, []).publicUrl.host, 'sentinel.example.com');
  const computer = readConfig({ MEMORY_MB: '16000' }, []);
  assert.deepEqual([computer.isPrivate, computer.isSecure, computer.maxRunning, computer.checkMemory, computer.maxUpload, computer.maxReports, computer.maxMinutes, computer.databaseUrl], [true, false, 2, 2048, 100 * MB, Infinity, 6, null]);
});

test('the address of a database is taken as it was copied, and never repeated in a message', () => {
  const address = 'postgresql://sentinel_owner:npg_Made-Up1@ep-made-up-a1b2-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
  for (const copied of [address, ` ${address}\n`, `psql '${address}'`, `"${address}"`, `DATABASE_URL="${address}"`]) assert.equal(readConfig({ DATABASE_URL: copied }, []).databaseUrl.href, address);
  for (const wrong of ['npg_Made-Up1', 'https://npg_Made-Up1@neon.tech', 'postgresql://npg_Made-Up1/neondb', 'postgresql://owner:npg_Made-Up1@host']) {
    assert.throws(() => readConfig({ DATABASE_URL: wrong }, []), (err) => /DATABASE_URL has to look like/.test(err.message) && !err.message.includes('npg_Made-Up1'));
  }
});

test('a free database of Render is only a trial, and one that lasts takes its place', async () => {
  const [trial, lasting] = ['postgresql://sentinel:made-up@dpg-made-up-a/sentinel_db', 'postgresql://owner:made-up@ep-made-up.eu-central-1.aws.neon.tech/neondb?sslmode=require'];
  const plan = (env) => {
    const c = readConfig(env, []);
    return [c.databaseUrl?.href, c.trialDays, c.moveFrom?.href, c.databasePatience];
  };
  assert.deepEqual(plan({ ...RENDER, TRIAL_DATABASE_URL: trial }), [trial, 30, undefined, 600]);
  assert.deepEqual(plan({ ...RENDER, TRIAL_DATABASE_URL: trial, DATABASE_URL: lasting }), [lasting, null, trial, 600]);
  assert.deepEqual(plan({ DATABASE_URL: lasting }), [lasting, null, undefined, 10]);
  assert.throws(() => readConfig({ TRIAL_DATABASE_URL: 'made-up' }, []), /^Error: TRIAL_DATABASE_URL has to look like/);

  // People are told, before they make an account and afterwards.
  const kept = async (more) => {
    const s = await startServer({ env: RENDER, ...more });
    try {
      const someone = s.person();
      const [before] = [(await someone.get('/auth/me')).body.settings.keptUntil, await someone.signUp()];
      assert.equal((await someone.get('/auth/me')).body.settings.keptUntil, before);
      return before;
    } finally {
      await s.stop();
    }
  };
  const days = ((await kept({ trialDays: 30 })) - Date.now()) / 86_400_000;
  assert.ok(days > 28.99 && days <= 29, `${days}`);
  // It is still there after that day, so someone must have kept it.
  assert.deepEqual([await kept({ trialDays: 1 }), await kept({})], [null, null]);
});

test('the memory of a container counts, and not that of the whole machine', () => {
  const GB = 1024 * MB;
  assert.equal(memoryHere(false, 0, 16 * GB), 16 * 1024);
  assert.equal(memoryHere(false, 2 ** 63, 16 * GB), 16 * 1024);
  assert.equal(memoryHere(false, 512 * MB, 16 * GB), 512);
  assert.equal(memoryHere(true, 2 * GB, 256 * GB), 2048);
  // A hosting company that does not say how much there is.
  assert.equal(memoryHere(true, 0, 256 * GB), 512);
  assert.equal(memoryHere(true, 2 ** 63, 256 * GB), 512);
});

test('it only answers to its own name, and only passes the cookie on through HTTPS', async () => {
  const s = await startServer({ env: RENDER });
  try {
    const { answer } = await s.person().signUp();
    assert.match(answer.set, /; Secure/);
    const ask = (host, address = '/api/fields') => new Promise((resolve) => http.get({ port: new URL(s.base).port, host: '127.0.0.1', path: address, headers: { host } }, (res) => resolve(res.resume().statusCode)));
    assert.deepEqual([await ask('sentinel-a1b2.onrender.com'), await ask('other.onrender.com'), await ask('sentinel-a1b2.onrender.com.evil.example'), await ask('other.onrender.com', '/api/health')], [200, 421, 421, 200]);
  } finally {
    await s.stop();
  }
});

test('a shared link shows a picture, and every page of the app is known', async () => {
  const frontend = path.join(dir, 'pages');
  await mkdir(frontend, { recursive: true });
  await writeFile(path.join(frontend, 'index.html'), '<!doctype html><title>SENTINEL</title><meta property="og:image" content="/preview.png" />');
  await writeFile(path.join(frontend, 'preview.png'), 'a picture');
  const ask = async (env, address) => {
    const s = await startServer({ env: { ...env, FRONTEND_DIR: frontend } });
    try {
      const host = env.RENDER_EXTERNAL_URL ? 'sentinel-a1b2.onrender.com' : undefined;
      const get = (a) => new Promise((resolve, reject) => http.get({ port: new URL(s.base).port, host: '127.0.0.1', path: a, headers: host && { host } }, async (res) => resolve({ status: res.statusCode, type: res.headers['content-type'], cache: res.headers['cache-control'], text: (await res.toArray()).join('') })).on('error', reject));
      return await Promise.all([].concat(address).map(get));
    } finally {
      await s.stop();
    }
  };
  const [start, example, missing, picture] = await ask(RENDER, ['/', '/example', '/not-a-page', '/preview.png']);
  // Other sites only show a picture with a whole address. On someone's own computer there is no address to share.
  assert.match(start.text, /content="https:\/\/sentinel-a1b2\.onrender\.com\/preview\.png"/);
  assert.deepEqual([start.status, start.type, start.cache, example.status, missing.status, picture.status], [200, 'text/html; charset=utf-8', 'no-cache', 200, 404, 200]);
  assert.match((await ask({}, '/'))[0].text, /content="\/preview\.png"/);
});

test('limits count for each visitor, whatever proxies stand in between', { timeout: 30_000 }, async () => {
  const signUp = async (s, from, more) => (await s.person().ask('POST', '/auth/register', { email: `p${Math.random().toString(36).slice(2)}@example.com`, password: PASSWORD }, { 'x-forwarded-for': from, ...more })).status;
  // Render writes the visitor into a header of its own. In the usual one, anybody can add addresses at the front.
  const hosted = await startServer({ env: RENDER, signUpsPerHour: 1 });
  // A single proxy adds the visitor at the end. What stands before that was made up by the visitor.
  const own = await startServer({ env: { PUBLIC_URL: 'https://sentinel.example.com' }, signUpsPerHour: 1 });
  // Without a proxy, nobody can be believed.
  const none = await startServer({ signUpsPerHour: 1 });
  try {
    const visitor = (address) => ({ 'cf-connecting-ip': address });
    assert.deepEqual([await signUp(hosted, '1.1.1.1', visitor('198.51.100.1')), await signUp(hosted, '2.2.2.2', visitor('198.51.100.1')), await signUp(hosted, '1.1.1.1', visitor('198.51.100.2')), await signUp(hosted, '1.1.1.1', visitor('2001:db8::1'))], [201, 429, 201, 201]);
    // Without that header, or with nonsense in it, all count as one.
    assert.deepEqual([await signUp(hosted, '3.3.3.3'), await signUp(hosted, '4.4.4.4', visitor('nonsense'))], [201, 429]);
    assert.deepEqual([await signUp(own, '1.1.1.1, 198.51.100.1'), await signUp(own, '2.2.2.2, 198.51.100.1'), await signUp(own, '198.51.100.2')], [201, 429, 201]);
    assert.deepEqual([await signUp(none, '198.51.100.1'), await signUp(none, '198.51.100.2', visitor('198.51.100.2'))], [201, 429]);
  } finally {
    await Promise.all([hosted.stop(), own.stop(), none.stop()]);
  }
});

test('one connection with many IPv6 addresses counts once', () => {
  const of = (ip) => clientOf({ ip });
  assert.equal(of('203.0.113.9'), '203.0.113.9');
  assert.equal(of('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(of('2001:db8:12:34::1'), of('2001:DB8:12:34:aaaa:bbbb:cccc:dddd'));
  assert.equal(of('2001:db8:0012:34::1'), of('2001:db8:12:34:0:0:0:2'));
  assert.notEqual(of('2001:db8:12:34::1'), of('2001:db8:12:35::1'));
  assert.equal(of('::1'), '0:0:0:0::/64');
  assert.equal(of('fe80::1%eth0'), 'fe80:0:0:0::/64');
  assert.equal(clientOf({}), '');
});

test('guessing one password from many connections is slowed down as well', { timeout: 60_000 }, async () => {
  const s = await startServer({ env: RENDER, guessesPerAccount: 10 });
  try {
    const { email } = await s.person().signUp();
    const guess = async (n, password = 'wrong password') => (await s.person().ask('POST', '/auth/login', { email, password }, { 'cf-connecting-ip': `198.51.100.${n}` })).status;
    const all = await Promise.all(Array.from({ length: 14 }, (_, n) => guess(n)));
    assert.deepEqual([all.filter((x) => x === 401).length, all.filter((x) => x === 429).length], [10, 4]);
    assert.equal(await guess(200, PASSWORD), 429);
  } finally {
    await s.stop();
  }
});

test('a flood of sign-ins gets a clear answer instead of taking all the memory', { timeout: 30_000 }, async () => {
  const all = await Promise.allSettled(Array.from({ length: 45 }, () => isRightPassword('wrong password', null)));
  const turnedAway = all.filter((r) => r.status === 'rejected');
  assert.deepEqual([turnedAway.length, ...new Set(turnedAway.map((r) => r.reason.status))], [5, 503]);
  assert.equal(await isRightPassword('wrong password', null), false);
});

test('a full disk, too many reports and a crowd get a clear answer', { timeout: 30_000 }, async () => {
  const s = await startServer({ env: RENDER, maxWaiting: 2, maxReports: 4, workerFile: await waits() });
  try {
    const [ama, kofi, efua] = [s.person(), s.person(), s.person()];
    for (const p of [ama, kofi, efua]) await p.signUp();
    const room = s.db.room;
    assert.ok((await room()) > 100 * MB);
    s.db.room = async () => 10 * MB;
    const full = await ama.upload(APP);
    assert.deepEqual([full.status, /full/.test(full.body.error)], [507, true]);
    assert.equal((await s.person().post('/auth/register', { email: 'late@example.com', password: PASSWORD })).status, 507);
    s.db.room = room;
    // One runs, two wait. Then it is too much for one more person.
    assert.deepEqual([(await ama.upload(APP)).status, (await ama.upload(APP)).status, (await kofi.upload(APP)).status], [201, 201, 201]);
    const crowd = await efua.upload(APP);
    assert.deepEqual([crowd.status, /few minutes/.test(crowd.body.error)], [503, true]);
    const { id } = await s.db.userByEmail((await kofi.get('/auth/me')).body.user.email);
    for (let i = 0; i < 3; i++) await s.db.addScan({ id: `old-${i}`, userId: id, name: 'Old', kind: 'zip' });
    const many = await kofi.upload(APP);
    assert.deepEqual([many.status, /4 reports/.test(many.body.error)], [409, true]);
  } finally {
    await s.stop();
  }
});

test('uploads that are still on their way count too', { timeout: 30_000 }, async () => {
  const s = await startServer({ workerFile: await waits() });
  try {
    const p = s.person();
    const { answer } = await p.signUp();
    const slow = Array.from({ length: 3 }, () => {
      const request = http.request(`${s.base}/api/scans/upload?mayTest=1`, { method: 'POST', headers: { origin: s.base, cookie: answer.set.split(';')[0], 'content-type': 'application/zip', 'content-length': 5000 } });
      request.on('error', () => {});
      request.write('PK');
      return request;
    });
    await wait(300);
    assert.equal((await p.upload(APP)).status, 429);
    for (const request of slow) request.destroy();
    await wait(300);
    assert.equal((await p.upload(APP)).status, 201);
  } finally {
    await s.stop();
  }
});

test('a check that is locked in cannot reach the accounts, and still makes a report', { timeout: 60_000 }, async () => {
  const nosy = new URL('./nosy-worker.js', import.meta.url);
  const [open, locked, real] = [await startServer({ workerFile: nosy }), await startServer({ workerFile: nosy, env: { LOCK_CHECKS: '1' } }), await startServer({ env: { ...RENDER, LOCK_CHECKS: '1' } })];
  const check = async (s) => {
    const p = s.person();
    await p.signUp();
    if (s.config.databaseUrl) await writeFile(path.join(s.config.dataDir, 'sentinel.sqlite'), 'There is always a file here to try.');
    return { p, scan: await p.finished((await p.upload(APP)).body.scan.id) };
  };
  try {
    assert.equal((await check(open)).scan.error, 'upload: yes, accounts: yes, folder: yes, write: yes, program: yes');
    assert.equal((await check(locked)).scan.error, 'upload: yes, accounts: ERR_ACCESS_DENIED, folder: ERR_ACCESS_DENIED, write: ERR_ACCESS_DENIED, program: ERR_ACCESS_DENIED');
    const { p, scan } = await check(real);
    assert.equal(scan.status, 'done');
    const { report } = (await p.get(`/scans/${scan.id}/report`)).body;
    assert.ok(report.findings.some((f) => f.key.startsWith('command-injection')));
    assert.deepEqual(report.coverage.filter((c) => /crashed|problem of its own/.test(c.why ?? '')), []);
  } finally {
    await Promise.all([open.stop(), locked.stop(), real.stop()]);
  }
});

test('a report that cannot be saved does not stay open forever', { timeout: 30_000 }, async () => {
  const s = await startServer({ workerFile: await worker('finishes', "process.on('message', () => process.send({ type: 'done', report: { app: { name: 'Shop' } } }));") });
  try {
    const p = s.person();
    await p.signUp();
    const scan = await p.finished((await p.upload(APP)).body.scan.id);
    assert.deepEqual([scan.status, /could not be saved/.test(scan.error)], ['failed', true]);
  } finally {
    await s.stop();
  }
});

test('a report is not lost when the database is away for a moment', { timeout: 60_000 }, async () => {
  const s = await startServer({ savePauses: [0.05, 0.05] });
  const { finish } = s.db;
  const away = (count, work) => async (...details) => {
    if (count-- > 0) throw new HttpError(503, 'away');
    return work(...details);
  };
  try {
    const p = s.person();
    await p.signUp();
    s.db.finish = away(2, finish);
    assert.equal((await p.finished((await p.upload(APP)).body.scan.id)).status, 'done');
    // After three tries it is over. The next check can start all the same.
    s.db.finish = away(3, finish);
    const lost = await p.finished((await p.upload(APP)).body.scan.id);
    assert.deepEqual([lost.status, /could not be saved/.test(lost.error)], ['failed', true]);
    s.db.finish = finish;
    assert.equal((await p.finished((await p.upload(APP)).body.scan.id)).status, 'done');
  } finally {
    await s.stop();
  }
});

test('a server that is stopped still saves a result that is on its way', { timeout: 60_000 }, async () => {
  const s = await startServer();
  const { finish } = s.db;
  const p = s.person();
  const { email } = await p.signUp();
  const { id: userId } = await s.db.userByEmail(email);
  let saved = null;
  const isSaving = new Promise((resolve) => {
    s.db.finish = async (...details) => {
      resolve();
      await wait(300);
      await finish(...details);
      saved = (await s.db.scan(details[0], userId)).status;
    };
  });
  await p.upload(APP);
  await isSaving;
  await s.stop();
  assert.equal(saved, 'done');
});

test('code from GitHub may not be larger than an upload', async (t) => {
  const zip = zipSync(APP);
  t.mock.method(globalThis, 'fetch', async () => new Response(zip));
  assert.equal((await projectFromGithub({ owner: 'a', repo: 'shop' }, { maxZip: zip.length })).name, 'shop');
  await assert.rejects(projectFromGithub({ owner: 'a', repo: 'shop' }, { maxZip: zip.length - 1 }), /larger than/);
});
