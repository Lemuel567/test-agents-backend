// Two small sites for the live checks: one full of flaws and one that is well made. They only run on this computer.
import http from 'node:http';
import zlib from 'node:zlib';

const FLAWED = {
  '/': `<html><head><title>Home</title><script src="/lib.js"></script><script src="/gone.js"></script></head><body>
<div style="width:900px;background:#eee">Wide box</div>
<p style="color:#bbb;background:#fff">Hard to read</p>
<img src="/photo.png"><button><i></i></button><input placeholder="Email" type="email">
<a href="/about">About</a> <a href="/files/">Price lists</a> <a href="/lost">Old offer</a> <a href="/logout">Log out</a> <a href="/items/delete/4">Delete</a> <a href="https://elsewhere.example/">Partner</a>
<script>setTimeout(() => { throw new Error('cart is not defined'); }, 10); document.cookie = '_ga=GA1.1.1';</script></body></html>`,
  '/about': '<html><head><title>About us</title><meta name="viewport" content="width=device-width"></head><body><h1>About</h1><h4>Team</h4><div class="table" style="width:900px">Prices</div></body></html>',
  '/files/': '<html><head><title>Index of /files/</title></head><body><h1>Index of /files/</h1><pre><a href="../">../</a>\n<a href="prices.txt">prices.txt</a></pre></body></html>',
  '/files/prices.txt': 'Bread 12',
  '/lib.js': `/* ${'x'.repeat(9000)} */ window.jQuery = { fn: { jquery: '1.11.1' } };`,
};

const HEAD = (title, more = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="A small and tidy example site."><meta property="og:title" content="${title}"><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/style.css">${more}</head>`;
const CLEAN = {
  '/': `${HEAD('Kofi bakes bread', '<script src="/app.js" defer></script>')}<body><main><h1>Kofi bakes bread</h1><p>Fresh every morning.</p><img src="/icon.svg" alt="A loaf of bread" width="40" height="40"><h2>More</h2><p><a href="/about">About the bakery</a></p></main></body></html>`,
  '/about': `${HEAD('About the bakery')}<body><main><h1>About the bakery</h1><p>We started in 2019.</p><p><a href="/">Back to the start</a></p></main></body></html>`,
  '/style.css': 'body{font:18px/1.6 sans-serif;color:#222;background:#fff;margin:2rem}a{color:#0645ad;text-decoration:underline;display:inline-block;padding:6px 0}',
  '/app.js': "document.documentElement.classList.add('ready');",
  '/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#a52"/></svg>',
};
const TYPES = { css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' };
const typeOf = (path) => TYPES[path.split('.')[1]] ?? 'text/html; charset=utf-8';

export async function startSites() {
  const seen = [];
  const start = async (answer) => {
    const server = http.createServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      answer(req, res);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return { url: `http://127.0.0.1:${server.address().port}/`, server };
  };
  const flawed = await start((req, res) => {
    const headers = { 'x-powered-by': 'Express 4.1', 'set-cookie': 'session=abc123; Path=/; Domain=.shop.example', ...(req.headers.origin && { 'access-control-allow-origin': req.headers.origin, 'access-control-allow-credentials': 'true' }) };
    if (FLAWED[req.url]) return res.writeHead(200, { ...headers, 'content-type': typeOf(req.url) }).end(FLAWED[req.url]);
    if (/^\/(gone\.js|photo\.png|favicon\.ico|robots\.txt)/.test(req.url)) return res.writeHead(404, headers).end();
    if (req.url === '/lost') return res.writeHead(404, headers).end('Not here');
    return res.writeHead(500, headers).end('<pre>Error: no view\n    at render (/home/ama/shop/server.js:10:5)</pre>');
  });
  const clean = await start((req, res) => {
    const headers = {
      'content-security-policy': "default-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'self'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      'set-cookie': 'session=abc123; HttpOnly; Secure; SameSite=Lax', 'content-encoding': 'gzip', 'cache-control': 'max-age=86400',
    };
    const text = CLEAN[req.url];
    const body = zlib.gzipSync(text ?? `${HEAD('Not found')}<body><h1>Not found</h1></body></html>`);
    return res.writeHead(text ? 200 : 404, { ...headers, 'content-type': typeOf(req.url), 'content-length': body.length }).end(req.method === 'HEAD' ? undefined : body);
  });
  return {
    flawed: flawed.url, clean: clean.url, seen,
    stop() {
      for (const s of [flawed, clean]) {
        s.server.closeAllConnections();
        s.server.close();
      }
    },
  };
}
