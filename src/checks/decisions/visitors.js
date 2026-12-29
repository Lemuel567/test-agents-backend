// Who a visitor is: an address from a header that everybody can fill in, sockets that other websites can open, and names from the address bar.
import { brief, withoutComments } from '../text/reading.js';
import { functionsIn } from './functions.js';
import { sentIn } from './sent.js';
import { asksAdmin, isLoggedIn } from './words.js';

const SERVER = /^(?:javascript|typescript|python|php|java|kotlin|csharp|go|ruby)$/;
const MOST = 3; // places in one file

// --- The address of a visitor, taken from a header ---
const HEADER = /["'`](x-forwarded-for|x-client-ip|client-ip|x-real-ip|true-client-ip|x-originating-ip|x-remote-(?:ip|addr))["'`]|\bHTTP_(X_FORWARDED_FOR|CLIENT_IP|X_REAL_IP|X_CLIENT_IP|X_FORWARDED|FORWARDED_FOR)\b/gi;
// The server in front adds the address at the end, so the last one is right.
const LAST = /\.at\(\s*-\d|\.pop\(\)|length\s*-\s*\d|\[\s*-\d\s*\]|array_pop|\bend\(|\.Last\(|\.last\b|rsplit|lastIndexOf|LastIndex|rpartition/;
const IN_LIMIT = /\b(?:key_?Generator|key_?func|key_?builder)\b\s*[:=(]?[^;]{0,240}$/i;
// nginx writes the header itself, so that nothing from the visitor is left in it.
const OVERWRITTEN = /proxy_set_header\s+X-(?:Forwarded-For|Real-IP)\s+\$remote_addr|RemoteIPHeader|set_real_ip_from/i;
const COUNTS = 'limit|attempt|tries|throttl|bucket|hits|visitors|block|bann?ed|ban_?list|fail|strike';
const LISTS = 'allow|white|trust|permit|internal|local|office|black|block|ban|den(?:y|ied)|intranet';

// How the value with this name is used: 'limit' for counting visitors, 'list' for deciding who may come in.
function useOf(code, name) {
  const n = name.replace(/\$/g, '\\$');
  const end = '(?![\\w$])';
  const isSame = new RegExp([
    `(?<![\\w$.])${n}\\s*(?:===?|!==?)\\s*["'\`][\\d:]`, `["'\`][\\d:][\\d.:]*["'\`]\\s*(?:===?|!==?)\\s*${n}${end}`,
    `["'\`][\\d:][\\d.:]*["'\`]\\.(?:equals|Equals)\\(\\s*${n}${end}`, `(?<![\\w$.])${n}\\.(?:equals|Equals|startsWith|StartsWith|startswith|start_with\\?)\\(\\s*["'\`][\\d:]`,
    `\\bin_array\\(\\s*${n}\\s*,`, `(?<!\\b(?:const|let|var|for|foreach)\\s+)(?<![\\w$.])${n}\\s+(?:not\\s+)?in\\s+[\\w[({"']`,
    `\\b\\w*(?:${LISTS}|ips?)\\w*(?:\\(\\))?\\s*\\.\\s*(?:includes|contains|Contains|has|include\\?|indexOf|containsKey|ContainsKey)\\(\\s*${n}${end}`,
    `(?<!["'])\\b(?:is_?)?\\w*(?:${LISTS})\\w*\\(\\s*${n}${end}`, `HasPrefix\\(\\s*${n}\\s*,`, `(?:str_starts_with|strpos)\\(\\s*${n}\\s*,`,
  ].join('|'), 'i').exec(code);
  // if (ip.equals("127.0.0.1")) ip = InetAddress.getLocalHost()…: only another way to find the address
  const isTidied = isSame && new RegExp(`(?<![\\w$.])${n}\\s*=(?!=)`).test(code.slice(isSame.index + isSame[0].length, isSame.index + isSame[0].length + 400));
  if (isSame && !isTidied && !/^\W*\w*(?:log|print|write|track|report|notify|mail)/i.test(isSame[0])) return { how: 'list', index: isSame.index };
  const counted = new RegExp(`\\b(?!(?:log|print|write|track|report|notify|mail|record)\\w*\\()[\\w$]*(?:${COUNTS})[\\w$]*(?:(?:\\.|->|::)\\w+)?\\s*[([][^;\\n]{0,80}?(?<![\\w$])${n}${end}|\\bincr\\w*\\([^;\\n]{0,60}?(?<![\\w$])${n}${end}`, 'i').exec(code);
  return counted ? { how: 'limit', index: counted.index } : null;
}

// "const ip = " in front of a value: the name it is given.
const nameBefore = (code, at) => /(?:^|[\s;{(,])((?:\$|@)?[A-Za-z_]\w*)\s*(?::\s*[\w.| ]{1,40})?\s*(?::=|=(?![=>]))\s*[^;{}=]{0,200}$/.exec(code.slice(Math.max(0, at - 260), at))?.[1] ?? null;

function partOf(code, at) {
  const next = /\n(?:\}|end\b|def |func |function |class )/.exec(code.slice(at));
  return code.slice(at, at + Math.min(next?.index ?? 3000, 3000));
}

const WHY = { limit: 'Visitors are counted by it', list: 'It decides who may come in' };

export function checkVisitorAddress({ project, report }) {
  const files = project.files.filter((f) => SERVER.test(f.lang) && !f.isTest && !f.isExample && project.facts?.get(f.path)?.side !== 'browser');
  const readers = files.filter((f) => f.text.search(HEADER) >= 0);
  if (!readers.length || project.files.some((f) => f.lang === 'config' && OVERWRITTEN.test(f.text))) return;
  const own = new Set(); // Functions of the app that give the address back: getIp(req)
  for (const fn of functionsIn(project)) {
    if (!fn.name || fn.text.length > 4000 || fn.text.search(HEADER) < 0 || !/ip|addr|client|remote|host/i.test(fn.name) || !/^\w+$/.test(fn.name) || LAST.test(fn.text)) continue;
    own.add(fn.name);
  }
  const call = own.size ? new RegExp(`(?<![\\w$])(?:${[...own].slice(0, 20).join('|')})(?![\\w$])`, 'g') : null;
  for (const file of files) {
    if (!readers.includes(file) && !(call && file.text.search(call) >= 0)) continue;
    const code = withoutComments(file.text, file.lang);
    const lines = new Set();
    for (const m of [...code.matchAll(HEADER), ...(call ? code.matchAll(call) : [])].sort((a, b) => a.index - b.index)) {
      const statement = code.slice(m.index, m.index + 260).split(/;|\n[ \t]*\n/)[0];
      const isCall = !m[1] && !m[2];
      if (lines.size >= MOST || LAST.test(statement.slice(0, 200))) continue;
      if (isCall && /\b(?:function|func|def|String|string|private|public|static|fun)\s+(?:[\w.]+\s+)?$/.test(code.slice(Math.max(0, m.index - 40), m.index))) continue; // where it is written
      let use = IN_LIMIT.test(code.slice(Math.max(0, m.index - 300), m.index)) ? { how: 'limit', index: 0 } : null;
      const name = nameBefore(code, m.index);
      if (!use && name) use = useOf(partOf(code, m.index + m[0].length), name);
      // tries[req.headers['x-forwarded-for']], if (getIp(req) === '127.0.0.1')
      if (!use) {
        const before = code.slice(Math.max(0, m.index - 100), m.index);
        const after = statement.slice(m[0].length);
        if (new RegExp(`\\b(?!(?:log|print|write|track|report|notify|mail)\\w*\\()\\w*(?:${COUNTS})\\w*(?:(?:\\.|->|::)\\w+)?\\s*[([]\\s*[\\w.$>()-]{0,40}\\[?\\(?$`, 'i').test(before)) use = { how: 'limit' };
        else if (/^["'`\])\s\w.$-]{0,30}[\])]\s*(?:===?|!==?)\s*["'`][\d:]/.test(after) || new RegExp(`\\w*(?:${LISTS}|ips?)\\w*\\.(?:includes|contains|Contains|has)\\(\\s*[\\w.$()]{0,40}\\[?\\(?$`, 'i').test(before)) use = { how: 'list' };
      }
      if (!use) continue;
      const line = file.lineAt(m.index);
      if (lines.has(line)) continue;
      lines.add(line);
      const header = (m[1] ?? m[2])?.replace(/_/g, '-');
      const isOwn = /real-ip/i.test(header ?? ''); // Often written by the server in front.
      report({ rule: 'visitor-address-from-header', file: file.path, line, certainty: isOwn ? 'potential' : 'likely', note: `${isCall ? `${m[0]}() reads a header` : `The address comes from the header "${header}"`}. ${WHY[use.how]}` });
    }
  }
}

// --- Sockets that trust a cookie ---
// Browsers send the cookies along when any website opens a socket, unless the cookie is limited to its own site.
const SOCKET_SERVER = /\bnew\s+(?:WebSocketServer|WebSocket\.Server|ws\.Server|WebSocket\.WebSocketServer)\s*\(/;
const COOKIE_READ = /headers\??\.cookie\b|headers\[\s*['"]cookie['"]\s*\]|\bcookie\.parse\(|\bparseCookies?\(|\bsession\w*\(\s*(?:req|request)\b/i;
const LIMITED = /same_?-?site['"]?\s*[:=]\s*['"]?(?:lax|strict)|SameSite=(?:Lax|Strict)|SameSite(?:Lax|Strict)Mode|SameSiteMode\.(?:Lax|Strict)|SAMESITE['"]?\]?\s*=\s*['"](?:Lax|Strict)/i;

const ANY_ORIGIN = {
  go: /CheckOrigin\s*[:=]\s*func\s*\([^)]*\)\s*bool\s*\{\s*return\s+true\s*;?\s*\}/,
  python: /cors_allowed_origins\s*=\s*\[?\s*["']\*["']/,
};
const readsCookie = (code) => COOKIE_READ.test(code.replace(/\b(?:res|response|reply)\.(?:cookie|setHeader|header)\([^\n]*/g, ' ')) && !/\borigin\b|verifyClient|allowRequest/i.test(code);
const knowsVisitor = (file, project) => (file.lang === 'go' ? /\.Cookie\(\s*"|gorilla\/sessions|gin-contrib\/sessions|alexedwards\/scs/.test(project.codeText) : /\bsession\[|current_user|login_required/.test(project.codeText));

export function checkSockets({ project, report }) {
  for (const file of project.files) {
    if (file.isTest || file.isExample || !/^(?:javascript|typescript|go|python)$/.test(file.lang)) continue;
    const isScript = file.lang === 'javascript' || file.lang === 'typescript';
    if (!(isScript ? SOCKET_SERVER : file.lang === 'go' ? /CheckOrigin/ : /cors_allowed_origins/).test(file.text)) continue;
    const code = withoutComments(file.text, file.lang);
    const at = code.search(isScript ? SOCKET_SERVER : ANY_ORIGIN[file.lang]);
    if (at < 0 || !(isScript ? readsCookie(code) : knowsVisitor(file, project))) continue;
    if (project.ask('cookies limited to their own site', (text) => LIMITED.test(text))) continue;
    const isWide = project.ask('cookies for every site', (text) => /same_?-?site['"]?\s*[:=]\s*['"]?none|SameSite=None|SameSiteNoneMode/i.test(text));
    report({ rule: 'socket-any-site', file: file.path, line: file.lineAt(at), certainty: isWide ? 'likely' : 'potential', note: 'Nothing looks at the website that opens the connection ("Origin")' });
  }
}

// --- Whose data someone gets, by a name in the address bar ---
const WHOSE = 'user|user_?name|user_?id|uid|email|e_?mail|account|account_?id|customer|customer_?id|owner|owner_?id|student_?id|patient_?id|employee_?id';
const reading = (names) => {
  const by = {
    script: `\\b(?:req|request|ctx\\.request|c\\.req|ctx)\\.(?:query|body)(?:\\.|\\[\\s*["'\`])(${names})\\b`,
    python: `\\brequest\\.(?:args|form|json|values|GET|POST|data|query_params)(?:\\.get\\(\\s*|\\[\\s*)["'](${names})["']`,
    php: `\\$_(?:GET|POST|REQUEST)\\[\\s*["'](${names})["']|\\$request->(?:input|get|query|post)\\(\\s*["'](${names})["']`,
    go: `\\.(?:FormValue|PostFormValue|Query|QueryParam|PostForm|DefaultQuery|Get)\\(\\s*"(${names})"`,
    ruby: `\\bparams\\[\\s*[:"'](${names})\\b`,
  };
  return { ...by, javascript: by.script, typescript: by.script };
};
const READS_WHOSE = reading(WHOSE);
// A form about a person asks for more than the address: then the address is a field like the others.
const OF_THE_PERSON = /^(?:e_?mail|user_?name)$/i;
const READS_PERSON = reading('(?:first|last|full|sur|middle)?_?name|phone\\w*|mobile\\w*|tel\\w*|address|street|city|age|gender|birth\\w*|dob|course|department|class|semester|roll_?\\w*|position|salary');
const isAboutPerson = (fn) => new Set([...fn.text.matchAll(new RegExp(READS_PERSON[fn.lang], 'gi'))].map((m) => (m[1] ?? m[2]).toLowerCase())).size > 1;
// Pages about other people are meant to be asked for by name.
const ABOUT_OTHERS = /search|find|look_?up|check|exist|availab|suggest|complete|profile|public|people|person|contact|mail|messag|chat|news|subscri|report|users?\b|member|invit|assign|share|team|group|follow|friend|transfer|recipient|block|mention|participant|grant|permission|role|admin|manage|hook|import|sync|seed|internal|cron|register|sign_?up|log_?in|log_?out|auth|token|device|password|verif|otp|post|comment|author|review|seller|shop|store|feed|notif/i;
const TOUCHES = /\b(?:find|get|select|query|load|update|save|insert|delete|remove|fetch|add|set|store|write|read|where|execute|filter|create)\w*\s*\(|\bSELECT\b|\bUPDATE\b|\bDELETE\b|\bINSERT\b/i;

export function checkWhose(fn, { report }) {
  const pattern = READS_WHOSE[fn.lang];
  if (!pattern || !fn.routes.length || !fn.isGuarded || fn.isPage || fn.forAdmins || ABOUT_OTHERS.test(fn.says)) return;
  if (/\bpass(?:word|wd|phrase)?\b|\bpwd\b/i.test(fn.text)) return; // A login, a sign-up or the first start: whoever fills it in says who they are.
  if (isLoggedIn(fn.text) || asksAdmin(fn.text) || /[pP]ermission|[aA]uthori[sz]e|[pP]olic(?:y|ies)|\bcan[A-Z(]/.test(fn.text) || !TOUCHES.test(fn.text)) return;
  for (const m of fn.text.matchAll(new RegExp(pattern, 'gi'))) {
    const rest = fn.text.slice(m.index + m[0].length);
    if (/^["'`\])\s]*(?:===?|!==?)/.test(rest) || !sentIn(fn).isSent(m[0])) continue;
    if (OF_THE_PERSON.test(m[1] ?? m[2]) && isAboutPerson(fn)) continue;
    const isChange = fn.routes.some((r) => /^(?:POST|PUT|PATCH|DELETE)$/.test(r.method));
    return void report({ rule: 'identity-from-browser', file: fn.file.path, line: fn.lineAt(m.index), certainty: isChange ? 'likely' : 'potential', note: `${brief(m[0].replace(/^\./, ''), 60)} says whose data it is, and nothing compares it with who is logged in` });
  }
}
