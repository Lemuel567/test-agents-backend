// Settings from the environment, or from a .env file next to package.json.
import { existsSync } from 'node:fs';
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

function webAddress(env, name) {
  const value = env[name]?.trim();
  if (!value) return null;
  const url = URL.parse(value);
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`${name} has to be a full address, such as https://sentinel.example.com. It is "${value}".`);
  return url;
}

export const isLoopback = (host) => /^(localhost|127\.|::1$)/.test(host);

export function readConfig(env = process.env, flags = process.argv.slice(2)) {
  const frontend = env.FRONTEND_DIR?.trim() ? path.resolve(ROOT, env.FRONTEND_DIR.trim()) : path.resolve(ROOT, '../test-agent-frontend/dist');
  const host = env.HOST?.trim() || '127.0.0.1';
  const publicUrl = webAddress(env, 'PUBLIC_URL');
  return {
    port: wholeNumber(env, 'PORT', 4000, 0, 65_535),
    host, publicUrl,
    isPrivate: isLoopback(host) && !publicUrl, // Only people at this computer can open it.
    ownerEmail: env.OWNER_EMAIL?.trim().toLowerCase() || null,
    dataDir: path.resolve(ROOT, env.DATA_DIR?.trim() || 'data'),
    frontendDir: existsSync(path.join(frontend, 'index.html')) ? frontend : null,
    allowLocalSites: env.ALLOW_LOCAL_SITES === '1' || flags.includes('--allow-local-sites'),
    signUpOpen: env.CLOSE_SIGN_UP !== '1',
    signUpsPerHour: 30, // From one connection. A class or an office often shares one.
    maxRunning: wholeNumber(env, 'MAX_RUNNING', 2, 1, 16),
    maxUpload: 100 * MB,
    maxMinutes: 6,
    maxSilence: 90, // Seconds without a sign of life from a check
  };
}

export function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
