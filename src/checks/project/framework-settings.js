// Settings of Spring, ASP.NET, Rails, Go and PHP apps.
import { looksLikeSecret } from '../secret-shapes.js';
import { withoutComments } from '../text/reading.js';

const isSpring = (f) => /^(application|bootstrap)([-.][\w-]+)?\.(properties|ya?ml)$/i.test(f.name);
const isDotnet = (f) => /^web(\.release|\.production)?\.config$/i.test(f.name) || /^appsettings(\.\w+)?\.json$/i.test(f.name);
const isRails = (f) => /(^|\/)config\/(environments\/production|initializers\/\w+|application)\.rb$/.test(f.path);
const FOR_WORK = /[-_.](dev(elopment)?|test(ing)?|local|ci|docker|h2|debug)\b/i; // application-dev.yml, appsettings.Development.json

export const isFrameworkSetting = (f) => !f.isTest && (isSpring(f) || isDotnet(f) || isRails(f) || OPEN_TO_ALL.some(([lang, pattern, , , , place]) => lang === f.lang && (!place || place.test(f.path)) && pattern.test(f.text)));

// The part after the colon in ${JWT_SECRET:abc} is used when the setting is missing.
const NEEDS_VALUE = /SECRET|JWT_?KEY|TOKEN|PASSWORD|PRIVATE|API_?KEY|SIGNING/i;
const NOT_SECRET = /_?URL$|EXPIR|TTL|ISSUER|AUDIENCE|HEADER|PREFIX|ALGO|ENABLED|VALIDITY/i;
export function fixedDefault(value, key = '') {
  const m = /^\$\{([\w.-]+):([^{}]{3,})\}$/.exec(value);
  const name = `${key}_${m?.[1] ?? ''}`.replace(/[^A-Za-z\d]+/g, '_');
  return m && NEEDS_VALUE.test(name) && !NOT_SECRET.test(name) ? { name: m[1], value: m[2] } : null;
}

