// Passwords, sessions and the limits that slow down guessing.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import net from 'node:net';
import { promisify } from 'node:util';
import { HttpError } from './http-error.js';

// Each password takes 32 MB of memory for a moment, so they wait for each other. Many sign-ins at once could bring down a small server otherwise.
const MOST_IN_LINE = 40;
const work = promisify(scrypt);
let last = Promise.resolve();
let inLine = 0;
async function derive(...details) {
  if (inLine >= MOST_IN_LINE) throw new HttpError(503, 'A lot of people are signing in at the moment. Try again in a minute.');
  inLine++;
  const before = last;
  let done;
  last = new Promise((resolve) => (done = resolve));
  await before;
  try {
    return await work(...details);
  } finally {
    inLine--;
    done();
  }
}
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const DAYS_30 = 30 * 24 * 60 * 60 * 1000;
export const COOKIE = 'sentinel_session';

export const newId = () => randomBytes(12).toString('base64url');
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password.normalize('NFKC'), salt, 32, COST);
  return `scrypt:${salt.toString('base64')}:${hash.toString('base64')}`;
}

// An unknown account takes as long as a wrong password, so the time says nothing about who has an account.
const NOBODY = `scrypt:${randomBytes(16).toString('base64')}:${randomBytes(32).toString('base64')}`;
export async function isRightPassword(password, stored) {
  const [, salt, hash] = (stored ?? NOBODY).split(':');
  const given = await derive(String(password).normalize('NFKC'), Buffer.from(salt, 'base64'), 32, COST);
  return timingSafeEqual(given, Buffer.from(hash, 'base64')) && Boolean(stored);
}

const COMMON = /^(.)\1+$|^(0?123456789|1234567890|abcdefghij|qwerty|asdfgh|password|passw0rd|iloveyou|letmein|welcome|admin|sentinel)[\d!@#$.]*$/i;
export function passwordProblem(password, email) {
  if (typeof password !== 'string' || password.length < 10) return 'Use a password with at least 10 characters.';
  if (password.length > 200) return 'Use a password with at most 200 characters.';
  if (COMMON.test(password) || password.toLowerCase() === email.toLowerCase() || password.toLowerCase() === email.split('@')[0].toLowerCase()) return 'This password is too easy to guess. A few unrelated words work well.';
  return null;
}

export function readEmail(value) {
  const email = typeof value === 'string' ? value.trim() : '';
  return email.length <= 200 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(email) ? email : null;
}

// The owner decides what SENTINEL learns from. On someone's own computer everybody who can open it may decide.
// On a public server, strangers could teach it wrong things, so only the person with this email address may.
export const isOwner = ({ ownerEmail, isPrivate }, { email }) => (ownerEmail ? email.toLowerCase() === ownerEmail : isPrivate);

export function createSessions(db, { isSecure }) {
  const options = { httpOnly: true, sameSite: 'strict', secure: isSecure, path: '/' };
  const tokenOf = (req) => {
    for (const part of (req.headers.cookie ?? '').split(';')) {
      const [name, value] = part.trim().split('=');
      if (name === COOKIE && /^[\w-]{43}$/.test(value ?? '')) return value;
    }
    return null;
  };
  const forget = async (req) => {
    const token = tokenOf(req);
    if (token) await db.removeSession(hashToken(token));
  };
  return {
    // Every sign-in gets a new session, and the one this browser had before ends.
    async start(req, res, userId) {
      await forget(req);
      const token = randomBytes(32).toString('base64url');
      await db.addSession(hashToken(token), userId, Date.now() + DAYS_30);
      res.cookie(COOKIE, token, { ...options, maxAge: DAYS_30 });
    },
    async end(req, res) {
      await forget(req);
      res.clearCookie(COOKIE, options);
    },
    async userOf(req) {
      const token = tokenOf(req);
      return (token && (await db.userBySession(hashToken(token)))) || null;
    },
  };
}

// Whom a limit counts for. With IPv6, one connection has a whole network of addresses, so those count as one.
// header: where the hosting company writes the visitor's address, when it has a header of its own for that
export function clientOf(req, header) {
  const given = header ? String(req.headers[header] ?? '') : '';
  const ip = String((net.isIP(given) && given) || req.ip || '').replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::').map((part) => (part ? part.split(':') : []));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return `${groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

// Counts how often something happened in a time window. Held in memory, which is enough for one server.
export function createRateLimit({ max, minutes }) {
  const seen = new Map();
  const span = minutes * 60_000;
  const recent = (key) => (seen.get(key) ?? []).filter((t) => t > Date.now() - span);
  return {
    isOver: (key) => recent(key).length >= max,
    add(key) {
      if (seen.size > 10_000) for (const k of seen.keys()) if (!recent(k).length) seen.delete(k);
      seen.set(key, [...recent(key), Date.now()]);
    },
    clear: (key) => seen.delete(key),
  };
}
