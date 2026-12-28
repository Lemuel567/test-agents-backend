// Opens web addresses that people typed in.
// Addresses inside private networks are refused, so that nobody can use SENTINEL to look at machines behind it.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { UserError } from './source.js';

export const USER_AGENT = 'sentinel-checker';
const PORTS = new Set([80, 443, 3000, 3001, 4000, 4173, 4200, 5000, 5001, 5173, 8000, 8008, 8080, 8081, 8443, 8888, 9000]);

const list = (ranges, family) => {
  const blocks = new net.BlockList();
  for (const range of ranges) {
    const [address, bits] = range.split('/');
    blocks.addSubnet(address, Number(bits), family);
  }
  return blocks;
};
// This computer and private networks. Only opened when SENTINEL was started for local use.
const LOCAL4 = list(['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'], 'ipv4');
const LOCAL6 = list(['::1/128', 'fc00::/7'], 'ipv6');
// Never a website: "this network", addresses given out by providers, cloud settings, tests, groups.
const NEVER4 = list(['0.0.0.0/8', '100.64.0.0/10', '169.254.0.0/16', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4'], 'ipv4');
const NEVER6 = list(['2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20'], 'ipv6');
const PUBLIC6 = list(['2000::/3'], 'ipv6');

export function addressKind(ip) {
  const version = net.isIP(ip);
  if (version === 4) return LOCAL4.check(ip) ? 'local' : NEVER4.check(ip) ? 'never' : 'public';
  if (version !== 6) return 'never';
  // An IPv4 address written as IPv6 is judged as the IPv4 address it is.
  const mapped = /^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(ip);
  if (mapped) return addressKind(mapped[1] ?? [mapped[2], mapped[3]].flatMap((h) => [Number.parseInt(h, 16) >> 8, Number.parseInt(h, 16) & 255]).join('.'));
  if (LOCAL6.check(ip, 'ipv6')) return 'local';
  return PUBLIC6.check(ip, 'ipv6') && !NEVER6.check(ip, 'ipv6') ? 'public' : 'never';
}

const isAllowed = (ip, allowLocal) => addressKind(ip) === 'public' || (allowLocal && addressKind(ip) === 'local');
const refusal = () => Object.assign(new Error('This address is inside a private network.'), { code: 'PRIVATE_ADDRESS' });

// The address that was checked is the one that is connected to, so a name cannot change its answer in between.
function guardedLookup(allowLocal) {
  return (host, options, done) => {
    dns.lookup(host, { all: true, family: options.family || 0 }, (err, found) => {
      if (err) return done(err);
      if (!found.length || found.some((a) => !isAllowed(a.address, allowLocal))) return done(refusal());
      return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
    });
  };
}

const bare = (hostname) => hostname.replace(/^\[|\]$/g, '');

function checkTarget(hostname, port, allowLocal) {
  if (net.isIP(bare(hostname)) && !isAllowed(bare(hostname), allowLocal)) throw refusal();
  if (!allowLocal && !PORTS.has(Number(port))) throw Object.assign(new Error('This port is not used for websites.'), { code: 'PORT' });
}

export function parseAddress(input) {
  let text = String(input ?? '').trim();
  if (!text || text.length > 500 || /\s/.test(text)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `${/^(localhost|127\.|\[::1\]|10\.|192\.168\.)/i.test(text) ? 'http' : 'https'}://${text}`;
  try {
    const url = new URL(text);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    if (!url.hostname.includes('.') && !/^(localhost|\[.*\])$/.test(url.hostname)) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

const portOf = (url) => Number(url.port || (url.protocol === 'https:' ? 443 : 80));
const plainHost = (url) => url.hostname.replace(/^www\./, '');
// Same site: the same host, with or without "www". Moving from http to https is fine.
export const isSameSite = (a, b) => plainHost(a) === plainHost(b) && (portOf(a) === portOf(b) || (portOf(a) === 80 && portOf(b) === 443) || (portOf(a) === 443 && portOf(b) === 80));

const CERTIFICATE = /^(CERT_|DEPTH_ZERO|ERR_TLS_CERT|SELF_SIGNED|UNABLE_TO_(VERIFY|GET))/;
const WORDS = {
  ENOTFOUND: 'No website was found at this address. Check the spelling.', EAI_AGAIN: 'No website was found at this address. Check the spelling and the internet connection.',
  ECONNREFUSED: 'The site did not accept the connection. Check that it is running.', ECONNRESET: 'The site closed the connection.', TIMEOUT: 'The site took too long to answer.',
  EHOSTUNREACH: 'The site could not be reached.', ENETUNREACH: 'The site could not be reached.',
  PRIVATE_ADDRESS: 'This address is inside a private network, so it cannot be checked from here. To check a site on your own computer, run SENTINEL there and start it with "npm run start:local".',
  PORT: 'This address uses an unusual port. Only the usual website ports can be checked.',
};

export function explain(err) {
  if (err instanceof UserError) return err.message;
  if (CERTIFICATE.test(err?.code ?? '')) return "The site's security certificate is not valid.";
  return WORDS[err?.code] ?? 'The site could not be reached.';
}
export const isCertificateProblem = (err) => CERTIFICATE.test(err?.code ?? '');

function decompress(body, encoding, limit) {
  const options = { maxOutputLength: limit, finishFlush: zlib.constants.Z_SYNC_FLUSH };
  try {
    if (encoding === 'gzip' || encoding === 'x-gzip') return zlib.gunzipSync(body, options);
    if (encoding === 'deflate') return zlib.inflateSync(body, options);
    if (encoding === 'br') return zlib.brotliDecompressSync(body, { maxOutputLength: limit, finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH });
  } catch {
    return Buffer.alloc(0);
  }
  return body;
}

// Visits one site the way a careful person would: slowly, and never more than `most` requests.
export class Visitor {
  #allowLocal;
  #signal;
  #most;
  #gap;
  #next = 0;
  #agents = { 'http:': new http.Agent({ keepAlive: true, maxSockets: 4 }), 'https:': new https.Agent({ keepAlive: true, maxSockets: 4 }) };
  count = 0;

  constructor({ allowLocal = false, signal, most = 400, perSecond = 5 } = {}) {
    this.#allowLocal = allowLocal;
    this.#signal = signal;
    this.#most = most;
    this.#gap = 1000 / perSecond;
  }

  get left() {
    return this.#most - this.count;
  }

  close() {
    for (const agent of Object.values(this.#agents)) agent.destroy();
  }

  // One request, without following redirects. With `sizeOnly`, the body is not read when its size is known.
  // isFile: a script or a style. Every visitor loads many of them at once, so these may follow each other faster. largest: its size when unpacked.
  async open(address, { method = 'GET', headers = {}, maxBytes = 3_000_000, timeout = 15_000, sizeOnly = false, isFile = false, largest = 20_000_000 } = {}) {
    const url = new URL(address);
    checkTarget(url.hostname, portOf(url), this.#allowLocal);
    if (this.left <= 0) throw Object.assign(new Error('The request limit was reached.'), { code: 'LIMIT' });
    this.count++;
    const now = performance.now();
    this.#next = Math.max(now, this.#next + (isFile ? this.#gap / 4 : this.#gap));
    if (this.#next > now) await new Promise((r) => setTimeout(r, this.#next - now));
    this.#signal?.throwIfAborted();

    return new Promise((resolve, reject) => {
      let sent = performance.now();
      const request = (url.protocol === 'https:' ? https : http).request(url, {
        method, signal: this.#signal, agent: this.#agents[url.protocol], lookup: guardedLookup(this.#allowLocal),
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-encoding': 'gzip, deflate, br', 'accept-language': 'en', ...headers },
      });
      const timer = setTimeout(() => request.destroy(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), timeout);
      request.on('socket', (socket) => {
        if (socket.connecting) socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', () => (sent = performance.now()));
      });
      request.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      request.on('response', (response) => {
        const wait = performance.now() - sent;
        const certificate = url.protocol === 'https:' ? response.socket.getPeerCertificate?.() : null;
        const encoding = String(response.headers['content-encoding'] ?? '').toLowerCase().trim();
        const announced = Number(response.headers['content-length']);
        const chunks = [];
        let size = 0;
        let done = false;
        const finish = (cut) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({
            url: url.href, status: response.statusCode, headers: response.headers, cookies: response.headers['set-cookie'] ?? [], wait, encoding,
            size: Number.isFinite(announced) && announced >= 0 && (sizeOnly || cut) ? announced : size, cut, body: sizeOnly ? Buffer.alloc(0) : decompress(Buffer.concat(chunks), encoding, largest),
            certificate: certificate?.valid_to ? { until: new Date(certificate.valid_to).toISOString(), issuer: certificate.issuer?.O ?? null } : null,
          });
        };
        if (sizeOnly && Number.isFinite(announced)) {
          finish(false);
          request.destroy();
          return;
        }
        response.on('data', (chunk) => {
          size += chunk.length;
          chunks.push(chunk);
          if (size > maxBytes) {
            finish(true);
            request.destroy();
          }
        });
        response.on('end', () => finish(false));
        response.on('error', (err) => {
          clearTimeout(timer);
          if (!done) reject(err);
        });
      });
      request.end();
    });
  }

  // Follows redirects, but only within the same site.
  async visit(address, options = {}) {
    let url = new URL(address);
    const path = [];
    for (let i = 0; i < 6; i++) {
      const answer = await this.open(url, options);
      if (answer.status < 300 || answer.status > 399 || !answer.headers.location) return Object.assign(answer, { path });
      let next;
      try {
        next = new URL(answer.headers.location, url);
      } catch {
        return Object.assign(answer, { path });
      }
      if (!/^https?:$/.test(next.protocol) || !isSameSite(url, next)) return Object.assign(answer, { path, leadsTo: next });
      path.push({ from: url.href, to: next.href, status: answer.status, cookies: answer.cookies, headers: answer.headers });
      url = next;
    }
    throw new UserError('The site keeps sending visitors in a circle.');
  }
}

// A small proxy for the browser, so that everything a page loads follows the same rules as above.
export async function startGuardProxy({ allowLocal = false } = {}) {
  const lookup = guardedLookup(allowLocal);
  const sockets = new Set();
  const server = http.createServer((request, response) => {
    let url;
    try {
      url = new URL(request.url);
      if (url.protocol !== 'http:') throw new Error('Only http here');
      checkTarget(url.hostname, portOf(url), allowLocal);
    } catch {
      response.writeHead(403).end();
      return;
    }
    const headers = { ...request.headers };
    for (const name of ['proxy-connection', 'proxy-authorization', 'connection', 'keep-alive', 'te', 'upgrade']) delete headers[name];
    const onward = http.request(url, { method: request.method, headers, lookup }, (answer) => {
      response.writeHead(answer.statusCode, answer.headers);
      answer.pipe(response);
    });
    onward.on('error', () => (response.headersSent ? response.destroy() : response.writeHead(502).end()));
    request.pipe(onward);
  });
  server.on('connect', (request, client) => {
    client.on('error', () => client.destroy());
    const m = /^(\[[0-9a-f:.]+\]|[^:]+):(\d{1,5})$/i.exec(request.url);
    try {
      if (!m) throw new Error('Not an address');
      checkTarget(m[1], m[2], allowLocal);
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const target = net.connect({ host: bare(m[1]), port: Number(m[2]), lookup });
    sockets.add(target);
    target.on('close', () => sockets.delete(target));
    target.on('connect', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      target.pipe(client);
      client.pipe(target);
    });
    target.on('error', () => client.destroy());
    client.on('close', () => target.destroy());
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((r) => server.close(r));
    },
  };
}
