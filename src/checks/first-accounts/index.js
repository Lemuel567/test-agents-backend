// Accounts that come with the app and have a password that everybody tries first: admin/admin123 in an SQL file, in a script that fills
// the database, or in the settings of a framework. The passwords themselves never appear in the report.
import { replaceComments, withoutComments } from '../text/reading.js';
import { isGuessed, POWER } from './easy.js';
import { accountsInCalls, accountsInObjects } from './in-code.js';
import { accountsInMaps } from './in-maps.js';
import { accountsInSettings, accountsInYaml } from './in-settings.js';
import { accountsInSql, tablesIn } from './in-sql.js';

const MOST = 5; // in one file that are shown. The others are counted.
const TRIED = 1000; // passwords of one file that are compared with the easy ones
const SOME_ACCOUNT = /pass|pwd|crypt|argon|admin|root|superuser|sandi|senha|clave|contrasen/i;
const INSERTS = /\binsert\s+(?:(?:or\s+)?ignore\s+)?into\b/i;
const SETTINGS = /^(?:docker|yaml|env|config|shell|xml|terraform)$/;
// Labels in many languages, tests, descriptions of an API, and collections of requests for a tool
const LEFT_OUT = /(^|\/)(?:factories|locales?|langs?|languages?|i18n|translations?|\.github|\.gitlab|\.circleci)\/|(?:swagger|openapi|postman|insomnia|thunder|hoppscotch|bruno|collection)[^/]*\.\w+$|thunder_client\/|\.d\.ts$|\.min\.js$|\.gitlab-ci|\.travis/i;
const SAMPLE_SETTINGS = /\.(?:example|sample|template|dist)(?:\.|$)|(?:^|[./_-])(?:example|sample|template)[./_-]/i;
const FOR_DEVELOPERS = /NODE_ENV|\bdevelopment\b|IsDevelopment|settings\.DEBUG|\bAPP_ENV\b|environment\(\s*['"]local|@Profile\(\s*\{?\s*"(?:dev|test|local)/i;
const FILE_FOR_DEVELOPERS = /(?:^|[./_-])(?:dev|devcontainer|development|local|test|ci|override)[./_-]|(?:^|\/)Makefile$/i;

const blank = (m) => m.replace(/[^\n]/g, ' ');
function readable({ text, lang }) {
  if (lang === 'json') return text;
  return lang === 'sql' ? replaceComments(text, /^[ \t]*(?:--|#).*$/gm, blank) : withoutComments(text, lang === 'shell' ? 'python' : lang);
}

const shortName = (name) => name.split('@')[0].slice(0, 40);
// When the password is like the name, the name would tell the password.
const isLike = (name, secret) => shortName(name).toLowerCase().includes(secret.toLowerCase());

// Everything in one file: [{ line, isSure, note }]
function accountsIn(file, columnsOf, onPlain, hide) {
  const found = new Map();
  let tried = 0;
  const add = (at, names, secret, hasPower, note) => {
    if (!secret) return;
    const line = file.lineAt(at);
    const known = found.get(line);
    hide(line, secret);
    if (known?.note || (known && !names.length) || tried++ >= TRIED || !isGuessed(secret, names)) return; // Two ways of looking can meet the same account.
    const isForDevelopers = FILE_FOR_DEVELOPERS.test(file.path) || FOR_DEVELOPERS.test(file.text.slice(Math.max(0, at - 500), at + 200)) || /change/i.test(secret);
    const isSure = !isForDevelopers && (hasPower || names.some((n) => POWER.test(n)));
    found.set(line, { line, isSure, note: note ?? (!names.length ? null : isLike(names[0], secret) ? 'An account with a password like its own name' : `The account "${shortName(names[0])}"`) });
  };
  if (SETTINGS.test(file.lang) && !SAMPLE_SETTINGS.test(file.path)) {
    accountsInSettings(file.text, add);
    if (file.lang === 'yaml') accountsInYaml(file.text, add);
  }
  if (!file.isCode && !/^(?:sql|json|shell)$/.test(file.lang)) return [...found.values()];
  const text = readable(file);
  if (file.lang !== 'json' && INSERTS.test(text)) accountsInSql(text, columnsOf, add, file.lang === 'sql' ? (at) => onPlain(file.lineAt(at)) : undefined);
  if (file.lang !== 'sql') accountsInObjects(text, add, { isJson: file.lang === 'json' });
  if (file.lang !== 'sql' && file.lang !== 'json') accountsInCalls(text, add);
  if (file.lang !== 'sql') accountsInMaps(text, add);
  return [...found.values()];
}

/** Reports the accounts that have an easy password from the start, and SQL files with passwords that everybody can read. */
export function reportFirstAccounts(project, report) {
  const files = project.all.filter((f) => !f.isTest && f.lang !== 'lock' && !LEFT_OUT.test(f.path) && SOME_ACCOUNT.test(f.text));
  let tables = null;
  const columnsOf = (name) => (tables ??= tablesIn(files.filter((f) => /\bcreate\s+table\b/i.test(f.text)).map((f) => f.text))).get(name);
  for (const file of files) {
    let plain = null;
    const found = accountsIn(file, columnsOf, (line) => (plain ??= line), (line, value) => project.hideInReport(file.path, line, value)).sort((a, b) => b.isSure - a.isSure || a.line - b.line);
    found.slice(0, MOST).forEach(({ line, isSure, note }, i) => {
      const more = i === MOST - 1 ? found.length - MOST : 0;
      report({ rule: 'easy-first-account', file: file.path, line, certainty: isSure ? 'likely' : 'potential', note: [note, more > 0 && `${more} more in this file`].filter(Boolean).join(', and ') || undefined });
    });
    // Passwords in an SQL file only work as they are when the app does not protect them.
    if (plain && !project.hashesPasswords) report({ rule: 'plain-text-password', file: file.path, line: plain, certainty: 'likely', note: 'Everybody can read the passwords of the accounts in this file' });
  }
}
