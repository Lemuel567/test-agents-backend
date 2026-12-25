// The container, run the way a hosting company does: 512 MB of memory, a disk of its own and a public name.
// Build it first (docker build -t sentinel .) and run this test with SENTINEL_IMAGE=sentinel.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { zipSync } from 'fflate';
import { APP, PASSWORD, tidyUp, wait } from './own-server.js';

const image = process.env.SENTINEL_IMAGE;
const NAME = `sentinel-test-${process.pid}`;
const PUBLIC = 'sentinel.up.railway.app';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const run = () => docker('run', '-d', '--name', NAME, '--memory', '512m', '--memory-swap', '512m', '-p', '127.0.0.1::8080', '-v', `${NAME}:/data`,
  '-e', 'PORT=8080', '-e', 'RAILWAY_ENVIRONMENT_NAME=production', '-e', `RAILWAY_PUBLIC_DOMAIN=${PUBLIC}`, '-e', 'RAILWAY_VOLUME_MOUNT_PATH=/data', '-e', 'SENTINEL_NPM_URL=http://127.0.0.1:1', image);

// What a visitor sends reaches the container through the entrance of the hosting company.
function ask(method, address, { body, type, cookie, host = PUBLIC } = {}) {
  const port = docker('port', NAME, '8080').split(':').pop();
  return new Promise((resolve, reject) => {
    const headers = { host, origin: `https://${PUBLIC}`, 'x-forwarded-for': '198.51.100.7, 100.64.0.3', 'x-forwarded-proto': 'https', ...(cookie && { cookie }), ...(body && { 'content-type': type ?? 'application/json', 'content-length': body.length }) };
    const request = http.request({ host: '127.0.0.1', port, method, path: address, headers }, (res) => {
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
}
const send = (address, body, cookie) => ask('POST', address, { body: Buffer.from(JSON.stringify(body)), cookie });
async function isReady() {
  for (let i = 0; i < 100; i++) {
    const answer = await ask('GET', '/api/health', { host: 'health.host.example' }).catch(() => null);
    if (answer?.status === 200) return;
    await wait(100);
  }
  throw new Error(`The container does not answer:\n${docker('logs', NAME)}`);
}

before(() => image && run());
after(async () => {
  if (image) {
    docker('rm', '-f', NAME);
    docker('volume', 'rm', NAME);
  }
  await tidyUp();
});

test('the container works on a small server, and keeps everything when it is replaced', { skip: image ? false : 'SENTINEL_IMAGE is not set', timeout: 120_000 }, async () => {
  await isReady();
  const page = await ask('GET', '/');
  assert.deepEqual([page.status, /<div id="root">/.test(page.text)], [200, true]);
  assert.equal((await ask('GET', '/', { host: 'other.example' })).status, 421);

  const account = { email: 'ama@example.com', password: PASSWORD };
  const signUp = await send('/api/auth/register', account);
  assert.equal(signUp.status, 201);
  assert.match(signUp.headers['set-cookie'][0], /; Secure/);
  let cookie = signUp.headers['set-cookie'][0].split(';')[0];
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

  // It runs as an ordinary user without special rights.
  const status = docker('exec', NAME, 'cat', '/proc/1/status');
  assert.match(status, /^Uid:\s+1000\s/m);
  assert.match(status, /^CapEff:\s+0+$/m);
  assert.match(status, /^NoNewPrivs:\s+1$/m);
  assert.match(docker('logs', NAME), new RegExp(`running at https://${PUBLIC}\\nChecks: 1 at a time`));

  // A new version is a new container with the same disk.
  docker('stop', NAME);
  assert.equal(docker('inspect', '-f', '{{.State.ExitCode}}', NAME), '0');
  docker('rm', NAME);
  run();
  await isReady();
  cookie = (await send('/api/auth/login', account)).headers['set-cookie'][0].split(';')[0];
  assert.deepEqual((await ask('GET', '/api/scans', { cookie })).body.scans.map((s) => [s.id, s.status]), [[id, 'done']]);
});
