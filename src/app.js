// The web server: safety headers, the API and the built frontend.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import { createSessions } from './auth.js';
import { FIELDS } from './engine/fields.js';
import { HttpError } from './http-error.js';
import { aiRoutes } from './routes/ai.js';
import { authRoutes } from './routes/auth.js';
import { learningRoutes } from './routes/learning.js';
import { scanRoutes } from './routes/scans.js';
import { addressKind } from './engine/net.js';

const PAGES = /^\/(sign-in|sign-up|account|about|example|privacy|learning|reports\/[\w-]+)?\/?$/;
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

// ai: from ai/service.js, or null when no AI model is set up
export function createApp({ config, db, queue, ai = null }) {
  const app = express();
  const { isSecure } = config;
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('query parser', 'simple');

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
      ...(isSecure && { 'Strict-Transport-Security': 'max-age=31536000' }),
    });
    next();
  });
  // The hosting company asks for this one under a name of its own, to see whether the server is well.
  app.get('/api/health', (req, res) => res.set('Cache-Control', 'no-store').json({ ok: true }));
  app.use(knownHost(config));
  app.use(compression());

  const sessions = createSessions(db, { isSecure });
  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(ownPagesOnly(config));
  api.get('/fields', (req, res) => res.json({ fields: FIELDS.map(({ id, name, question, limits }) => ({ id, name, question, limits })) }));
  api.use('/auth', authRoutes({ config, db, queue, sessions }));
  const mustBeSignedIn = async (req, res, next) => {
    req.user = await sessions.userOf(req);
    next(req.user ? undefined : new HttpError(401, 'Please sign in first.'));
  };
  api.use('/scans', mustBeSignedIn, scanRoutes({ config, db, queue }));
  api.use('/learning', mustBeSignedIn, learningRoutes({ config, db }));
  api.use('/ai', mustBeSignedIn, aiRoutes({ config, ai }));
  api.use((req, res, next) => next(new HttpError(404, 'There is nothing at this address.')));
  app.use('/api', api);

  if (config.frontendDir) serveFrontend(app, config);
  else app.get('/', (req, res) => res.type('text').send('The SENTINEL server is running. To see the app, build the frontend (npm run build in test-agent-frontend) and start this server again.'));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    // Problems with the request itself, such as broken JSON, carry their own status.
    const status = err instanceof HttpError ? err.status : err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(`${req.method} ${req.path} failed:`, err);
    const message = err instanceof HttpError ? err.message : status === 500 ? 'Something went wrong on the server. Please try again.' : 'The server could not read this request.';
    return req.path.startsWith('/api') ? res.status(status).json({ error: message }) : res.status(status).type('text').send(message);
  });
  return app;
}

// Only answers to its own name. Otherwise a harmful site could point its name at this server and talk to it from a visitor's browser.
function knownHost({ publicUrl }) {
  return (req, res, next) => {
    const url = URL.parse(`http://${req.headers.host ?? ''}`);
    const name = url?.hostname.replace(/^\[|\]$/g, '') ?? '';
    const isKnown = url && (url.host === publicUrl?.host || name === 'localhost' || addressKind(name) !== 'never' || name === '0.0.0.0');
    next(isKnown ? undefined : new HttpError(421, `This server does not know the name "${String(req.headers.host).slice(0, 100)}". Set PUBLIC_URL to the address people use.`));
  };
}

// Changes are only accepted from SENTINEL's own pages. The strict cookie already covers this; this is the second lock.
function ownPagesOnly({ publicUrl }) {
  return (req, res, next) => {
    if (/^(GET|HEAD|OPTIONS)$/.test(req.method)) return next();
    const { origin, host } = req.headers;
    const isOwn = origin ? URL.parse(origin)?.host === host || origin === publicUrl?.origin : !/^(cross-site|same-site)$/.test(req.headers['sec-fetch-site'] ?? '');
    return next(isOwn ? undefined : new HttpError(403, 'This request came from another website.'));
  };
}

function serveFrontend(app, { frontendDir: dir, publicUrl }) {
  app.use(express.static(dir, {
    index: false,
    setHeaders: (res, file) => res.set('Cache-Control', path.relative(dir, file).startsWith('assets') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'),
  }));
  app.get('/{*path}', async (req, res) => {
    const page = await readFile(path.join(dir, 'index.html'), 'utf8');
    // When someone shares a link, WhatsApp and others show a picture with it. They need its whole address for that.
    const shared = publicUrl ? page.replaceAll('content="/preview.png"', `content="${publicUrl.origin}/preview.png"`) : page;
    res.set('Cache-Control', 'no-cache').status(PAGES.test(req.path) ? 200 : 404).type('html').send(shared);
  });
}
