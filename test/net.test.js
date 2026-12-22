import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import { after, before, test } from 'node:test';
import { addressKind, isSameSite, parseAddress, startGuardProxy, Visitor } from '../src/engine/net.js';

let server;
let base;
let seen = [];
before(async () => {
  server = http.createServer((req, res) => {
    seen.push(req.url);
    if (req.url === '/away') return res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }).end();
    if (req.url === '/other-site') return res.writeHead(302, { location: 'http://other.example/' }).end();
    if (req.url === '/moved') return res.writeHead(301, { location: '/new', 'set-cookie': 'a=1' }).end();
    if (req.url === '/circle') return res.writeHead(302, { location: '/circle' }).end();
    if (req.url === '/bomb') return res.writeHead(200, { 'content-encoding': 'gzip' }).end(zlib.gzipSync(Buffer.alloc(60_000_000)));
    if (req.url === '/large') return res.writeHead(200).end(Buffer.alloc(5_000_000, 'a'));
    if (req.url === '/gzip') return res.writeHead(200, { 'content-encoding': 'gzip' }).end(zlib.gzipSync('hello '.repeat(1000)));
    if (req.url === '/slow') return undefined;
    return res.writeHead(200, { 'content-type': 'text/plain' }).end(`page ${req.url}`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

test('tells public addresses from private ones', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1']) assert.equal(addressKind(ip), 'local', ip);
  for (const ip of ['0.0.0.0', '169.254.169.254', '100.100.100.200', '198.18.0.1', '224.0.0.1', '255.255.255.255', '::', 'fe80::1', 'ff02::1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', '::ffff:169.254.169.254', '::127.0.0.1', 'nonsense']) assert.equal(addressKind(ip), 'never', ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '172.15.0.1', '100.63.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(addressKind(ip), 'public', ip);
});

test('reads the addresses people type', () => {
  assert.equal(parseAddress('example.com')?.href, 'https://example.com/');
  assert.equal(parseAddress(' http://example.com/a?b=1#c ')?.href, 'http://example.com/a?b=1');
  assert.equal(parseAddress('localhost:3000')?.href, 'http://localhost:3000/');
  assert.equal(parseAddress('http://2130706433/')?.hostname, '127.0.0.1');
  for (const bad of ['', 'ftp://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'http://user:pw@example.com', 'two words.com', 'intranet', null, 'https://']) assert.equal(parseAddress(bad), null, String(bad));
  assert.ok(isSameSite(new URL('http://shop.example'), new URL('https://www.shop.example/a')));
  assert.ok(!isSameSite(new URL('https://shop.example'), new URL('https://api.shop.example')));
  assert.ok(!isSameSite(new URL('https://shop.example'), new URL('https://shop.example:8443')));
});

test('refuses private addresses, in every way they can be written', async () => {
  const visitor = new Visitor({ perSecond: 100 });
  const { port } = server.address();
  seen = [];
  for (const address of [`${base}/`, `http://localhost:${port}/`, 'http://127.1/', 'http://0x7f000001/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://0.0.0.0/', 'http://169.254.169.254/', 'http://localhost./', 'http://10.0.0.1/']) {
    await assert.rejects(visitor.open(address), (err) => /^(PRIVATE_ADDRESS|PORT|ENOTFOUND|EAI_AGAIN)$/.test(err.code), address);
  }
  assert.deepEqual(seen, []);
  visitor.close();
});

test('a port that is not used for websites is refused', async () => {
  const visitor = new Visitor({ perSecond: 100 });
  await assert.rejects(visitor.open('http://8.8.8.8:22/'), { code: 'PORT' });
  visitor.close();
});

test('redirects never lead out of the site', async () => {
  const visitor = new Visitor({ allowLocal: true, perSecond: 100 });
  assert.equal((await visitor.visit(`${base}/moved`)).body.toString(), 'page /new');
  assert.equal((await visitor.visit(`${base}/other-site`)).leadsTo.host, 'other.example');
  assert.equal((await visitor.visit(`${base}/away`)).leadsTo.host, '169.254.169.254');
  await assert.rejects(visitor.visit(`${base}/circle`), /circle/);
  await assert.rejects(visitor.open('http://169.254.169.254/'), { code: 'PRIVATE_ADDRESS' });
  visitor.close();
});

test('large, packed and slow answers are cut off', async () => {
  const visitor = new Visitor({ allowLocal: true, perSecond: 100 });
  assert.equal((await visitor.open(`${base}/gzip`)).body.length, 6000);
  assert.equal((await visitor.open(`${base}/bomb`)).body.length, 0);
  const large = await visitor.open(`${base}/large`, { maxBytes: 100_000 });
  assert.ok(large.cut && large.body.length < 1_000_000);
  await assert.rejects(visitor.open(`${base}/slow`, { timeout: 100 }), { code: 'TIMEOUT' });
  visitor.close();
});

test('stops at the request limit and keeps to the speed', async () => {
  const visitor = new Visitor({ allowLocal: true, most: 4, perSecond: 20 });
  const start = performance.now();
  for (let i = 0; i < 4; i++) await visitor.open(`${base}/${i}`);
  assert.ok(performance.now() - start >= 140);
  await assert.rejects(visitor.open(`${base}/5`), { code: 'LIMIT' });
  visitor.close();
});

test("the browser's proxy follows the same rules", async () => {
  const ask = (proxy, target) => new Promise((resolve, reject) => {
    const { hostname, port } = new URL(proxy.url);
    http.get({ host: hostname, port, path: target, headers: { host: new URL(target).host } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c)).on('end', () => resolve([res.statusCode, text]));
    }).on('error', reject);
  });
  const tunnel = (proxy, target) => new Promise((resolve) => {
    const { hostname, port } = new URL(proxy.url);
    const socket = net.connect(Number(port), hostname, () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    socket.once('data', (d) => (resolve(d.toString().split('\r\n')[0]), socket.destroy()));
    socket.on('close', () => resolve('closed'));
    socket.on('error', () => resolve('error'));
  });
  const strict = await startGuardProxy();
  const { port } = server.address();
  seen = [];
  assert.equal((await ask(strict, `${base}/x`))[0], 403);
  assert.equal((await ask(strict, 'http://localhost/'))[0], 502);
  assert.equal(await tunnel(strict, `127.0.0.1:${port}`), 'HTTP/1.1 403 Forbidden');
  assert.equal(await tunnel(strict, '[::1]:443'), 'HTTP/1.1 403 Forbidden');
  assert.match(await tunnel(strict, 'localhost:443'), /closed|error/);
  assert.deepEqual(seen, []);
  await strict.close();
  const open = await startGuardProxy({ allowLocal: true });
  assert.deepEqual(await ask(open, `${base}/x`), [200, 'page /x']);
  assert.equal(await tunnel(open, `127.0.0.1:${port}`), 'HTTP/1.1 200 Connection Established');
  assert.equal(await tunnel(open, '169.254.169.254:80'), 'HTTP/1.1 403 Forbidden');
  await open.close();
});
