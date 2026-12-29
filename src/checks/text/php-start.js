// What a PHP app has to say before a page starts: where to go next, and how well the login cookie is protected.
import { readPhp } from './php-code.js';
import { brief } from './reading.js';

const NEEDS_START = /(?<![\w$>:])(?:header\s*\(\s*["']\s*location\s*:|session_start\s*\(|setcookie\s*\()/i;
const HOLDS_BACK = /(?<![\w$>:])ob_start\s*\(/;
// In .htaccess, .user.ini or php.ini: the server holds the page back until it is complete.
const BUFFER = /\boutput_buffering\s*[= \t]\s*["']?(?:on|[1-9]\d*)/i;
const OPENS = /^\s*(?:if|foreach|for|while|switch)\b[^]*:\s*;?\s*$/;
const TURNS = /^\s*(?:else|elseif\b[^]*|else\s+if\b[^]*)\s*:\s*;?\s*$/;
const ENDS = /^\s*end(?:if|foreach|for|while|switch)\b/;

// The blocks that are open at each statement, as numbers of the statements that opened them.
function blocksOf(list) {
  const out = [];
  let open = [];
  list.forEach((s, i) => {
    if (s.code === '}' || ENDS.test(s.code)) open = open.slice(0, -1);
    else if (TURNS.test(s.code)) open = [...open.slice(0, -1), i];
    out.push(open);
    if (s.end === '{' || (s.end === ';' && OPENS.test(s.code))) open = [...open, i];
  });
  out.push(open);
  return out;
}
const isAround = (outer, inner) => outer.length <= inner.length && outer.every((n, i) => n === inner[i]);

// Text outside of <?php … ?>: where each piece starts
function piecesOf(text) {
  const out = [];
  let at = 0;
  for (const m of [...text.matchAll(/<\?(?:php\b|=)[^]*?(?:\?>|$(?![^]))/gi), { index: text.length, 0: '' }]) {
    const first = /\S/.exec(text.slice(at, m.index))?.index;
    if (first !== undefined) out.push(at + first);
    at = m.index + m[0].length;
  }
  return out;
}

export function createStarts(app, project) {
  const isHeldBack = project.all.some((f) => /^(?:\.htaccess|\.user\.ini|php\.ini|Dockerfile)$/i.test(f.name) && BUFFER.test(f.text ?? ''));
  const known = new Map();

  // Everything that a file sends: [{ i, line, open, from }]. i counts the statements before it.
  function sends(info, depth = 0) {
    if (known.has(info)) return known.get(info);
    known.set(info, []); // Files that load each other
    const { file, list, functions } = info;
    const blocks = blocksOf(list);
    const inside = new Set();
    for (const [start, fn] of functions) for (let i = start; i < fn.end; i++) inside.add(i);
    const out = [];
    for (const at of piecesOf(file.text).slice(0, 40)) {
      const i = at ? readPhp({ ...file, text: file.text.slice(0, at) }).list.length : 0;
      if (!inside.has(i - 1)) out.push({ i, line: file.lineAt(at), open: blocks[i] ?? [] });
    }
    list.forEach((s, i) => {
      if (inside.has(i)) return;
      if (/^\s*(?:echo|print|printf|=)(?![\w])/.test(s.code)) out.push({ i: i + 1, line: s.line, open: blocks[i] });
      const other = depth < 4 && /^\s*@?(?:include|require)(?:_once)?\b/.test(s.code) ? app.included(info, s) : null;
      const first = other && sends(other, depth + 1).find((x) => !x.open.length);
      if (first) out.push({ i: i + 1, line: s.line, open: blocks[i], from: other.file.path });
    });
    known.set(info, out.sort((a, b) => a.i - b.i));
    return known.get(info);
  }

  const loads = (info, seen = new Set()) => {
    if (!seen.has(info)) {
      seen.add(info);
      for (const s of info.list) if (/^\s*@?(?:include|require)(?:_once)?\b/.test(s.code)) {
        const other = app.included(info, s);
        if (other) loads(other, seen);
      }
    }
    return seen;
  };

  // The page has already started, and then the code wants to send people somewhere else.
  return function checkStart(info, hit) {
    if (isHeldBack || !NEEDS_START.test(info.whole) || [...loads(info)].some((x) => HOLDS_BACK.test(x.whole))) return;
    const sent = sends(info);
    if (!sent.length) return;
    const blocks = blocksOf(info.list);
    const inside = [...info.functions];
    let hasSession = false;
    for (const [i, s] of info.list.entries()) {
      const what = NEEDS_START.exec(s.code)?.[0];
      if (!what || inside.some(([start, fn]) => i >= start && i < fn.end)) continue;
      const isSession = /^session/i.test(what);
      const before = sent.find((x) => x.i <= i && isAround(x.open, blocks[i]));
      // A second session_start() is only a note in the log.
      if (before && !(isSession && (hasSession || before.from))) {
        const name = isSession ? 'session_start()' : /^set/i.test(what) ? 'setcookie()' : `header(${brief(/["'][^"']*/.exec(s.code)?.[0].slice(1) ?? '', 40)})`;
        hit('redirect-after-output', s.line, 'likely', `${name} comes too late. ${before.from ? `${before.from.split('/').at(-1)} has already sent a part of the page (line ${before.line})` : `The page has already started in line ${before.line}`}`);
        return;
      }
      hasSession ||= isSession;
    }
  };
}

// The cookie that session_start() makes can be read by every script on the page, unless the app says otherwise.
const LOGIN_KEPT = /\$_SESSION\s*\[\s*["'](?:\w*(?:user|admin|member|customer|student|teacher|login|logged|auth|account)\w*|id|uid|email|role)["']\s*\]\s*=(?!=)/i;
export function checkSessionCookie(infos, project, report) {
  const starts = infos.filter((i) => /(?<![\w$>:])session_start\s*\(/.test(i.whole));
  if (!starts.length || infos.some((i) => /session_set_cookie_params|cookie_httponly/i.test(i.whole)) || project.all.some((f) => /^(?:\.htaccess|\.user\.ini|php\.ini|Dockerfile|.*\.conf)$/i.test(f.name) && /cookie_httponly/i.test(f.text ?? ''))) return;
  const login = infos.find((i) => LOGIN_KEPT.test(i.whole) && /password_verify|passw|pwd|\bmd5\s*\(/i.test(i.whole));
  if (!login) return;
  const file = starts.includes(login) ? login : starts.find((i) => /config|session|auth|init|header|db|conn/i.test(i.file.name)) ?? starts[0];
  const s = file.list.find((x) => /(?<![\w$>:])session_start\s*\(/.test(x.code));
  if (s) report({ rule: 'weak-login-cookie', file: file.file.path, line: s.line, certainty: 'likely', note: 'PHP does not protect this cookie by itself. Call session_set_cookie_params() first' });
}
