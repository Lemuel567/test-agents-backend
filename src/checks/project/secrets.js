// Looks for passwords and keys in every text file, including settings files and finished bundles.
import { KEY_PATTERNS } from '../../engine/mask.js';
import { HARMLESS_NAME, isEasyKey, isSamplePassword, looksLikeSecret, SECRET_FIELD } from '../secret-shapes.js';
import { replaceComments } from '../text/reading.js';
import { reportFirstAccounts } from '../first-accounts/index.js';

const DB_URL = /\b(postgres(?:ql)?|mysql2?|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver|cockroachdb):\/\/([^\s:/@'"`<>{}$]+):([^\s@'"`]+)@([^\s/'"`?]+)/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{16,}/g;
const PUBLIC_PREFIX = /^(VITE_|NEXT_PUBLIC_|REACT_APP_|EXPO_PUBLIC_|NUXT_PUBLIC_|GATSBY_|PUBLIC_|VUE_APP_)/;
// Only these tools put settings into the page whose name begins with PUBLIC_.
const USES_PUBLIC = ['astro', '@sveltejs/kit', '@rsbuild/core', '@builder.io/qwik', '@builder.io/qwik-city', '@qwik.dev/core', '@qwik.dev/router'];
const isPublicSetting = (name, project) => PUBLIC_PREFIX.test(name) && (!name.startsWith('PUBLIC_') || project.hasPackage(...USES_PUBLIC));
const PRIVATE_NAME = /SECRET|PRIVATE|PASSWORD|SERVICE_ROLE|SERVICE_KEY|DB_|DATABASE|MONGO|JWT_S|OPENAI|ANTHROPIC|SENDGRID|TWILIO_AUTH|SMTP/;
const SAMPLE_ENV = /\.(example|sample|template|dist)(\.|$)|\.(defaults?|test(?:ing)?|ci|travis|github|e2e|dusk[\w.]*|schema)$|(example|sample|template)\.env$|^env\.(example|sample)/i;
const CONFIG_LANGS = new Set(['json', 'yaml', 'config', 'xml', 'env', 'terraform']);
const NOT_CONFIG = /(^|\/)(package(-lock)?|composer|tsconfig[\w.]*|jsconfig|manifest|openapi|swagger|[\w.-]*schema[\w.-]*|angular|nx|turbo|lerna|renovate)\.(json|ya?ml)$|(^|\/)(locales?|i18n|lang|langs|translations?|messages)\/|(^|\/)(docker-)?compose[\w.-]*\.ya?ml$|(^|\/)\.github\//i;
// Settings for tests, the list of places where Linux looks up names, and requests that show how an API is used
const NO_SECRETS = /(^|\/)(phpunit[\w.]*\.xml(\.dist)?|nsswitch\.conf)$|(^|\/)(api|docs?|dev|postman|http)\/([\w.-]+\/)*(requests?|responses?|examples?|payloads?)\/[^/]+\.json$/i;

// Values that say about themselves that they are only an example.
const SAYS_SAMPLE = /sample|example|dummy|change.?(me|this)|placeholder|your|replace|insert|xxx|foobar|^(this|my).*(secret|key|password)|supersecret|not.?(a.?)?(real|secure)/i;

// In a sample file, words such as "email-server-password" explain what belongs there.
const JUST_WORDS = /^[a-z]+([-_. ][a-z]+)*$/i;

function isMadeUp(value) {
  if (/EXAMPLE|SAMPLE|DUMMY|PLACEHOLDER|FAKE|REDACTED|YOUR|x{6,}|0{8,}|1234567|abcdefg/i.test(value)) return true;
  const body = value.replace(/^[a-z]+[-_](live|test|ant|proj)?[-_]?/i, '');
  return new Set(body).size < 6; // Only a few different characters, such as "aaaa…".
}

function payloadOf(part) {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export default {
  id: 'secrets',
  surface: 'Passwords and keys in files',
  fields: ['security'],
  applies: () => true,

  async run({ project, report }) {
    for (const file of project.all) {
      if (/(^|\/)(package-lock|npm-shrinkwrap)\.json$|pnpm-lock\.yaml$/.test(file.path) || file.lang === 'lock') continue;
      findKeys(file, project, report);
      if (file.lang === 'env') readEnv(file, project, report);
      else if (CONFIG_LANGS.has(file.lang) && !NOT_CONFIG.test(file.path) && !NO_SECRETS.test(file.path) && !file.isTest) readConfig(file, project, report);
      if (/(^|\/)(firestore|storage|database)\.rules(\.json)?$/.test(file.path)) readFirebaseRules(file, report);
    }
    reportFirstAccounts(project, report);
  },
};

function findKeys(file, project, report) {
  const isSample = file.isTest || file.isExample || file.lang === 'docs';
  const hit = (rule, index, certainty, note, secret) => report({ rule, file: file.path, line: file.lineAt(index), certainty: isSample && certainty !== 'potential' ? 'potential' : certainty, note, secrets: secret ? [secret] : [] });
  // A .env file that git ignores is where keys belong. readEnv() handles those.
  const isPrivateEnv = file.lang === 'env' && !SAMPLE_ENV.test(file.name);

  for (const { name, re, level } of KEY_PATTERNS) {
    for (const m of file.text.matchAll(re)) {
      if (name === 'Private key') {
        const body = file.text.slice(m.index + m[0].length, m.index + 400).replace(/\\[rn]|\s|["'`+]/g, '').split('-----')[0];
        if (!/^[A-Za-z0-9+/=:,.-]{60,}/.test(body) || isMadeUp(body.slice(0, 80))) continue;
        hit('private-key-file', m.index, 'confirmed');
        continue;
      }
      if (isPrivateEnv || isMadeUp(m[0])) continue;
      if (level === 'public') {
        if (!/firebase|authDomain|messagingSenderId|identitytoolkit|securetoken\.googleapis|maps\.googleapis/i.test(file.text)) hit('browser-api-key', m.index, 'potential', name, m[0]);
        else if (/maps\.googleapis/i.test(file.text)) hit('browser-api-key', m.index, 'likely', name, m[0]);
      } else hit(level === 'low' ? 'test-key' : /webhook|bot token/i.test(name) ? 'leaked-webhook' : 'leaked-key', m.index, 'confirmed', name, m[0]);
    }
  }
  for (const m of file.text.matchAll(JWT)) {
    const claims = payloadOf(m[1]);
    // Every Supabase project on a developer's own computer has the same key, with this name in it.
    if (claims?.role === 'service_role' && claims.iss !== 'supabase-demo' && !isPrivateEnv) hit('leaked-key', m.index, 'confirmed', 'Supabase service key. It skips every access rule in your database', m[0]);
  }
  if (!isPrivateEnv) {
    for (const m of file.text.matchAll(DB_URL)) {
      if (isSamplePassword(m[3], m[4]) || /^\s*(#|\/\/|\*)/.test(file.lines[file.lineAt(m.index) - 1])) continue;
      // The name of a container, such as "postgres:5432", can only be reached by the containers next to it.
      const isNearby = !/[.\]]/.test(m[4]);
      if (isNearby && (file.lang === 'docs' || SAMPLE_ENV.test(file.name))) continue;
      hit('database-password-in-url', m.index, isNearby ? 'potential' : 'confirmed', `${m[1]} at ${m[4]}`, m[3]);
    }
  }
  void project;
}

