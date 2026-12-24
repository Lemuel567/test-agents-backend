// Plain PHP without a framework: every file is a page with an address of its own, and nothing stands in front of it.
// So each page has to ask for the login itself, or include a file that does.
import { createPhpApp } from '../text/php-input.js';
import { createReader, INPUT } from './php-flow.js';

// In these, one file answers every address and the rest cannot be opened by itself.
const FRAMEWORK = /"(?:laravel\/framework|laravel\/lumen-framework|symfony\/(?:framework-bundle|symfony)|cakephp\/cakephp|yiisoft\/yii2?|codeigniter4?\/\w+|slim\/slim|laminas\/laminas-mvc|phalcon\/[\w-]+|drupal\/core[\w-]*|roots\/wordpress|johnpbloch\/wordpress\w*|mezzio\/mezzio|flightphp\/core|leafs\/leaf|typo3\/cms-core|joomla\/[\w-]+|craftcms\/cms)"/;
const WORDPRESS = /^\s*\*?\s*(?:Plugin|Theme) Name\s*:/m;
// if (!defined('ABSPATH')) exit; and scripts for the command line
const NOT_A_PAGE = /\bdefined\s*\(\s*['"]\w+['"]\s*\)\s*(?:\)|or\b|\|\|)|\bphp_sapi_name\s*\(|\bPHP_SAPI\b/i;
const PARTS_FOLDER = /(^|\/)(?:_?(?:includes?|inc|partials?|parts?|templates?|layouts?|libs?|librar(?:y|ies)|classes|class|config|configs|models?|helpers?|functions?|vendor|views?|components?|src|core|lang|languages?|migrations?|seeds?|seeders?|cron|bin|cli|scripts))\//i;
const PUBLIC_FOLDER = /(^|\/)(?:public|public_html|htdocs|www|web|html)\/$/;
// Shows something, or stops
const DOES_SOMETHING = /(?<![\w$>:])(?:echo|print|printf|exit|die|readfile|header|http_response_code)\b|^\s*=|\$_(?:SESSION|COOKIE)\b/;
const SHOWS_HTML = /^\s*<(?![?])\S|\?>\s*<(?![?])\S/;

// Everybody may add to these: a contact form, a counter, a first step of an account
const FOR_ALL = /visit|hits?$|counter|stat(?:s|istic)|(?:^|_|hit|access|error|audit|activity)logs?(?:$|_)|attempt|session|token|reset|cart|basket|wish|contact|message|feedback|enquir|inquir|subscri|newsletter|mail|poll|vote|view|captcha|guest|lead|quer(?:y|ies)|testimonial|review|comment|rating|otp|verif|chat/i;
const PEOPLE = /user|member|customer|account|client|patient|student|login|regist|people|person|seller|vendor|voter|passenger/i;
// Only the people who run the site add to these.
const BY_STAFF = /product|item|categor|menu|doc|staff|employee|teacher|course|subject|admin|room|price|setting|config|department|class|fee|salar|grade|mark|result|stock|brand|notice|news|post|page|event|candidate|party|train|flight|bus|movie|slide|banner|gallery/i;
const ROLE_COLUMN = /\b(?:\w*role\w*|is_?admin|user_?type|user_?level|privilege\w*)\b/i;
// $user['role'], $role, "INSERT INTO users (name, role)". Not the role="button" of a page.
const HAS_ROLES = /\[\s*['"](?:user_?)?(?:role\w*|type|level)['"]\s*\]|\$\w*role\b|\bis_?admin\b|\buser_?type\b|,\s*`?role`?\s*[,)]|`role`/i;

const HINT = {
  group: 'php pages',
  title: 'Some PHP pages change or show private data without a login check',
  fix: 'Start each of these pages with a login check, or include a file that has one. Leave out only the pages that are meant for everybody.',
  example: "session_start();\nif (empty($_SESSION['user_id'])) {\n    header('Location: login.php');\n    exit;\n}",
};

export const phpPages = (project) => (project.phpPages ??= findPages(project));

function findPages(project) {
  const infos = (project.phpFiles ?? []).filter((i) => !i.file.isExample);
  if (!infos.length || FRAMEWORK.test(project.packageText) || project.copied.some((c) => c.isSystem && c.label !== 'phpMyAdmin') || project.files.some((f) => f.name === 'artisan' || /^wp-(?:config|load|settings)/.test(f.name))) return [];
  // A copied stylesheet can name a theme too. A real one stands next to functions.php.
  if (project.files.some((f) => (/\.php$/.test(f.name) || (f.name === 'style.css' && project.byPath.has(f.path.replace(/style\.css$/, 'functions.php')))) && WORDPRESS.test(f.text.slice(0, 2000)))) return [];
  const app = createPhpApp(infos);
  const reader = createReader(app, infos);
  // Whether visitors can make an account by themselves, and whether accounts differ in what they may do
  const signUp = infos.some((i) => !/admin/i.test(i.file.path) && i.list.some((s) => isSignUp(s.code)));
  const hasRoles = project.files.some((f) => /^(?:php|sql)$/.test(f.lang) && HAS_ROLES.test(f.text));
  const folders = protectedFolders(project);
  return pagesOf(project, infos, app).map((page) => routeOf(page, reader, { signUp, hasRoles, folders })).filter(Boolean);
}

// Which files are pages, and at which address: { info, path, isSure }
function pagesOf(project, infos, app) {
  const parts = new Set(); // Files that another one includes
  const maybe = []; // include "pages/$page.php" can load any file of that folder, include $dir . '/menu.php' any menu.php.
  for (const info of infos) {
    for (const s of info.list) {
      if (!/^\s*@?\s*(?:include|require)(?:_once)?\b/.test(s.code)) continue;
      const other = app.included(info, s);
      if (other) parts.add(other);
      else if (/\$\w/.test(s.bare) || s.strings.some((q) => /\$\w/.test(q.value))) maybe.push(couldBe(s, info.file));
    }
  }
  const linked = linksIn(project);
  const root = rootOf(infos);
  const out = [];
  for (const info of infos) {
    const { path, name } = info.file;
    if ((PUBLIC_FOLDER.test(root) && !path.startsWith(root)) || !/\.php$/i.test(path) || NOT_A_PAGE.test(info.whole.slice(0, 1500))) continue;
    const isLinked = linked.has(name.toLowerCase());
    const address = path.startsWith(root) ? path.slice(root.length) : path;
    if (!isLinked && (parts.has(info) || PARTS_FOLDER.test(address))) continue;
    if (doesSomething(info)) out.push({ info, path: `/${address}`, isSure: !maybe.some((is) => is(path)) });
  }
  return out;
}

// Which files a statement can include when part of the name is only known later.
function couldBe(s, file) {
  const texts = s.strings.map((q) => q.value.replace(/\{?\$[^/'"]*/g, '$'));
  const name = texts.map((t) => /(?:^|\/)([\w.-]+\.php)$/i.exec(t)?.[1]).find(Boolean);
  if (name) return (path) => path.endsWith(`/${name}`) || path === name;
  const folder = texts.map((t) => /^(?:\$|\.{1,2})?\/?((?:[\w-]+\/)+)/.exec(t)?.[1]).find(Boolean);
  if (folder) return (path) => path.includes(folder);
  const own = file.path.slice(0, -file.name.length);
  return (path) => path.startsWith(own) && !path.slice(own.length).includes('/');
}

// The folder that the web server shows: the one that holds the first index.php. With public/ or htdocs/, nothing outside of it can be opened.
function rootOf(infos) {
  const folders = infos.filter((i) => i.file.name.toLowerCase() === 'index.php').map((i) => i.file.path.slice(0, -i.file.name.length));
  const depth = (f) => f.split('/').length;
  const least = Math.min(...folders.map(depth));
  const first = folders.filter((f) => depth(f) === least);
  return first.length === 1 ? first[0] : first.find((f) => PUBLIC_FOLDER.test(f)) ?? '';
}

// Files that a form, a link or a script of the app opens: <form action="routers/add-item.php">, $.post('save.php', …)
function linksIn(project) {
  const out = new Set();
  for (const f of project.files) {
    if (f.isTest || !/\.php\b/i.test(f.text)) continue;
    for (const m of f.text.matchAll(/\b(?:action|href|url|location|fetch|post|get|ajax|open|load|src)\b[^\w\n]{1,12}(?:[^"'\s<>(){}]{0,120}\/)?([\w.-]{1,80}\.php)\b/gi)) out.add(m[1].toLowerCase());
  }
  return out;
}

// Files that only hold functions, classes or values are no pages.
function doesSomething(info) {
  if (SHOWS_HTML.test(info.file.text)) return true;
  for (let i = 0; i < info.list.length; i++) {
    const fn = info.functions.get(i);
    if (fn) i = fn.end;
    else if (INPUT.test(info.list[i].code) || DOES_SOMETHING.test(info.list[i].bare)) return true;
  }
  return false;
}

// Folders that the web server itself protects with a password, or never shows: [{ path, isClosed }]
function protectedFolders(project) {
  const out = [];
  for (const f of project.files) {
    if (f.name !== '.htaccess') continue;
    const text = f.text.replace(/#.*/g, '').replace(/<(Files(?:Match)?)\b[^<>]{0,300}>[^<]{0,3000}<\/\1>/gi, '');
    const path = f.path.slice(0, -f.name.length);
    if (/^[ \t]*(?:Deny\s+from\s+all|Require\s+all\s+denied)/im.test(text)) out.push({ path, isClosed: true });
    else if (/^[ \t]*AuthType\s+(?:Basic|Digest)/im.test(text) && /^[ \t]*Require\s+(?:valid-user|user|group)/im.test(text)) out.push({ path, isClosed: false });
  }
  return out;
}

function routeOf({ info, path, isSure }, reader, { signUp, hasRoles, folders }) {
  const { file, whole } = info;
  const folder = folders.find((f) => file.path.startsWith(f.path));
  if (folder?.isClosed) return null;
  const page = reader.readPage(info);
  const isEntry = Boolean(page.passwordIn) && page.setsLogin; // The page that logs people in
  const isAdminPage = /admin/i.test(path);

  // A change of the visitor's own records does nothing for somebody without a login.
  const isOpen = (w) => !w.guard && !(w.isOwn && w.kind !== 'insert') && !isForAll(w, isEntry, isAdminPage);
  const open = folder ? [] : page.writes.filter(isOpen);
  const isServing = (w) => (/^(?:insert|replace)$/.test(w.kind) ? BY_STAFF.test(w.table) || ROLE_COLUMN.test(w.code) : Boolean(w.table));
  // What the page does itself comes before what it only includes, but both get a place in the report.
  const worstOf = (list) => list.find((w) => !w.isOwn && isServing(w)) ?? list[0];
  const worst = worstOf(open.filter((w) => w.info === info)) ?? worstOf(open);
  const other = worst && worst.info === info ? worstOf(open.filter((w) => w.info !== info && isServing(w))) : null;
  const isDoubtful = Boolean(worst) && (worst.isOwn || !isServing(worst));

  const guarded = [...page.writes, ...page.reads].filter((x) => x.guard && x.info === info);
  const unguarded = page.reads.filter((r) => !r.guard && !r.isOwn);
  const guard = folder ? { role: true } : page.guard ?? (guarded.length && !unguarded.length && !open.length ? { role: guarded.some((x) => x.guard.role) } : null);
  // When only staff has a login, everybody who is logged in may do this.
  const role = Boolean(guard) && (guard.role || (!signUp && !hasRoles));
  // <a href="orders.php?delete=5">
  const hasCode = /csrf|xsrf|nonce|hash_equals|\$_(?:GET|REQUEST)\s*\[\s*['"]\w*token/i.test(whole); // orders.php?delete=5&token=…
  const linked = !hasCode && (guard || guarded.length) ? page.writes.find((w) => (w.guard || page.guard || folder) && page.input && (w.byLink ?? !page.isPost) && w.table && !/^(?:insert|replace)$/.test(w.kind) && !isForAll(w, isEntry, isAdminPage)) : null;
  const byId = signUp && [...page.writes, ...page.reads].some((x) => /\bwhere\b[^;]{0,200}\b\w*id\b\W{0,3}\s*(?:=|in\b)/i.test(x.code)) && /\$_(?:GET|POST|REQUEST)\s*\[\s*['"]?\w*id\w*['"]?\s*\]/i.test(whole);
  return {
    method: page.isPost ? 'POST' : 'GET', path, file: file.path, line: info.list.find((s) => s.code !== '}')?.line ?? 1, guards: guard && !worst ? ['login check', ...(role ? ['role check'] : [])] : [],
    handler: {
      known: isSure && !page.isUnknown, auth: Boolean(guard) && !worst, role, writes: page.input && (Boolean(worst) || (Boolean(guard) && guarded.some((x) => x.kind))), reads: page.reads.length > 0 && (Boolean(guard) || unguarded.length > 0), byId,
      owner: page.person, self: page.person, signed: /hash_hmac|hash_equals|openssl_verify|signature/i.test(whole),
    },
    reached: true, central: false, isPage: true, isDoubtful, places: [worst, other].filter(Boolean).map((w) => ({ file: w.info.file.path, line: w.line })),
    logsIn: isEntry && page.isPost && page.passwordIn === info, makesAccount: page.writes.some((w) => isSignUp(w.code)), byLink: linked ? { file: linked.info.file.path, line: linked.line } : null, hint: HINT,
  };
}

const isSignUp = (code) => /\binsert\s+(?:ignore\s+)?into\b/i.test(code) && /pass|pwd/i.test(code);

// Changes that a visitor without a login makes on purpose
function isForAll({ kind, table, code }, isEntry, isAdminPage) {
  if (isSignUp(code)) return !isAdminPage && !ROLE_COLUMN.test(code);
  if (/^(?:insert|replace)$/.test(kind)) return FOR_ALL.test(table) || (isEntry && PEOPLE.test(table));
  if (kind === 'update' && isEntry && PEOPLE.test(table)) return true;
  // The link in a mail: WHERE reset_token = ?
  return /\bwhere\b[^;]{0,300}\b\w*(?:token|code|hash|otp|key|selector|secret|session)\w*[`"]?\s*=/i.test(code) || FOR_ALL.test(table) || /\b(?:last_?(?:login|seen|activity)|views?|hits?|attempts?|clicks?)[`"]?\s*=/i.test(code);
}
