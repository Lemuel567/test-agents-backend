// Settings that decide who gets in, wherever they stand: open Supabase tables, logins from other services, logins that last for years.
import { SIGN_UP_NAME, spacedPath } from '../project/logins.js';
import { brief, closing, replaceComments, withoutComments } from '../text/reading.js';

const CODE = /^(?:javascript|typescript|python|php|java|kotlin|csharp|go|ruby)$/;
const usable = (f) => !f.isTest && !f.isExample;

export function checkSettings({ project, report }) {
  checkSupabase(project, report);
  for (const file of project.files) {
    if (!usable(file) || file.text.length > 600_000) continue;
    if (CODE.test(file.lang) || file.lang === 'json') checkUnsigned(file, report);
    if (CODE.test(file.lang)) checkLongLogin(file, report);
    checkWideCookie(file, report);
  }
  checkSignUp(project, report);
}

// --- Supabase: the database answers every browser, and row level security decides who sees what ---
const PRIVATE_COLUMN = /\b(?:e_?mail|phone\w*|mobile|address|street|birth\w*|dob|passwo?r?d\w*|token\w*|secret\w*|salary|iban|card\w*|ssn|passport\w*|ip_?address|stripe_\w+|balance|medical\w*|diagnos\w*|full_?name|last_?name)\b/i;
const table = (name) => name.replace(/["'`\s]/g, '').toLowerCase().replace(/^public\./, '');

function checkSupabase(project, report) {
  const files = project.files.filter((f) => usable(f) && f.lang === 'sql' && f.text.length < 1_000_000).toSorted((a, b) => a.path.localeCompare(b.path));
  const isSupabase = project.files.some((f) => /(^|\/)supabase\/(?:config\.toml|migrations\/)/.test(f.path)) || /@supabase\/|supabase_flutter|from supabase import|supabase-swift|supabase-kt/i.test(`${project.codeText}${project.packageText}`);
  if (!files.length || !(isSupabase || files.some((f) => /\bauth\.uid\(\)|\bauth\.users\b/i.test(f.text)))) return;
  const tables = new Map(); // Name → { file, line, columns, isLocked, policies: Map }
  let locksAll = false;
  for (const file of files) {
    const text = replaceComments(file.text, /--[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
    if (/enable\s+row\s+level\s+security/i.test(text) && /\bexecute\s+format\b|\bexecute\s+'alter table/i.test(text)) locksAll = true;
    for (const m of text.matchAll(/\b(?:(create)\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?([\w."]+)\s*\(|(drop)\s+table\s+(?:if\s+exists\s+)?([\w."]+)|alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([\w."]+)\s+(enable|disable|force)\s+row\s+level\s+security|create\s+policy\s+("[^"]+"|\w+)\s+on\s+([\w."]+)([^;]*)|drop\s+policy\s+(?:if\s+exists\s+)?("[^"]+"|\w+)\s+on\s+([\w."]+))/gi)) {
      if (m[1]) {
        const end = closing(text, m.index + m[0].length - 1);
        if (/^"?(?!public)\w+"?\./i.test(m[2])) continue; // Other schemas are not open to browsers.
        if (!tables.has(table(m[2]))) tables.set(table(m[2]), { file: file.path, line: file.lineAt(m.index), columns: end < 0 ? '' : text.slice(m.index, end), isLocked: false, policies: new Map() });
      } else if (m[3]) tables.delete(table(m[4]));
      else if (m[5]) { const t = tables.get(table(m[5])); if (t) t.isLocked = !/disable/i.test(m[6]); } else if (m[7]) tables.get(table(m[8]))?.policies.set(m[7], { rule: m[9], file: file.path, line: file.lineAt(m.index), name: m[7].replace(/"/g, '') });
      else if (m[10]) tables.get(table(m[11]))?.policies.delete(m[10]);
    }
  }
  const isUsed = /createBrowserClient|createClient\(|ANON_KEY|PUBLISHABLE_KEY|Supabase\.initialize|create_client/.test(project.codeText);
  for (const [name, t] of tables) {
    if (!t.isLocked) {
      if (!locksAll) report({ rule: 'table-open-to-all', file: t.file, line: t.line, certainty: isUsed || files.some((f) => /enable\s+row\s+level/i.test(f.text)) ? 'likely' : 'potential', note: `row level security is not switched on for ${name}` });
      continue;
    }
    for (const p of t.policies.values()) {
      if (!/\b(?:using|with\s+check)\s*\(\s*(?:\(\s*)?true\s*\)/i.test(p.rule) || /\bto\s+(?:"?service_role"?|"?postgres"?|"?supabase_\w+"?)/i.test(p.rule) || /as\s+restrictive/i.test(p.rule)) continue;
      const kind = /\bfor\s+(all|select|insert|update|delete)\b/i.exec(p.rule)?.[1].toLowerCase() ?? 'all';
      const usesTrue = /\busing\s*\(\s*(?:\(\s*)?true\s*\)/i.test(p.rule);
      if (kind === 'insert' || (kind === 'update' && !usesTrue)) continue; // A form that everyone may fill in.
      const who = /\bto\s+[^;]{0,300}?\bauthenticated\b/i.test(p.rule) && !/\banon\b/i.test(p.rule) ? 'everyone with an account' : 'everyone';
      if (kind === 'select') {
        const column = PRIVATE_COLUMN.exec(t.columns.slice(t.columns.indexOf('(')))?.[0];
        if (column) report({ rule: 'table-open-to-all', file: p.file, line: p.line, certainty: 'potential', note: `${who} can read ${name}, and it has the column ${column}` });
      } else report({ rule: 'table-open-to-all', file: p.file, line: p.line, certainty: 'likely', note: `the rule "${brief(p.name, 60)}" lets ${who} ${kind === 'all' ? 'read, change and delete' : kind === 'update' ? 'change' : 'delete'} everything in ${name}` });
    }
  }
}

// --- Login cookies that go to every subdomain ---
const ADDRESS = String.raw`(["'\x60])\.?[\w-]+\.[\w.-]+\1`;
const WIDE_COOKIE = {
  __proto__: null,
  javascript: new RegExp(String.raw`\b(?:cookie\s*:\s*\{|\.cookie\(\s*["'][\w.-]*(?:sess|sid|token|auth|jwt|login)[\w.-]*["'])[^{}]{0,300}(?:\{[^{}]{0,300})?\bdomain\s*:\s*${ADDRESS}`, 'i'),
  python: new RegExp(String.raw`^[ \t]*(?:SESSION_COOKIE_DOMAIN|REMEMBER_COOKIE_DOMAIN)\s*=\s*${ADDRESS}`, 'm'),
  ruby: /\bsession_store\b[^\n]{0,200}\bdomain:\s*(?::all\b|["']\.?[\w-]+\.[\w.-]+["'])/,
  php: new RegExp(String.raw`["'](?:session\.)?cookie_domain["']\s*(?:\]\s*=|,|=>)\s*${ADDRESS}`),
  csharp: new RegExp(String.raw`\bCookie\.Domain\s*=\s*${ADDRESS}`),
  env: /^SESSION_DOMAIN\s*=\s*["']?\.?[\w-]+\.[\w.-]+/m,
  config: /^[ \t]*server\.servlet\.session\.cookie\.domain\s*[=:]\s*\.?[\w-]+\.[\w.-]+/m,
};
WIDE_COOKIE.typescript = WIDE_COOKIE.javascript;

function checkWideCookie(file, report) {
  const pattern = WIDE_COOKIE[file.lang];
  if (!pattern || !/domain/i.test(file.text)) return;
  const m = pattern.exec(CODE.test(file.lang) ? withoutComments(file.text, file.lang) : file.text);
  if (m) report({ rule: 'cookie-for-subdomains', file: file.path, line: file.lineAt(m.index + m[0].length - 1), certainty: 'potential', note: brief(m[0].slice(m[0].toLowerCase().lastIndexOf('domain')), 80) });
}

// --- Logins from another service ---
function checkUnsigned(file, report) {
  if (!/saml|sp_?options|want_?assertions?_?signed/i.test(file.text)) return;
  const text = withoutComments(file.text, file.lang);
  // Both the message and the part with the person in it may come without a signature.
  const PAIRS = /^(?:javascript|typescript)$/.test(file.lang) ? [/\bwantAssertionsSigned\s*:\s*false\b/, /\bwantAuthnResponseSigned\s*:\s*false\b|\bwantMessageSigned\s*:\s*false\b/]
    : file.lang === 'python' ? [/["']want_assertions_signed["']\s*:\s*False\b/, /["']want_response_signed["']\s*:\s*False\b/] : null;
  const found = PAIRS?.map((p) => p.exec(text));
  if (!found?.every(Boolean) || /want_assertions_or_response_signed["']\s*:\s*True/.test(text)) return;
  report({ rule: 'outside-login-unsigned', file: file.path, line: file.lineAt(found[0].index), certainty: 'likely', note: null });
}

// --- Logins that last for a year or longer ---
const DAY = { __proto__: null, s: 1 / 86400, sec: 1 / 86400, second: 1 / 86400, seconds: 1 / 86400, m: 1 / 1440, min: 1 / 1440, minutes: 1 / 1440, h: 1 / 24, hr: 1 / 24, hrs: 1 / 24, hour: 1 / 24, hours: 1 / 24, d: 1, day: 1, days: 1, w: 7, week: 7, weeks: 7, mon: 30, month: 30, months: 30, y: 365, yr: 365, yrs: 365, year: 365, years: 365 };
const OTHER_TOKEN = /refresh|remember|api_?key|invite|share|unsubscribe|device|csrf|theme|locale|lang|consent|download|widget|embed|service_?account|cache/i;

function checkLongLogin(file, report) {
  if (!/expiresIn|setExpirationTime|timedelta|maxAge|EXPIR|LIFETIME|COOKIE_AGE|time\(\)|AddDays|AddYears|time\.Hour|\.(?:days?|years?)\b/i.test(file.text)) return;
  const text = withoutComments(file.text, file.lang);
  const hit = (index, value) => report({ rule: 'login-lasts-years', file: file.path, line: file.lineAt(index), certainty: 'likely', note: brief(value, 60) });
  for (const [pattern, read] of LONG[file.lang] ?? []) for (const m of text.matchAll(pattern)) {
    const days = read(m);
    if (!(days >= 364)) continue;
    const start = Math.max(0, text.lastIndexOf('\n', Math.max(0, m.index - 160)));
    const around = text.slice(start, m.index + m[0].length + 60);
    if (OTHER_TOKEN.test(around) || !/jwt|token|session|login|auth|sign|\bexp\b|cookie/i.test(`${around} ${file.name}`)) continue;
    return void hit(m.index, m[0]);
  }
}

// 1000 * 60 * 60 * 24 * 365, in days. unit: how many of it make one day.
function product(text, unit) {
  const numbers = text.replace(/[_lL]/g, '').split('*').map(Number);
  return numbers.some((n) => !Number.isFinite(n)) ? 0 : numbers.reduce((a, b) => a * b, 1) / unit;
}

const NUMBERS = '([\\d_]+[lL]?(?:\\s*\\*\\s*[\\d_]+[lL]?){0,6})';
const SCRIPT_LONG = [
  [/\b(?:expiresIn|setExpirationTime)\s*[:(]\s*["'`](\d+)\s*([a-z]+)["'`]/gi, (m) => Number(m[1]) * (DAY[m[2].toLowerCase()] ?? 0)],
  [new RegExp(`\\bexpiresIn\\s*:\\s*${NUMBERS}(?=\\s*[,})\\n])`, 'g'), (m) => product(m[1], 86400)],
];
const LONG = {
  javascript: SCRIPT_LONG,
  typescript: SCRIPT_LONG,
  python: [
    [/\b(?:["']?exp["']?\s*[:=]|\w*(?:EXPIR\w*|LIFETIME)\w*["']?\s*[:=])[^\n]{0,80}?timedelta\(\s*days\s*=\s*(\d+)/gi, (m) => Number(m[1])],
    [new RegExp(`\\bSESSION_COOKIE_AGE\\s*=\\s*${NUMBERS}`, 'g'), (m) => product(m[1], 86400)],
  ],
  php: [[new RegExp(`["']exp["']\\s*=>\\s*time\\(\\)\\s*\\+\\s*\\(?\\s*${NUMBERS}`, 'g'), (m) => product(m[1], 86400)]],
  java: [[new RegExp(`\\b\\w*(?:EXPIR|expir|VALIDITY|validity|LIFETIME)\\w*\\s*=\\s*${NUMBERS}\\s*;`, 'g'), (m) => Math.max(product(m[1], 86400_000), 0)]],
  kotlin: [[new RegExp(`\\b\\w*(?:EXPIR|expir|VALIDITY|validity|LIFETIME)\\w*\\s*(?::\\s*Long\\s*)?=\\s*${NUMBERS}\\s*$`, 'gm'), (m) => product(m[1], 86400_000)]],
  csharp: [
    [/\b[eE]xpires\w*\s*[:=][^;\n]{0,60}?\.AddDays\(\s*(\d+)\s*\)/g, (m) => Number(m[1])],
    [/\b[eE]xpires\w*\s*[:=][^;\n]{0,60}?\.AddYears\(\s*(\d+)\s*\)/g, (m) => Number(m[1]) * 365],
  ],
  go: [[/(?:ExpiresAt|"exp")\s*[:=][^\n]{0,80}?time\.Hour\s*\*\s*(\d+)(?:\s*\*\s*(\d+))?/g, (m) => (Number(m[1]) * Number(m[2] ?? 1)) / 24], [/(?:ExpiresAt|"exp")\s*[:=][^\n]{0,80}?AddDate\(\s*(\d+)\s*,/g, (m) => Number(m[1]) * 365]],
  ruby: [[/\bexp\w*\s*[:=][^\n]{0,60}?\b(\d+)\.(days?|years?)\.from_now/g, (m) => Number(m[1]) * (/year/.test(m[2]) ? 365 : 1)]],
};

// --- Sign-up without a message to the address ---
const CONFIRMS = /(?:verif|confirm|activat)\w*[\s_.-]*(?:e?-?mail|account|token|code|link|url)|(?:e?-?mail|account)_?\w*(?:verif|confirm|activat)|is_?(?:verified|active|activated|confirmed)|\bactive\b|\bverified\b|\botp\b|magic_?link|allauth|@?supabase|firebase|clerk|auth0|next-auth|better-auth|confirmable|MustVerifyEmail|RequireConfirmed|passport-google|cognito|keycloak|invitation|approv/i;

function checkSignUp(project, report) {
  const route = (project.routes ?? []).find((r) => /^(?:POST|ALL)$/.test(r.method) && SIGN_UP_NAME.test(spacedPath(r.path)));
  if (!route || !project.hashesPasswords || !/e-?mail/i.test(project.codeText) || CONFIRMS.test(project.codeText)) return;
  report({ rule: 'email-not-verified', file: route.file, line: route.line, certainty: 'likely', note: `${route.method} ${route.path}` });
}
