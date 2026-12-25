// Settings from the environment, or from a .env file next to package.json.
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  // Railway is a hosting company. It says under which name it put SENTINEL online.
  const isOnRailway = Boolean(env.RAILWAY_ENVIRONMENT_NAME);
  const publicUrl = webAddress(env, 'PUBLIC_URL', env.RAILWAY_PUBLIC_DOMAIN && `https://${env.RAILWAY_PUBLIC_DOMAIN.trim()}`);
  const isPrivate = isLoopback(host) && !publicUrl; // Only people at this computer can open it.
  const dataDir = path.resolve(ROOT, env.DATA_DIR?.trim() || 'data');
  const memory = wholeNumber(env, 'MEMORY_MB', memoryHere(isOnRailway), 256, 1024 * 1024);
  const isSmall = memory < 1500;
  const maxRunning = wholeNumber(env, 'MAX_RUNNING', isSmall ? 1 : 2, 1, 16);
  return {
    port: wholeNumber(env, 'PORT', 4000, 0, 65_535),
    host, publicUrl, isPrivate,
    isSecure: publicUrl ? publicUrl.protocol === 'https:' : isOnRailway,
    // A new name reaches the server only with the next update. Until then it answers to every name of this kind, which Railway only leads to the right server.
    ownNames: isOnRailway ? '.up.railway.app' : null,
    // Whom to believe about a visitor's address: the one proxy in front of it, or nobody. Railway has several proxies, and writes the visitor first.
    trustProxy: isOnRailway ? true : publicUrl ? 1 : false,
    ownerEmail: env.OWNER_EMAIL?.trim().toLowerCase() || null,
    dataDir,
    uploadDir: env.UPLOAD_DIR?.trim() ? path.resolve(ROOT, env.UPLOAD_DIR.trim()) : path.join(dataDir, 'uploads'),
    losesData: isOnRailway && !env.RAILWAY_VOLUME_MOUNT_PATH,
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
    maxMinutes: 6,
    maxSilence: 90, // Seconds without a sign of life from a check
  };
}

export function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