const OPEN_TO_ALL = [
  ['go', /^[ \t]*(?:import\s+)?_\s+"net\/http\/pprof"/m, 'inside-page-open', 'potential', 'net/http/pprof adds pages that show what the program is doing'],
  ['go', /\bhttp\.FileServer(?:FS)?\s*\(\s*(?:http\.Dir\s*\(\s*"(?:\.{0,2}\/?)"\s*\)|os\.DirFS\s*\(\s*"(?:\.{0,2}\/?)"\s*\))/, 'whole-folder-served', 'confirmed', 'http.FileServer shows every file in this folder'],
  ['go', /\bhttp\.FileServer\s*\(\s*http\.Dir\s*\(\s*"[^"]*(?:upload|file|media|storage|data|document)[^"]*"\s*\)/i, 'directory-listing', 'likely', 'http.FileServer lists the names of all files in a folder'],
  ['template', /<%@\s*(?:Page|Master)\b[^%]{0,600}?\bvalidateRequest\s*=\s*"false"/i, 'input-check-off', 'likely', 'validateRequest="false"'],
  ['csharp', /\[ValidateInput\(\s*false\s*\)\]/, 'input-check-off', 'likely', '[ValidateInput(false)]'],
  ['csharp', /\.UseDirectoryBrowser\(/, 'directory-listing', 'confirmed', 'UseDirectoryBrowser() shows every file name'],
  ['php', /\bphpinfo\s*\(/, 'inside-page-open', 'likely', 'phpinfo() shows all settings of the server'],
  ['php', /^[ \t]*['"]debug['"]\s*=>\s*true\b/m, 'debug-mode-on', 'confirmed', "'debug' => true", /(?:^|\/)config\/app\.php$/],
  ['php', /^[ \t]*['"]debug['"]\s*=>[^\n]{0,40}\benv\(\s*['"]APP_DEBUG['"]\s*,\s*true\s*\)/m, 'debug-mode-on', 'potential', 'It is on when APP_DEBUG is missing', /(?:^|\/)config\/app\.php$/],
  ['php', /\bdefine\s*\(\s*['"]WP_DEBUG['"]\s*,\s*true\s*\)(?![\s\S]{0,3000}?['"]WP_DEBUG_DISPLAY['"]\s*,\s*false)/i, 'debug-mode-on', 'likely', 'WP_DEBUG is on. Set it to false on the live site'],
  ['php', /\bdefine\s*\(\s*['"]YII_DEBUG['"]\s*,\s*true\s*\)/, 'debug-mode-on', 'likely', 'YII_DEBUG is on. Take the line out on the live site'],
];

export function readFramework(file, project, hit) {
  if (isSpring(file)) readSpring(file, project, hit);
  if (isDotnet(file)) readDotnet(file, hit);
  if (isRails(file)) readRails(file, hit);
  for (const [lang, pattern, rule, certainty, note, place] of OPEN_TO_ALL) {
    const m = lang === file.lang && (!place || place.test(file.path)) ? pattern.exec(withoutComments(file.text, lang)) : null;
    // A page of Laravel or Symfony cannot be opened by itself. It depends on who gets to the address that shows it.
    const isInside = rule === 'inside-page-open' && lang === 'php' && /(?:^|\/)(?:resources\/views|templates|views)\/|\.blade\.php$/.test(file.path);
    if (m) hit(rule, m.index + m[0].search(/\S/), isInside ? 'potential' : certainty, isInside ? `${note}. Make sure that only admins can open this page` : note);
  }
}

// --- Spring: application.properties and application.yml ---
// { key: "server.error.include-stacktrace", value, index }
export function settingsOf(file) {
  const out = [];
  if (/\.properties$/i.test(file.name)) {
    for (const m of file.text.matchAll(/^[ \t]*([\w.[\]-]+)[ \t]*[=:][ \t]*([^\n]*)$/gm)) out.push({ key: m[1], value: m[2].trim(), index: m.index + m[0].search(/\S/) });
    return out;
  }
  const above = []; // The keys that the line is under: { indent, name }
  for (const m of file.text.matchAll(/^([ ]*)(?:-[ ]+)?["']?([\w.[\]*-]+)["']?[ ]*:(?:[ ]+([^\n#]*))?(?:#[^\n]*)?$/gm)) {
    while (above.length && above.at(-1).indent >= m[1].length) above.pop();
    const value = (m[3] ?? '').trim().replace(/^(["'])(.*)\1$/, '$2');
    above.push({ indent: m[1].length, name: m[2] });
    if (value) out.push({ key: above.map((a) => a.name).join('.'), value, index: m.index + m[1].length });
  }
  return out;
}

function readSpring(file, project, hit) {
  if (FOR_WORK.test(file.name)) return;
  const all = settingsOf(file);
  const plain = (key) => key.toLowerCase().replace(/[-_]/g, '');
  const get = (name) => all.find((s) => plain(s.key) === plain(name));
  const hasGuard = project.packageText.includes('spring-boot-starter-security');
  for (const s of all) {
    const fixed = fixedDefault(s.value, s.key);
    if (fixed) hit('default-secret', s.index, 'confirmed', `Used when ${fixed.name} is missing`, [fixed.value]);
  }
  const pages = get('management.endpoints.web.exposure.include');
  if (pages && /\*|\b(env|heapdump|beans|configprops|threaddump)\b/.test(pages.value)) hit('inside-page-open', pages.index, hasGuard ? 'potential' : 'likely', `/actuator shows ${/\*/.test(pages.value) ? 'everything' : pages.value}: settings, addresses and a copy of the memory`);
  const console = get('spring.h2.console.enabled');
  if (console?.value === 'true') hit('inside-page-open', console.index, get('spring.h2.console.settings.web-allow-others')?.value === 'true' ? 'confirmed' : 'potential', 'The H2 console lets people run database commands');
  const trace = get('server.error.include-stacktrace');
  if (trace && /^(always|on[-_]?(trace[-_]?)?param)$/i.test(trace.value)) hit('error-details-leak', trace.index, 'confirmed', `${trace.key} = ${trace.value}`);
  for (const name of ['server.servlet.session.cookie.http-only', 'server.servlet.session.cookie.secure']) if (get(name)?.value === 'false') hit('weak-login-cookie', get(name).index, 'confirmed', `${name} = false`);
  const tables = get('spring.jpa.hibernate.ddl-auto') ?? get('spring.jpa.properties.hibernate.hbm2ddl.auto');
  if (tables && /^create(-drop)?$/.test(tables.value)) {
    const address = get('spring.datasource.url')?.value ?? '';
    if (address && !/:(h2|hsqldb|derby):|:mem:/.test(address)) hit('database-emptied', tables.index, 'likely', `ddl-auto = ${tables.value} throws all tables away first`);
  }
}

// --- ASP.NET: Web.config and appsettings.json ---
function readDotnet(file, hit) {
  if (FOR_WORK.test(file.name)) return;
  const text = file.text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const each = (pattern, act) => { for (const m of text.matchAll(pattern)) act(m); };
  if (/\.json$/i.test(file.name)) {
    each(/"DetailedErrors"\s*:\s*true/g, (m) => hit('error-details-leak', m.index, 'confirmed', 'DetailedErrors shows the full error to visitors'));
    return;
  }
  each(/<compilation\b[^<>]*\bdebug\s*=\s*"true"/gi, (m) => hit('debug-mode-on', m.index, 'likely', '<compilation debug="true">'));
  each(/<trace\b[^<>]*\benabled\s*=\s*"true"/gi, (m) => hit('inside-page-open', m.index, /localOnly\s*=\s*"true"/i.test(m[0]) ? 'potential' : 'likely', 'trace.axd shows the last requests of all visitors'));
  each(/<customErrors\b[^<>]*\bmode\s*=\s*"Off"|<httpErrors\b[^<>]*\berrorMode\s*=\s*"Detailed"/gi, (m) => hit('error-details-leak', m.index, 'confirmed', /customErrors/i.test(m[0]) ? '<customErrors mode="Off">' : '<httpErrors errorMode="Detailed">'));
  each(/<httpCookies\b[^<>]*\bhttpOnlyCookies\s*=\s*"false"/gi, (m) => hit('weak-login-cookie', m.index, 'confirmed', 'httpOnlyCookies="false"'));
  each(/\bvalidateRequest\s*=\s*"false"|\brequestValidationMode\s*=\s*"2\.0"|\benableHeaderChecking\s*=\s*"false"/gi, (m) => hit('input-check-off', m.index, 'likely', m[0]));
  each(/\benableViewStateMac\s*=\s*"false"/gi, (m) => hit('unsafe-deserialization', m.index, 'confirmed', 'Without this check, visitors can change the hidden page data that the server reads back'));
  each(/<directoryBrowse\b[^<>]*\benabled\s*=\s*"true"/gi, (m) => hit('directory-listing', m.index, 'confirmed', '<directoryBrowse enabled="true">'));
  each(/<machineKey\b[^<>]*\b(?:validation|decryption)Key\s*=\s*"([0-9A-F]{16,})/gi, (m) => hit('hardcoded-secret', m.index, 'confirmed', 'The machineKey signs the login cookies', [m[1]]));
  each(/<credentials\b[^<>]*\bpasswordFormat\s*=\s*"(Clear|MD5|SHA1)"/gi, (m) => hit(m[1] === 'Clear' ? 'plain-text-password' : 'fast-password-hash', m.index, 'confirmed', `passwordFormat is ${m[1]}`));
  each(/<user\b[^<>]*\bname\s*=\s*"([^"]+)"[^<>]*\bpassword\s*=\s*"([^"]+)"/gi, (m) => hit('hardcoded-login', m.index, 'confirmed', `The account "${m[1]}"`, [m[2]]));
  each(/<add\b[^<>]*\bkey\s*=\s*"([^"]*(?:password|secret|apikey|api_key|token)[^"]*)"[^<>]*\bvalue\s*=\s*"([^"]+)"/gi, (m) => { if (looksLikeSecret(m[2], m[1])) hit('hardcoded-secret', m.index, 'likely', `The value of "${m[1]}" is written out`, [m[2]]); });
}

// --- Rails ---
function readRails(file, hit) {
  const text = withoutComments(file.text, 'ruby');
  const each = (pattern, act) => { for (const m of text.matchAll(pattern)) act(m, m.index + m[0].search(/\S/)); };
  each(/\bsession_store\b[^\n]*\bhttp_?only:\s*false/g, (m, i) => hit('weak-login-cookie', i, 'confirmed', 'httponly: false'));
  each(/["']X-Frame-Options["']\s*(?:\]\s*=|=>)\s*["']ALLOWALL["']/gi, (m, i) => hit('no-security-headers', i, 'likely', 'X-Frame-Options is switched off'));
  if (!/production\.rb$|application\.rb$/.test(file.path)) return;
  each(/\bconsider_all_requests_local\s*=\s*true/g, (m, i) => hit('error-details-leak', i, 'confirmed', 'consider_all_requests_local = true shows the full error page to visitors'));
  each(/\ballow_forgery_protection\s*=\s*false|\bdefault_protect_from_forgery\s*=\s*false/g, (m, i) => hit('csrf-off', i, 'confirmed', m[0]));
}
