// A SENTINEL server for one test, and the people who use it.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { strToU8, zipSync } from 'fflate';
import { createAi } from '../src/ai/service.js';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { openDatabase } from '../src/db.js';
import { createQueue } from '../src/queue.js';

export const PASSWORD = 'seven blue kettles';
export const dir = await mkdtemp(path.join(os.tmpdir(), 'sentinel-test-'));
const running = new Set(); // A test that fails never comes to its last line, and a server that still runs would keep all tests waiting.
export async function tidyUp() {
  for (const stop of running) await stop();
  await rm(dir, { recursive: true, force: true });
  if (databases.length) await inPostgres(async (client) => { for (const name of databases) await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); });
}
process.env.SENTINEL_NPM_URL = 'http://127.0.0.1:1'; // No test needs the internet.

// With TEST_DATABASE_URL, the servers of the tests keep everything in that Postgres instead of a file, each in a database of its own.
const databases = [];
async function inPostgres(work) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}
export async function newDatabase() {
  const all = process.env.TEST_DATABASE_URL;
  if (!all) return null;
  const name = `test_${randomBytes(8).toString('hex')}`;
  await inPostgres((client) => client.query(`CREATE DATABASE ${name}`));
  databases.push(name);
  const url = new URL(all);
  url.pathname = `/${name}`;
  return url;
}

// Starts a server of its own, with the real worker unless another one is given.
export async function startServer({ env = {}, workerFile, ...more } = {}) {
  const dataDir = await mkdtemp(path.join(dir, 'data-'));
  const config = { ...readConfig({ DATA_DIR: dataDir, FRONTEND_DIR: path.join(dir, 'none'), ...env }, []), databaseUrl: await newDatabase(), ...more };
  const db = await openDatabase(config);
  const ai = config.ai && createAi(config.ai);
  const queue = await createQueue({ db, config, ai, ...(workerFile && { workerFile }) });
  const server = await new Promise((resolve) => {
    const s = createApp({ config, db, queue, ai }).listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const stop = async () => {
    running.delete(stop);
    await queue.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await db.close();
  };
  running.add(stop);
  return { base, db, queue, config, person: () => person(base), stop };
}

// A browser of one person: keeps the cookie and sends the usual headers.
function person(base) {
  let cookie = '';
  const ask = async (method, address, body, headers = {}) => {
    const isJson = body !== undefined && !(body instanceof Uint8Array);
    const response = await fetch(`${base}/api${address}`, { method, body: isJson ? JSON.stringify(body) : body, headers: { origin: base, ...(cookie && { cookie }), ...(isJson && { 'content-type': 'application/json' }), ...headers } });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await response.text();
    return { status: response.status, headers: response.headers, set, body: /json/.test(response.headers.get('content-type') ?? '') ? JSON.parse(text) : text };
  };
  return {
    ask, get: (a) => ask('GET', a), post: (a, b) => ask('POST', a, b ?? {}), upload: (files, query = 'name=Shop.zip&mayTest=1') => ask('POST', `/scans/upload?${query}`, zipSync(files), { 'content-type': 'application/zip' }),
    async signUp(email = `p${Math.random().toString(36).slice(2)}@example.com`) {
      const answer = await ask('POST', '/auth/register', { email, password: PASSWORD });
      assert.equal(answer.status, 201, JSON.stringify(answer.body));
      return { email, answer };
    },
    async finished(id) {
      for (let i = 0; i < 300; i++) {
        const { scan } = (await ask('GET', `/scans/${id}`)).body;
        if (/done|failed/.test(scan.status)) return scan;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error('The check did not finish');
    },
  };
}

export const APP = { 'shop/package.json': strToU8('{"name":"shop","dependencies":{}}'), 'shop/server.js': strToU8("const { exec } = require('child_process');\nconst app = require('express')();\napp.get('/ping', (req, res) => { exec('ping -c 1 ' + req.query.host, () => res.end()); });\napp.listen(3000);\n") };
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A stand-in for the process that runs a check.
export async function worker(name, code) {
  const file = path.join(dir, `${name}.mjs`);
  await writeFile(file, code);
  return pathToFileURL(file);
}
