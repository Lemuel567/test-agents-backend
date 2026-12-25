// SENTINEL on a server on the internet: strangers sign up, memory and disk are small, and proxies stand in front.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, test } from 'node:test';
import { zipSync } from 'fflate';
import { clientOf, isRightPassword } from '../src/auth.js';
import { memoryHere, readConfig } from '../src/config.js';
import { projectFromGithub } from '../src/engine/source.js';
import { APP, PASSWORD, startServer, tidyUp, wait, worker } from './own-server.js';

const MB = 1024 * 1024;
const RAILWAY = { HOST: '0.0.0.0', MEMORY_MB: '512', RAILWAY_ENVIRONMENT_NAME: 'production', RAILWAY_PUBLIC_DOMAIN: 'sentinel.up.railway.app' };
const waits = () => worker('waits-online', "process.on('message', () => process.send({ type: 'progress', percent: 7, step: 'Reading' })); setInterval(() => {}, 1000);");
after(tidyUp);

test('a small server gets settings that fit it, and knows its own address', () => {
  const small = readConfig(RAILWAY, []);
  assert.equal(small.publicUrl.origin, 'https://sentinel.up.railway.app');
  assert.deepEqual([small.isPrivate, small.maxRunning, small.checkMemory, small.maxUpload, small.maxReports, small.losesData], [false, 1, 252, 25 * MB, 100, true]);
  assert.equal(readConfig({ ...RAILWAY, RAILWAY_VOLUME_MOUNT_PATH: '/data' }, []).losesData, false);
  assert.equal(readConfig({ ...RAILWAY, PUBLIC_URL: 'https://sentinel.example.com' }, []).publicUrl.host, 'sentinel.example.com');
  const computer = readConfig({ MEMORY_MB: '16000' }, []);
  assert.deepEqual([computer.isPrivate, computer.maxRunning, computer.checkMemory, computer.maxUpload, computer.maxReports, computer.losesData], [true, 2, 2048, 100 * MB, Infinity, false]);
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

test('on Railway it answers to its new name before the next update, and only passes the cookie on through HTTPS', async () => {
  const { RAILWAY_PUBLIC_DOMAIN, ...early } = RAILWAY;
  const s = await startServer({ env: early });
  try {
    const { answer } = await s.person().signUp();
    assert.match(answer.set, /; Secure/);
    const ask = (host) => new Promise((resolve) => http.get({ port: new URL(s.base).port, host: '127.0.0.1', path: '/api/fields', headers: { host } }, (res) => resolve(res.resume().statusCode)));
    assert.deepEqual([await ask(RAILWAY_PUBLIC_DOMAIN), await ask('other-name.up.railway.app'), await ask('up.railway.app.evil.example'), await ask('sentinel.example.com')], [200, 200, 421, 421]);
  } finally {
    await s.stop();
  }
});

test('limits count for each visitor, whatever proxies stand in between', { timeout: 30_000 }, async () => {
  const signUp = async (s, from) => (await s.person().ask('POST', '/auth/register', { email: `p${Math.random().toString(36).slice(2)}@example.com`, password: PASSWORD }, { 'x-forwarded-for': from })).status;
  // Railway puts the visitor first and its own machines after that.
  const hosted = await startServer({ env: RAILWAY, signUpsPerHour: 1 });
  // A single proxy adds the visitor at the end. What stands before that was made up by the visitor.
  const own = await startServer({ env: { PUBLIC_URL: 'https://sentinel.example.com' }, signUpsPerHour: 1 });
  // Without a proxy, nobody can be believed.
  const none = await startServer({ signUpsPerHour: 1 });
  try {
    assert.deepEqual([await signUp(hosted, '198.51.100.1, 100.64.0.3'), await signUp(hosted, '198.51.100.2, 100.64.0.3'), await signUp(hosted, '198.51.100.1, 100.64.0.4')], [201, 201, 429]);
    assert.deepEqual([await signUp(own, '1.1.1.1, 198.51.100.1'), await signUp(own, '2.2.2.2, 198.51.100.1'), await signUp(own, '198.51.100.2')], [201, 429, 201]);
    assert.deepEqual([await signUp(none, '198.51.100.1'), await signUp(none, '198.51.100.2')], [201, 429]);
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
  const s = await startServer({ env: RAILWAY, guessesPerAccount: 10 });
  try {
    const { email } = await s.person().signUp();
    const guess = async (n, password = 'wrong password') => (await s.person().ask('POST', '/auth/login', { email, password }, { 'x-forwarded-for': `198.51.100.${n}` })).status;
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
  const s = await startServer({ env: RAILWAY, maxWaiting: 2, maxReports: 4, workerFile: await waits() });
  try {
    const [ama, kofi, efua] = [s.person(), s.person(), s.person()];
    for (const p of [ama, kofi, efua]) await p.signUp();
    const room = s.db.room;
    assert.ok(room() > 0);
    s.db.room = () => 10 * MB;
    const full = await ama.upload(APP);
    assert.deepEqual([full.status, /full/.test(full.body.error)], [507, true]);
    assert.equal((await s.person().post('/auth/register', { email: 'late@example.com', password: PASSWORD })).status, 507);
    s.db.room = room;
    // One runs, two wait. Then it is too much for one more person.
    assert.deepEqual([(await ama.upload(APP)).status, (await ama.upload(APP)).status, (await kofi.upload(APP)).status], [201, 201, 201]);
    const crowd = await efua.upload(APP);
    assert.deepEqual([crowd.status, /few minutes/.test(crowd.body.error)], [503, true]);
    const { id } = s.db.userByEmail((await kofi.get('/auth/me')).body.user.email);
    for (let i = 0; i < 3; i++) s.db.addScan({ id: `old-${i}`, userId: id, name: 'Old', kind: 'zip' });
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
  const [open, locked, real] = [await startServer({ workerFile: nosy }), await startServer({ workerFile: nosy, env: { LOCK_CHECKS: '1' } }), await startServer({ env: { ...RAILWAY, LOCK_CHECKS: '1' } })];
  const check = async (s) => {
    const p = s.person();
    await p.signUp();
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

test('code from GitHub may not be larger than an upload', async (t) => {
  const zip = zipSync(APP);
  t.mock.method(globalThis, 'fetch', async () => new Response(zip));
  assert.equal((await projectFromGithub({ owner: 'a', repo: 'shop' }, { maxZip: zip.length })).name, 'shop');
  await assert.rejects(projectFromGithub({ owner: 'a', repo: 'shop' }, { maxZip: zip.length - 1 }), /larger than/);
});
