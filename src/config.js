// Settings from the environment, or from a .env file next to package.json.
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAiSettings } from './ai/settings.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MB = 1024 * 1024;

function wholeNumber(env, name, fallback, min, max) {
  const value = env[name]?.trim();
  if (!value) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new Error(`${name} has to be a whole number from ${min} to ${max}. It is "${value}".`);
  return number;
}

function webAddress(env, name, fallback) {
  const value = env[name]?.trim() || fallback;
  if (!value) return null;
  const url = URL.parse(value);
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`${name} has to be a full address, such as https://sentinel.example.com. It is "${value}".`);
  return url;
}

// Where an outside database is. Neon hands the address out inside a command, so only the address itself is taken.
// It holds a password, so no message may repeat it.
function databaseAddress(env, name) {
  const value = env[name]?.trim();
  if (!value) return null;
  const url = URL.parse(/postgres(?:ql)?:\/\/[^\s'"]+/.exec(value)?.[0] ?? '');
  if (!url?.hostname || !url.username || url.pathname.length < 2) throw new Error(`${name} has to look like postgresql://name:password@host/database. Copy it once more from the company that keeps the database.`);
  return url;
}

export const isLoopback = (host) => /^(localhost|127\.|::1$)/.test(host);

// The memory that SENTINEL may use, in MB. In a container that is often less than the computer has.
// When a hosting company does not say how much that is, a small server is assumed.
export function memoryHere(isHosted, limit = process.constrainedMemory(), total = os.totalmem()) {
  if (limit > 0 && limit < total) return Math.floor(limit / MB);
  return Math.floor((isHosted ? Math.min(total, 512 * MB) : total) / MB);
}

export function readConfig(env = process.env, flags = process.argv.slice(2)) {
  const frontend = env.FRONTEND_DIR?.trim() ? path.resolve(ROOT, env.FRONTEND_DIR.trim()) : path.resolve(ROOT, '../test-agent-frontend/dist');
  const host = env.HOST?.trim() || '127.0.0.1';
  // Render is a hosting company. It says under which address it put SENTINEL online. Its free servers have a tenth of a processor.
  const isOnRender = Boolean(env.RENDER);
  // Render also has free databases, but deletes them after 30 days. DATABASE_URL takes the place of such a trial.
  const [lasting, trial] = [databaseAddress(env, 'DATABASE_URL'), databaseAddress(env, 'TRIAL_DATABASE_URL')];
  const publicUrl = webAddress(env, 'PUBLIC_URL', env.RENDER_EXTERNAL_URL?.trim());
  const isPrivate = isLoopback(host) && !publicUrl; // Only people at this computer can open it.
  const dataDir = path.resolve(ROOT, env.DATA_DIR?.trim() || 'data');
  const memory = wholeNumber(env, 'MEMORY_MB', memoryHere(isOnRender), 256, 1024 * 1024);
  const isSmall = memory < 1500;
  const maxRunning = wholeNumber(env, 'MAX_RUNNING', isSmall ? 1 : 2, 1, 16);
  const ai = readAiSettings({ url: webAddress(env, 'AI_URL'), key: env.AI_KEY, googleKey: env.GEMINI_API_KEY, model: env.AI_MODEL, forWhom: env.AI_FOR, isPrivate });
  return {
    port: wholeNumber(env, 'PORT', 4000, 0, 65_535),
    host, publicUrl, isPrivate,
    isSecure: publicUrl?.protocol === 'https:',
    // Whom to believe about a visitor's address: the one proxy in front of it, or nobody.
    // On Render there are several, and visitors can add addresses to the usual header. Only this one is written anew for each request.
    trustProxy: Boolean(publicUrl) && !isOnRender ? 1 : false,
    visitorHeader: isOnRender ? 'cf-connecting-ip' : null,
    ownerEmail: env.OWNER_EMAIL?.trim().toLowerCase() || null,
    dataDir,
    uploadDir: env.UPLOAD_DIR?.trim() ? path.resolve(ROOT, env.UPLOAD_DIR.trim()) : path.join(dataDir, 'uploads'),
    databaseUrl: lasting ?? trial,
    trialDays: trial && !lasting ? 30 : null,
    moveFrom: lasting && trial, // Accounts and reports move from here to the database that lasts.
    databasePatience: isOnRender ? 600 : 10, // Seconds to wait at the start for a database that is still being made
    databaseMb: wholeNumber(env, 'DATABASE_MB', 450, 50, 1024 * 1024), // How large the outside database may become
    frontendDir: existsSync(path.join(frontend, 'index.html')) ? frontend : null,
    allowLocalSites: env.ALLOW_LOCAL_SITES === '1' || flags.includes('--allow-local-sites'),
    signUpOpen: env.CLOSE_SIGN_UP !== '1',
    signUpsPerHour: 30, // From one connection. A class or an office often shares one.
    guessesPerAccount: 100, // Passwords for one account in 15 minutes, from all connections together
    maxRunning,
    // What one check may use. The server itself needs up to 130 MB, and each check up to 130 MB that Node does not count here.
    checkMemory: Math.min(2048, Math.max(160, Math.floor((memory - 130) / maxRunning) - 130)),
    lockChecks: env.LOCK_CHECKS === '1',
    maxWaiting: isSmall ? 20 : 30, // Checks and uploads of all people together
    maxUpload: (isSmall ? 25 : 100) * MB,
    maxReports: isPrivate ? Infinity : 100, // For each account
    minRoom: 50 * MB, // Free space that has to be left where accounts and reports are kept
    // A free server of Render goes to sleep 15 minutes after the last visit, also in the middle of a check.
    maxMinutes: wholeNumber(env, 'MAX_MINUTES', isOnRender ? 14 : 6, 1, 120),
    maxSilence: isOnRender ? 240 : 90, // Seconds without a sign of life from a check
    // An AI model gets this many minutes on top. Where the server would fall asleep, it has to do with what the other checks leave.
    // A model on a normal computer reads slowly.
    ai: ai && { ...ai, minutes: wholeNumber(env, 'AI_MINUTES', isOnRender ? 0 : ai.place === 'internet' ? 6 : 60, 0, 600), perDay: 3 }, // perDay: apps of each person who is not the owner
    savePauses: [2, 10, 30], // Seconds between the tries to save a result when the database is away
  };
}

export function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