function readEnv(file, project, report) {
  const isSample = SAMPLE_ENV.test(file.name);
  let secrets = 0;
  file.lines.forEach((text, i) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][\w.]*)\s*=\s*(["']?)(.*?)\2\s*(?:#.*)?$/.exec(text);
    if (!m || !m[3]) return;
    const [, name, , value] = m;
    if (!isSample && !file.isExample && !file.isTest && isEasyKey(name, value) && !isRefused(value, project)) reportEasyKey(file, i + 1, name, value, report);
    if (isPublicSetting(name, project) && PRIVATE_NAME.test(name) && !/ANON|PUBLISHABLE|PUBLIC_KEY/.test(name) && !HARMLESS_NAME.test(name)) report({ rule: 'secret-in-public-setting', file: file.path, line: i + 1, certainty: isSample ? 'likely' : 'confirmed', note: name, secrets: [value] });
    const hasPassword = /:\/\/[^\s:/@]{1,200}:([^\s@]{1,200})@([^\s/]+)/.exec(value);
    const isSecret = (SECRET_FIELD.test(name.toLowerCase()) && looksLikeSecret(value, name)) || (hasPassword && !isSamplePassword(hasPassword[1], hasPassword[2])) || KEY_PATTERNS.some((k) => k.level !== 'public' && new RegExp(k.re.source).test(value) && !isMadeUp(value));
    if (!isSecret || (isSample && (SAYS_SAMPLE.test(value) || JUST_WORDS.test(value)))) return;
    secrets++;
    if (isSample && !hasPassword && !KEY_PATTERNS.some((k) => new RegExp(k.re.source).test(value))) report({ rule: 'hardcoded-secret', file: file.path, line: i + 1, certainty: 'potential', note: `${name} looks like a real value`, secrets: [value] });
  });
  if (isSample || !secrets || file.isExample || file.isTest) return;
  const ignored = project.isIgnored(file.path);
  const note = `${secrets} ${secrets === 1 ? 'value looks' : 'values look'} secret`;
  if (project.origin === 'github') report({ rule: 'env-file-included', file: file.path, line: 1, certainty: 'confirmed', note });
  else if (ignored) report({ rule: 'env-file-in-zip', file: file.path, line: 1, certainty: 'confirmed', note });
  else report({ rule: 'env-file-included', file: file.path, line: 1, certainty: 'likely', note });
}

// Settings for a developer's own computer or for tests may have an easy key.
const AT_HOME = /(?:^|[/._-])(?:dev|development|local|test|tests|testing|e2e|ci|sample|example|demo)(?:[/._-]|$)|(?:^|\/)\.(?:github|gitlab|circleci|travis)/i;

