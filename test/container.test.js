// The container, run the way a hosting company does: 512 MB of memory and a public name.
// Build it first (docker build -t sentinel .) and run this test with SENTINEL_IMAGE=sentinel.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import http from 'node:http';
import { after, test } from 'node:test';
import { zipSync } from 'fflate';
import { APP, newDatabase, PASSWORD, tidyUp, wait } from './own-server.js';

const image = process.env.SENTINEL_IMAGE;
const skip = image ? false : 'SENTINEL_IMAGE is not set';
const NAME = `sentinel-test-${process.pid}`;
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const settings = (env) => Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]);

// What a visitor sends reaches the container through the entrance of the hosting company.
function visitorOf(name, address) {
  const ask = (method, path, { body, type, cookie, host = address } = {}) => {
    const port = docker('port', name, '8080').split(':').pop();
    return new Promise((resolve, reject) => {
      const headers = { host, origin: `https://${address}`, 'x-forwarded-for': '198.51.100.7, 100.64.0.3', 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-proto': 'https', ...(cookie && { cookie }), ...(body && { 'content-type': type ?? 'application/json', 'content-length': body.length }) };
      const request = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
        const parts = [];
        res.on('data', (part) => parts.push(part));
        res.on('end', () => {
          const text = Buffer.concat(parts).toString();
          resolve({ status: res.statusCode, headers: res.headers, text, body: /json/.test(res.headers['content-type'] ?? '') ? JSON.parse(text) : null });
        });
      });
      request.on('error', reject);
      request.end(body);
    });
  };
  return {
    ask,
    send: (path, body, cookie) => ask('POST', path, { body: Buffer.from(JSON.stringify(body)), cookie }),
    async isReady() {
      for (let i = 0; i < 100; i++) {
        const answer = await ask('GET', '/api/health', { host: 'health.host.example' }).catch(() => null);
        if (answer?.status === 200) return;
        await wait(100);
      }
      throw new Error(`The container does not answer:\n${docker('logs', name)}`);
    },
  };
}

const account = { email: 'ama@example.com', password: PASSWORD };
const start = (name, options) => docker('run', '-d', '--name', name, '--memory', '512m', '--memory-swap', '512m', '-p', '127.0.0.1::8080', ...options, ...settings({ PORT: 8080, SENTINEL_NPM_URL: 'http://127.0.0.1:1' }), image);

// Makes an account and has an app checked.
async function useIt({ ask, send, isReady }) {
  await isReady();
  const page = await ask('GET', '/');
  assert.deepEqual([page.status, /<div id="root">/.test(page.text)], [200, true]);
  assert.equal((await ask('GET', '/', { host: 'other.example' })).status, 421);

  const signUp = await send('/api/auth/register', account);
  assert.equal(signUp.status, 201, signUp.text);
  assert.match(signUp.headers['set-cookie'][0], /; Secure/);
  const cookie = signUp.headers['set-cookie'][0].split(';')[0];
  const { id } = (await ask('POST', '/api/scans/upload?name=Shop.zip&mayTest=1', { body: Buffer.from(zipSync(APP)), type: 'application/zip', cookie })).body.scan;
  let scan;
  do {
    await wait(200);
    ({ scan } = (await ask('GET', `/api/scans/${id}`, { cookie })).body);
  } while (!/done|failed/.test(scan.status));
  assert.equal(scan.status, 'done', scan.error);
  const { report } = (await ask('GET', `/api/scans/${id}/report`, { cookie })).body;
  assert.ok(report.findings.some((f) => f.key.startsWith('command-injection')));
  assert.deepEqual(report.coverage.filter((c) => /crashed|memory|problem of its own/.test(c.why ?? '')), []);
  return id;
}

