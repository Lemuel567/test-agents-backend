// What a server sends out: how long others may keep it, how much of it, and what visitors typed into it.
import { splitArguments, brief, closing } from '../text/reading.js';
import { sentIn, settingsIn } from './sent.js';
import { isLoggedIn } from './words.js';

export function checkAnswers(fn, { project, report }) {
  if (fn.routes.length) {
    checkCache(fn, report);
    checkPageSize(fn, project, report);
    checkRedirect(fn, report);
  }
  checkMail(fn, project, report);
  checkCsv(fn, report);
}

// --- All fields of people, read by a function further on ---
// export const all = () => User.find();  …  res.json(await all())
const PEOPLE = /^(?:users?|accounts?|members?|customers?|admins?|students?|employees?|patients?|clients?|staff)(?:_?(?:model|repository|repo))?$/i;
const READS_PEOPLE = /(?<![\w$])(?:this\.)?(?:(?:prisma|db|models?)\.)?(\w+)\.(?:find|findAll|findMany)\s*\(/g;
const PICKS_FIELDS = /\.select\(|select\s*:|attributes\s*:|projection|exclude|omit|\.map\(|toObject|toPublic|\bdto\b/i;

// The name of the table when a function gives back everything that it holds about people.
function givesPeople(fn) {
  for (const m of fn.text.matchAll(READS_PEOPLE)) {
    if (!PEOPLE.test(m[1])) continue;
    const open = m.index + m[0].length - 1;
    const end = closing(fn.text, open);
    if (end < 0 || PICKS_FIELDS.test(fn.text) || splitArguments(fn.text.slice(open + 1, end)).length > 1) return null;
    const before = fn.text.slice(Math.max(0, m.index - 60), m.index);
    const name = /\b(?:const|let|var)\s+(\w+)\s*=\s*(?:await\s+)?$/.exec(before)?.[1];
    if (/(?:\breturn|=>)\s*(?:await\s+)?\(?$/.test(before) || (name && new RegExp(`\\breturn\\s+${name}\\s*(?:;|\\n|\\})`).test(fn.text))) return m[1];
  }
  return null;
}

export function checkPeople(fns, { project, report }) {
  const isScript = (fn) => /^(?:javascript|typescript)$/.test(fn.lang);
  if (project.hidesPasswords || !project.ask('people have passwords', (text) => /passw/i.test(text)) || project.ask('fields left out', (text) => /@Exclude\(/.test(text))) return;
  const givers = new Map();
  for (const fn of fns) if (isScript(fn) && !fn.routes.length && fn.name && /^\w{2,60}$/.test(fn.name)) givers.set(fn.name, givers.has(fn.name) ? null : givesPeople(fn)); // Two functions with one name: nobody knows which one is meant.
  const names = [...givers].filter(([, table]) => table).map(([name]) => name);
  if (!names.length) return;
  const call = `(?:await\\s+)?(?:this\\.)?(?:\\w+\\.)?(${names.slice(0, 50).join('|')})\\(`;
  for (const fn of fns) {
    if (!isScript(fn) || !fn.routes.length || fn.isPage) continue;
    const held = new RegExp(`\\b(?:const|let|var)\\s+(\\w+)\\s*=\\s*${call}`).exec(fn.text);
    const direct = new RegExp(`\\.(?:json|send)\\(\\s*(?:\\{\\s*\\w+\\s*:\\s*)?${call}|\\breturn\\s+${call}`).exec(fn.text);
    const later = held && !PICKS_FIELDS.test(fn.text) ? new RegExp(`\\.(?:json|send)\\(\\s*(?:\\{\\s*(?:\\w+\\s*:\\s*)?)?${held[1]}\\s*[,})]`).exec(fn.text) : null;
    const m = direct ?? later;
    if (!m) continue;
    const name = direct ? direct[1] ?? direct[2] : held[2];
    report({ rule: 'whole-user-sent', file: fn.file.path, line: fn.lineAt(m.index), certainty: 'likely', note: `${name}() gives back everything from ${givers.get(name)}, with every field` });
  }
}

// res.set('Cache-Control', 'public, max-age=3600') on something that belongs to one person
function checkCache(fn, report) {
  const m = /["'`](?:Cache-Control["'`]\s*\]?\s*[,:=]\s*(?:=\s*)?["'`])?[^"'`\n]*\bpublic\b[^"'`\n]*\b(?:s-)?max-?age\s*=\s*[1-9][^"'`\n]*["'`]|CacheControl\.maxAge\([^;]*?\.cachePublic\(\)|@cache_control\(\s*public\s*=\s*True/i.exec(fn.text);
  if (!m || !/cache/i.test(fn.text.slice(Math.max(0, m.index - 120), m.index + m[0].length))) return;
  const rest = fn.text.slice(0, m.index) + fn.text.slice(m.index + m[0].length);
  if (!isLoggedIn(rest) || !/\.(?:id|_id|sub|email|userId|user_id)\b|\bid\b|identity/i.test(rest)) return;
  report({ rule: 'personal-answer-cached', file: fn.file.path, line: fn.lineAt(m.index), certainty: 'likely', note: fn.routes[0].isPage ? null : `${fn.routes[0].method} ${fn.routes[0].path}` });
}

// .limit(Number(req.query.limit)) without an upper limit
const SIZE = '(?:page_?size|per_?page|limit|size|count|take|page_?limit|max_?results|results_?per_?page)';
const BOUNDED = /Math\.min|\bmin\s*\(|\bclamp|\bmax_?(?:limit|page|size|per)|MAX_|coerce\.|\.max\(|\bmax\s*[:=]|\ble\s*=|lte\s*=|maximum|@Max\b|Range\(|between:|max:|paginat|limit\w*\s*>\s*\d|size\s*>\s*\d|per_?page\s*>\s*\d|>\s*(?:100|50|200|500|1000)\b|allowed|\bincludes\s*\(/i;

function checkPageSize(fn, project, report) {
  if (!new RegExp(SIZE, 'i').test(fn.text) || BOUNDED.test(fn.text) || fn.routes.some((r) => r.validated)) return;
  const sent = sentIn(fn);
  const hit = (index, value) => report({ rule: 'page-size-open', file: fn.file.path, line: fn.lineAt(index), certainty: 'likely', note: brief(value) });
  for (const m of fn.bare.matchAll(/\.\s*(?:limit|take|Take|Limit|paginate|setMaxResults)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = closing(fn.text, open);
    if (end < 0) continue;
    const value = splitArguments(fn.text.slice(open + 1, end)).find((x) => sent.look(x) && !sent.look(x).bySchema && !sent.look(x).inAddress);
    if (value) return void hit(m.index, value);
  }
  for (const s of settingsIn(fn, 'limit|take|pageSize|page_size|per_page|perPage')) {
    const from = s.kind === 'key' && sent.look(s.value);
    if (from && !from.bySchema && !from.inAddress && /findMany|findAll|findAndCount|paginate|\bfind\b|query/i.test(fn.bare)) return void hit(s.index, s.value);
  }
}

// res.redirect(`/welcome?token=${token}`)
function checkRedirect(fn, report) {
  if (!/redirect|Location/i.test(fn.text)) return;
  for (const m of fn.text.matchAll(/(?:\bredirect\w*\s*\(|\bRedirect\w*\s*\(|\bredirect_to\b|["'`]Location["'`]?\s*[,:]|Location:|["'`]redirect:)/g)) {
    const end = endOfLine(fn.text, m.index);
    const code = fn.text.slice(m.index, end);
    const link = /[?&#](?:access_?token|id_?token|auth_?token|token|jwt|refresh_?token|session(?:_?id)?)=/i.exec(code);
    if (!link || /csrf|reset|verif|invite|confirm|activation/i.test(code)) continue;
    const from = code.slice(link.index + link[0].length, link.index + link[0].length + 60);
    if (!/^\s*(?:\$\{|["'`]\s*[+.,)]|\{|#\{|\$|%s|%v|\{\d)/.test(from)) continue;
    const name = /(?:\$\{|\+|\.|\{|#\{|\$|,)\s*\$?(?:encodeURIComponent\(|urlencode\(|quote\()?\s*([\w.]+)/.exec(from)?.[1] ?? '';
    if (sentIn(fn).isSent(name) || /error|message|state/i.test(name)) continue;
    return void report({ rule: 'token-in-redirect', file: fn.file.path, line: fn.lineAt(m.index), certainty: 'likely', note: brief(link[0].slice(1) + (name || '…')) });
  }
}

const endOfLine = (text, from) => {
  const end = text.slice(from, from + 500).search(/;|\n(?!\s*[.+?:&|)])/);
  return end < 0 ? Math.min(text.length, from + 500) : from + end;
};

// sendMail({ html: `<p>${req.body.message}</p>` })
const SENDS_MAIL = /sendMail|send_?mail|sendEmail|send_?email|emails?\.send|sgMail|mailgun|resend\b|transporter|nodemailer|EmailMultiAlternatives|EmailMessage|MIMEText|\bmail\s*\(|PHPMailer|isHTML|MimeMessage|setText\([^)]{0,300},\s*true|IsBodyHtml|smtp|postmark|ses\.send/i;
const CLEANS = /escape|sanitiz|encode|htmlspecialchars|htmlentities|strip_tags|DOMPurify|striptags|HtmlUtils|WebUtility|html\.escape|bleach|markupsafe|xss\(|replace\(\s*\/[<&]/i;

function checkMail(fn, project, report) {
  if (!SENDS_MAIL.test(fn.text) || CLEANS.test(fn.text)) return;
  const sent = sentIn(fn);
  const values = [];
  for (const s of settingsIn(fn, 'html|html_?body|html_?content|html_?message|body_?html', { everywhere: true })) values.push(s);
  if (fn.lang === 'python') for (const m of fn.text.matchAll(/MIMEText\(\s*|attach_alternative\(\s*/g)) if (/["']html["']|text\/html/.test(fn.text.slice(m.index, m.index + 1200))) values.push({ index: m.index, value: argument(fn.text, m.index + m[0].length) });
  if (fn.lang === 'php' && /text\/html|isHTML\(\s*(?:true)?\s*\)/i.test(fn.text)) for (const m of fn.text.matchAll(/->Body\s*\.?=\s*|\bmail\(\s*/g)) values.push({ index: m.index, value: /mail/.test(m[0]) ? splitArguments(fn.text.slice(m.index + m[0].length, Math.max(m.index + m[0].length, closing(fn.text, m.index + m[0].indexOf('(')))))[2] ?? '' : fn.text.slice(m.index + m[0].length, endOfLine(fn.text, m.index)) });
  for (const { index, value } of values) {
    const parts = [value, ...(/^[$@]?\w+$/.test(value) ? sent.valuesOf(value.replace(/^[$@]/, '')) : [])];
    for (const p of parts) {
      if (!/<\s*\/?[a-z][^>]*>?/i.test(p)) continue;
      const name = placed(p).find((x) => sent.isSent(x));
      if (name) return void report({ rule: 'mail-html-from-input', file: fn.file.path, line: fn.lineAt(index), certainty: 'likely', note: `${brief(name)} is put into the HTML of an email` });
    }
  }
}

const argument = (text, at) => splitArguments(text.slice(at, at + 1500))[0] ?? '';

// The values inside a text: `… ${name} …`, '…' + name + '…', "… $name …", f"… {name} …"
function placed(code) {
  const out = [];
  for (const m of code.matchAll(/\$\{([^{}]{1,200})\}|\{\s*(\$?[A-Za-z_][\w.$>[\]'"()-]{0,120})\s*\}|(\$\w+(?:->\w+|\[[^\]]{1,40}\])*)/g)) out.push(m[1] ?? m[2] ?? m[3]);
  for (const part of code.split(/["'`]\s*(?:\+|\.(?!\w))|(?:\+|\.(?=\s))\s*["'`]/)) if (/^\s*[$\w][\w$.>[\]'"()-]*\s*$/.test(part)) out.push(part.trim());
  return out.map((x) => x.trim());
}

// users.map((u) => u.name + ',' + u.email) as text/csv
function checkCsv(fn, report) {
  const m = /text\/csv|\.csv\b|to_csv|csv\.writer|DictWriter|json2csv|fputcsv|csv\.NewWriter|CSV\.generate|CsvWriter|csv-stringify|unparse\(/i.exec(fn.text);
  if (!m || !/attachment|Content-Disposition|text\/csv|download|send_data|StreamedResponse|export/i.test(`${fn.text} ${fn.says}`)) return;
  if (/read_csv|createReadStream|parse\(|import/i.test(fn.says) || /\^\[?=|\[=\+|=\+\\?-@|escapeFormul|formula|startswith\(\s*[("']=|sanitiz/i.test(fn.text)) return;
  if (!/name|comment|message|title|address|description|note|bio|feedback|subject|company|\busers?\b|customers?\b|\brow\b/i.test(fn.text)) return;
  report({ rule: 'csv-formula', file: fn.file.path, line: fn.lineAt(m.index), certainty: 'potential', note: null });
}
