// Complete checks, from the app that was handed in to the report.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { runJob } from '../src/job.js';
import { startSites } from './sites.js';

let folder;
let sites;
before(async () => {
  process.env.SENTINEL_BROWSER = '/there/is/no/browser'; // The browser has its own tests.
  folder = await mkdtemp(path.join(tmpdir(), 'sentinel-job-'));
  await writeFile(path.join(folder, 'server.js'), "const express = require('express');\nconst app = express();\napp.get('/sum', (req, res) => { res.json(eval(req.query.sum)); });\napp.listen(process.env.PORT);\n");
  await writeFile(path.join(folder, 'package.json'), '{ "name": "shop", "scripts": { "start": "node server.js" }, "dependencies": { "express": "^5.0.0" } }');
  sites = await startSites();
});
after(async () => {
  delete process.env.SENTINEL_BROWSER;
  sites.stop();
  await rm(folder, { recursive: true, force: true });
});
const has = (report, rule) => report.findings.some((f) => f.rule === rule);
const statusOf = (report, id) => report.coverage.find((c) => c.id === id)?.status;

test('code and live site end up in one report', { timeout: 60_000 }, async () => {
  const percents = [];
  const report = await runJob({ folder, site: sites.flawed, name: 'shop' }, { online: false, allowLocal: true, onProgress: async (percent) => percents.push(percent) });
  assert.ok(has(report, 'code-from-input') && has(report, 'site-weak-cookie'));
  assert.equal(statusOf(report, 'code-js'), 'checked');
  assert.equal(statusOf(report, 'site-links'), 'checked');
  assert.equal(report.app.site.url, sites.flawed);
  assert.deepEqual(percents, percents.toSorted((a, b) => a - b));
  assert.equal(new Set(report.findings.map((f) => f.key)).size, report.findings.length);
});

test('when the site is down, the code is still checked and the report says so', async () => {
  const report = await runJob({ folder, site: 'http://127.0.0.1:1/', name: 'shop' }, { online: false, allowLocal: true });
  assert.ok(has(report, 'code-from-input'));
  assert.equal(statusOf(report, 'site-connection'), 'failed');
  assert.match(report.notes.join(' '), /this report is only about the code\. The site did not accept the connection/);
  await assert.rejects(runJob({ site: 'http://127.0.0.1:1/' }, { allowLocal: true }), /did not accept the connection/);
  await assert.rejects(runJob({ folder, site: 'not an address' }, { online: false }), /does not look like a website address/);
});

test('a certificate that nobody vouches for is reported', async (t) => {
  const [key, cert] = [path.join(folder, 'key.pem'), path.join(folder, 'cert.pem')];
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  } catch {
    t.skip('openssl is not installed');
    return;
  }
  let opened = 0;
  const server = https.createServer({ key: await readFile(key), cert: await readFile(cert) }, (req, res) => {
    opened++;
    res.end('<!doctype html><title>Shop</title>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const report = await runJob({ site: `https://localhost:${server.address().port}/` }, { allowLocal: true });
    assert.deepEqual(report.findings.map((f) => f.rule), ['site-certificate']);
    assert.match(report.findings[0].places[0].note, /not issued by a recognised provider/);
    assert.equal(statusOf(report, 'site-links'), 'failed');
    assert.equal(opened, 0);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
