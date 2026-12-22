// Central configuration. Reads from environment with safe defaults.
// A minimal .env loader (no dependency): parses KEY=VALUE lines if a .env file exists.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadDotEnv() {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadDotEnv();

function int(name, def) {
  const v = parseInt(process.env[name], 10);
  return Number.isFinite(v) ? v : def;
}

// Absolute ceilings the system refuses to exceed regardless of per-job input.
// These keep "many requests" as controlled probing, never a flood / DoS.
export const HARD_CEILINGS = {
  maxRequestsPerJob: 2000,
  requestsPerSecond: 20,
  maxConcurrency: 10,
};

function clamp(value, max) {
  return Math.min(Math.max(1, value), max);
}

export const config = {
  rootDir,
  port: int('PORT', 4000),
  host: process.env.HOST || '127.0.0.1',
  dbPath: path.resolve(rootDir, process.env.SENTINEL_DB || './data/sentinel.sqlite'),
  reportDir: path.resolve(rootDir, process.env.SENTINEL_REPORT_DIR || './reports'),
  roe: {
    maxRequestsPerJob: clamp(int('ROE_MAX_REQUESTS_PER_JOB', 500), HARD_CEILINGS.maxRequestsPerJob),
    requestsPerSecond: clamp(int('ROE_REQUESTS_PER_SECOND', 5), HARD_CEILINGS.requestsPerSecond),
    maxConcurrency: clamp(int('ROE_MAX_CONCURRENCY', 4), HARD_CEILINGS.maxConcurrency),
    requestTimeoutMs: int('ROE_REQUEST_TIMEOUT_MS', 10000),
  },
  tools: {
    semgrep: process.env.SEMGREP_BIN || 'semgrep',
    gitleaks: process.env.GITLEAKS_BIN || 'gitleaks',
    osvScanner: process.env.OSV_SCANNER_BIN || 'osv-scanner',
    semgrepRules: process.env.SEMGREP_RULES || '',
  },
};