// Settings of tools that run the tests
const FOR_TESTS = /(?:^|\/)(?:pyproject\.toml|setup\.cfg|tox\.ini|pytest\.ini|phpunit[\w.]*|jest[\w.-]*|vitest[\w.-]*|\.pre-commit[\w.-]*)$/i;

// if key == "changethis": raise …, so the app does not start with it
function isRefused(value, project) {
  const text = value.trim();
  if (!project.codeText.includes(text)) return false;
  const quoted = `["'\`]${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'\`]`;
  return new RegExp(`(?:[!=]=|\\bin|\\bis|\\bequals\\(|includes\\(|StartsWith\\(|startswith\\()[ \\t]{0,4}[[({]?[ \\t]{0,4}${quoted}|${quoted}[ \\t]{0,4}(?:[!=]=|\\bin\\b)`).test(project.codeText);
}

function reportEasyKey(file, line, name, value, report) {
  report({ rule: 'easy-secret', file: file.path, line, certainty: AT_HOME.test(file.path) ? 'potential' : 'likely', note: `${name} is ${value.trim().length < 10 ? `only ${value.trim().length} characters long` : 'made of common words'}`, secrets: [value] });
}

// One of many short names in a list: "PASS": "Blockpass"
const SHORT_NAME = /^\s*"[A-Z\d]{2,10}"\s*:\s*"[A-Z][\w .&'-]*",?\s*$/;
const NEEDS_QUOTES = /\.(tf|tfvars|hcl|toml)$/;

function readConfig(file, project, report) {
  file.lines.forEach((text, i) => {
    const m = file.lang === 'xml'
      ? /<([\w.-]+)>([^<]{4,})<\/\1>|(?:name|key)="([\w.:-]+)"\s+(?:value|connectionString)="([^"]{4,})"/i.exec(text)
      : /^\s*(?:-\s+)?["']?([\w.-]+)["']?\s*[:=]\s*(["']?)([^"'#,]{4,}?)\2\s*,?\s*(?:#.*)?$/.exec(text);
    if (!m) return;
    const name = file.lang === 'xml' ? m[1] ?? m[3] : m[1];
    const value = file.lang === 'xml' ? m[2] ?? m[4] : m[3];
    if (NEEDS_QUOTES.test(file.name) && !m[2]) return; // random_string.password.result points to another place.
    if (file.lang === 'json' && SHORT_NAME.test(text) && SHORT_NAME.test(file.lines[i - 1] ?? '') && SHORT_NAME.test(file.lines[i + 1] ?? '')) return;
    if (/^(?:yaml|config|xml)$/.test(file.lang) || /(?:^|\/)(?:appsettings[\w.]*|config|settings|default|production)\.json$/i.test(file.path)) if (!file.isExample && !FOR_TESTS.test(file.path) && !/^test|testing|not[-_ ]?for[-_ ]?prod/i.test(value) && isEasyKey(name, value)) return isRefused(value, project) ? null : reportEasyKey(file, i + 1, name, value, report);
    if (/^api_?key$/i.test(name) && /["']?authDomain["']?\s*:/.test(file.text)) return; // Firebase hands this one to every browser.
    if (SECRET_FIELD.test(name) && looksLikeSecret(value, name) && !(/(^|\/)(\.travis|\.gitlab-ci|\.circleci|\.github|test|ci)/.test(file.path) && SAYS_SAMPLE.test(value)) && !/^[\w-]*\.(json|ya?ml|pem|key|crt)$/.test(value)) report({ rule: 'hardcoded-secret', file: file.path, line: i + 1, certainty: file.isExample ? 'potential' : 'likely', note: `The value of "${name}" is written out`, secrets: [value] });
    const connection = /\b(?:password|pwd)\s*=\s*([^;"']{4,})/i.exec(text);
    if (connection && /(server|data source|host)\s*=/i.test(text) && looksLikeSecret(connection[1], 'password')) report({ rule: 'database-password-in-url', file: file.path, line: i + 1, certainty: 'confirmed', note: 'Connection text with a password', secrets: [connection[1]] });
  });
}

function readFirebaseRules(file, report) {
  const text = replaceComments(file.text, /\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
  for (const m of text.matchAll(/\ballow\s+([\w,\s]{1,200}?)(?::\s*if\s+true\s*)?;/g)) if (/read|write|create|update|delete/.test(m[1])) report({ rule: 'firebase-open-rules', file: file.path, line: file.lineAt(m.index), certainty: 'confirmed', note: `${m[1].trim().replace(/\s+/g, ' ')} is allowed for everyone` });
  for (const m of text.matchAll(/request\.time\s*<\s*timestamp\.date\((\d{4}),\s*(\d+),\s*(\d+)\)/g)) {
    if (new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) > new Date()) report({ rule: 'firebase-open-rules', file: file.path, line: file.lineAt(m.index), certainty: 'confirmed', note: `Test mode: open to everyone until ${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` });
  }
  if (file.name.endsWith('.json')) for (const m of text.matchAll(/"\.(read|write)"\s*:\s*"?true"?/g)) report({ rule: 'firebase-open-rules', file: file.path, line: file.lineAt(m.index), certainty: 'confirmed', note: `Everyone can ${m[1]}` });
}