// Uses the container like a person does, and then puts a new one in its place, as every update does.
async function useAndReplace(name, address, options, later = options) {
  const visitor = visitorOf(name, address);
  start(name, options);
  const id = await useIt(visitor);

  // It runs as an ordinary user without special rights, who cannot change the program.
  const status = docker('exec', name, 'cat', '/proc/1/status');
  assert.match(status, /^Uid:\s+1000\s/m);
  assert.match(status, /^CapEff:\s+0+$/m);
  assert.match(status, /^NoNewPrivs:\s+1$/m);
  assert.equal(docker('exec', '--user', 'node', name, 'find', '/app', '-writable', '!', '-type', 'l', '-print', '-quit'), '');
  assert.match(docker('logs', name), new RegExp(`running at https://${address}\\nIt listens at 0\\.0\\.0\\.0, port \\d+\\.\\nChecks: 1 at a time`));

  docker('stop', name);
  assert.equal(docker('inspect', '-f', '{{.State.ExitCode}}', name), '0');
  docker('rm', name);
  start(name, later);
  await visitor.isReady();
  const cookie = (await visitor.send('/api/auth/login', account)).headers['set-cookie'][0].split(';')[0];
  assert.deepEqual((await visitor.ask('GET', '/api/scans', { cookie })).body.scans.map((s) => [s.id, s.status]), [[id, 'done']]);
}

after(async () => {
  if (image) {
    for (const name of [`${NAME}-disk`, `${NAME}-render`, `${NAME}-strict`]) spawnSync('docker', ['rm', '-f', name]);
    spawnSync('docker', ['volume', 'rm', NAME]);
  }
  await tidyUp();
});

test('the container works on a small server with a disk, and keeps everything when it is replaced', { skip, timeout: 120_000 }, async () => {
  await useAndReplace(`${NAME}-disk`, 'sentinel.example.com', ['-v', `${NAME}:/data`, ...settings({ PUBLIC_URL: 'https://sentinel.example.com' })]);
});

test('on Render, its own free database keeps everything, until it all moves to one that lasts', { skip: skip || (process.env.TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL is not set'), timeout: 120_000 }, async () => {
  // Inside its network, Render names a database without a dot.
  const [trial, lasting] = [await newDatabase(), await newDatabase()];
  Object.assign(trial, { protocol: 'postgresql:', hostname: 'dpg-made-up-a' });
  Object.assign(lasting, { hostname: 'database.example.com' });
  lasting.searchParams.set('sslmode', 'disable');
  const render = (env) => ['--add-host', 'dpg-made-up-a:host-gateway', '--add-host', 'database.example.com:host-gateway', ...settings({ RENDER: 'true', RENDER_EXTERNAL_URL: 'https://sentinel.onrender.com', TRIAL_DATABASE_URL: trial.href, ...env })];
  await useAndReplace(`${NAME}-render`, 'sentinel.onrender.com', render({}), render({ DATABASE_URL: lasting.href }));
  assert.match(docker('logs', `${NAME}-render`), /^Everything moved to the new database\. Accounts: 1, reports: 1\.$/m);
});

test('it also works where a container may not change its user', { skip, timeout: 120_000 }, async () => {
  const name = `${NAME}-strict`;
  start(name, ['--cap-drop', 'ALL', ...settings({ PUBLIC_URL: 'https://sentinel.example.com' })]);
  await useIt(visitorOf(name, 'sentinel.example.com'));
  assert.match(spawnSync('docker', ['logs', name], { encoding: 'utf8' }).stderr, /goes on as root of its container/);
});

// Hosting companies often build a container on another model of processor than it runs on. Node alone would compile everything again there.
test('what Node compiled while the container was built is used on every model of processor', { skip }, () => {
  const load = 'NODE_DEBUG_NATIVE=COMPILE_CACHE node -e "import(\'/app/src/job.js\')" 2>&1 | grep -c "was accepted"';
  const { stdout } = spawnSync('docker', ['run', '--rm', '--entrypoint', 'sh', ...settings({ LOAD: load }), image, '-c', 'cd /app/cache && mv * elsewhere && start-sentinel sh -c "$LOAD"'], { encoding: 'utf8' });
  assert.ok(Number(stdout) > 300, `${stdout} parts were used`);
});

test('on Render, it does not start without that database', { skip }, () => {
  const { status, stderr } = spawnSync('docker', ['run', '--rm', ...settings({ RENDER: 'true', RENDER_EXTERNAL_URL: 'https://sentinel.onrender.com', PORT: 8080 }), image], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /DATABASE_URL is missing/);
});
