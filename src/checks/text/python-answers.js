// Python addresses that do not answer: a way through the function ends without "return", or the function stops at input that it does not expect.
import { inside, isTried, statements } from './python-tree.js';
import { ASKED, NOT_TEXT } from './python-about.js';
import { brief, callsIn } from './reading.js';

// ---- Every way through a function has to end with an answer.
const KEEPS_ANSWER = /^@(?:[\w.]+\.)?(?:route|get|post|put|patch|delete|before_request|\w*login_required|\w+_required|roles?_accepted|permission\w*|limit|exempt|shared_limit|cross_origin|cached?|memoize|csrf_exempt|csrf_protect|require_(?:http_methods|GET|POST|safe)|never_cache|cache_page|cache_control|vary_on_\w+|xframe_options_\w+|ensure_csrf_cookie|(?:non_)?atomic\w*|sensitive_\w+|user_passes_test|staff_member_required|swag_from)\b/;
const STOPS = /^(?:await\s+)?(?:[\w.]+\.)?(?:abort|exit|_exit|fail|raise_\w+|assert_never)\(|^assert\s+False\b/;
const ANSWERS = /^(?:render_template|render_template_string|render|redirect|jsonify|make_response|send_file|send_from_directory|HttpResponse\w*|JsonResponse)\(/;

export function checkAnswer({ fn, info, body, hit, app, isFlask, isDjango }) {
  const needsAnswer = isFlask ? fn.route : isDjango && fn.answers && /^_?request\b/.test(fn.params[0] ?? '');
  if (!needsAnswer || fn.owner || /^[ \t]*yield\b|=[ \t]*yield\b/m.test(fn.code)) return;
  if (!fn.decorators.every((d) => KEEPS_ANSWER.test(d) || handsBack(d, info, app))) return;
  const methods = methodsOf(fn, isFlask);
  if (!methods.size) return;
  if (ends(body, { left: methods, stops: (text) => STOPS.test(text) || alwaysStops(text, info, fn, app) })) return;
  const all = [...inside(body)];
  const lost = all.find((s) => ANSWERS.test(s.text));
  const gives = all.some((s) => /^return\s+(?!None\s*$)\S/.test(s.text));
  const note = lost ? `"${brief(lost.code, 40)}" stands alone in line ${lost.line}. "return" is missing in front of it` : gives ? `${fn.name}() can end without "return"${whenSo(body)}` : `${fn.name}() has no "return" with an answer`;
  hit('no-answer', lost?.line ?? fn.line, 'confirmed', note);
}

// An own decorator that calls the function and hands its answer on
function handsBack(decorator, info, app) {
  const name = /^@([\w.]+)/.exec(decorator)?.[1];
  const target = name && app.resolve(info, null, name);
  return Boolean(target && /\breturn\s+(?:await\s+)?\w+\(\s*(?:\w+\s*,\s*)?\*/.test(target.fn.code));
}

/** Whether a decorator hands the function exactly what it gets itself: @login_required, or an own one that ends in f(*args, **kwargs). */
export function addsNothing(decorator, info, app) {
  if (KEEPS_ANSWER.test(decorator)) return true;
  const name = /^@([\w.]+)/.exec(decorator)?.[1];
  const target = name && app.resolve(info, null, name);
  if (!target || /\bkwargs\s*(?:\[|\.)/.test(target.fn.code)) return false;
  const calls = [...target.fn.code.matchAll(/(?<![\w.])\w+\(\s*(?:request\s*,\s*)?\*(\w+)\s*,\s*\*\*\w+\s*\)/g)];
  return calls.length > 0 && !/\*args\s*,(?!\s*\*\*)|\w+\((?!\s*(?:request\s*,\s*)?\*)[^()]*,\s*\*args/.test(target.fn.code.replace(/^[ \t]*(?:async[ \t]+)?def\b[^\n]*/gm, ''));
}

function methodsOf(fn, isFlask) {
  const decorators = fn.decorators.join('\n');
  const named = /\bmethods\s*=\s*([^)]*)|require_http_methods\(\s*([^)]*)/.exec(decorators);
  if (named) return new Set([...(named[1] ?? named[2]).matchAll(/["'](\w+)["']/g)].map((m) => m[1].toUpperCase())); // None at all when a name stands there: methods=BOTH
  const only = [...decorators.matchAll(/@(?:[\w.]+\.)?(get|post|put|patch|delete)\(|@(?:[\w.]+\.)?require_(GET|POST|safe)\b/gi)].map((m) => (m[1] ?? m[2]).toUpperCase());
  if (only.length) return new Set(only.map((m) => (m === 'SAFE' ? 'GET' : m)));
  return new Set(isFlask ? ['GET'] : ['GET', 'POST']);
}

// A function of their own that always ends with an error or with abort()
function alwaysStops(text, info, fn, app) {
  const name = /^(?:await\s+)?([\w.]+)\(/.exec(text)?.[1];
  const target = name && app.resolve(info, fn, name);
  return Boolean(target && !target.isGuess && target.fn !== fn && ends(statements(target.fn.own), { left: new Set(), stops: (t) => STOPS.test(t), onlyErrors: true }));
}

// For the note: which way has no answer?
function whenSo(body) {
  const last = body.at(-1);
  if (!last) return '';
  if (last.word === 'except') return `, for example after an error in line ${last.line}`;
  if (!/^(?:if|elif|else)$/.test(last.word ?? '')) return `. Its last line is ${last.line}`;
  const chain = body.slice(body.findLastIndex((s) => s.word === 'if'));
  const open = chain.find((s) => !ends(s.body, { left: new Set(), stops: (t) => STOPS.test(t) }));
  if (chain.some((s) => s.word === 'else') && open) return `, for example after "${brief(open.asks, 50)}" in line ${open.line}`;
  return `, for example when "${brief(chain[0].asks.replace(/^if\s*/, ''), 50)}" is not true`;
}

/**
 * Whether every way through these statements ends with an answer or an error.
 * left: the methods that no "if" has dealt with yet. onlyErrors: a "return" does not count.
 */
function ends(list, { left, stops, onlyErrors = false }) {
  const rest = new Set(left);
  const over = (body, own = rest) => ends(body, { left: own, stops, onlyErrors });
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (/^return\b/.test(s.text)) return !onlyErrors && !/^return\s*(?:None\s*)?$/.test(s.text);
    if (/^raise\b/.test(s.text) || stops(s.text)) return true;
    if (s.word === 'if') {
      const chain = [s];
      while (/^(?:elif|else)$/.test(list[i + 1]?.word ?? '')) chain.push(list[++i]);
      let current = new Set(rest); // The methods that can still come here
      let isAll = true;
      for (const c of chain) {
        const asked = c.word === 'else' ? null : methodIn(c.asks, current);
        const isOver = asked && !asked.yes.size ? true : over(c.body, asked?.yes ?? current);
        isAll &&= isOver;
        if (asked && isOver) for (const m of asked.yes) rest.delete(m);
        if (c.word === 'else' || (asked && !asked.no.size)) {
          if (isAll) return true;
          break;
        }
        if (asked) current = asked.no;
      }
      if (left.size && !rest.size) return true;
    } else if (s.word === 'try') {
      const parts = [];
      while (/^(?:except|else|finally)$/.test(list[i + 1]?.word ?? '')) parts.push(list[++i]);
      if (parts.some((p) => p.word === 'finally' && over(p.body))) return true;
      if ((over(s.body) || parts.some((p) => p.word === 'else' && over(p.body))) && parts.every((p) => p.word !== 'except' || over(p.body))) return true;
    } else if (s.word === 'with') {
      if (!/\bsuppress\(/.test(s.head) && over(s.body)) return true;
    } else if (s.word === 'while') {
      if (/^while\s*\(?\s*(?:True|1)\s*\)?\s*$/.test(s.head) && ![...inside(s.body)].some((x) => /^break\b/.test(x.text))) return true;
    } else if (s.word === 'match') {
      const cases = s.body.filter((c) => c.word === 'case');
      if (cases.length && /^case\s+\w+\s*$/.test(cases.at(-1).head) && cases.every((c) => over(c.body))) return true;
    }
  }
  return false;
}

// if request.method == "POST" → { yes: the methods for which it holds, no: the others }
function methodIn(head, left) {
  if (!left.size) return null;
  const m = /^(?:if|elif)\s*\(?\s*(?:[\w.]+\.)?request\.method\s*(==|!=|in|not\s+in)\s*[([{]?\s*((?:["']\w+["'][\s,]*)+)[)\]}]?\s*\)?\s*$/.exec(head);
  if (!m) return null;
  const words = [...m[2].matchAll(/\w+/g)].map((x) => x[0].toUpperCase());
  const fits = (x) => words.includes(x) === /^(?:==|in)$/.test(m[1]);
  return { yes: new Set([...left].filter(fits)), no: new Set([...left].filter((x) => !fits(x))) };
}

// ---- What a visitor sends can be missing or wrong.
const LOOKS_AT_NUMBER = /isdigit|isnumeric|isdecimal|\bre\.(?:full)?match\(|validat/;
const LOOKS_AT_BODY = /KeyError|\bvalidat|\bschema|\brequired|\ball\(|\bmissing\b|\bpydantic\b/i;

export function checkInput({ fn, hit, isFlask, isDjango }) {
  const { own, code } = fn;
  const typed = new Map(); // page = request.args.get("page")
  const told = new Set();
  const tell = (kind, line, certainty, note) => {
    if (told.has(kind)) return;
    told.add(kind);
    hit('crash-on-input', line, certainty, note);
  };
  let body = null; // data = request.get_json()
  for (const [i, l] of own.entries()) {
    const isSafe = isTried(own, i);
    for (const c of isSafe || LOOKS_AT_NUMBER.test(code) ? [] : callsIn(l.code, /^(?:int|float|Decimal|decimal\.Decimal)$/)) {
      const arg = (c.args[0] ?? '').replace(/\.strip\(\)$/, '');
      const from = new RegExp(`^${ASKED}$`).test(arg) ? arg : typed.get(arg);
      if (!from || NOT_TEXT.test(from) || c.args.length > 1) continue;
      tell('number', l.line, 'likely', `${c.name}() stops with an error when "${brief(arg, 40)}" is empty or holds a letter`);
    }
    // request.args.get("q").strip(): without q, there is nothing to strip.
    const missing = isSafe ? null : new RegExp(String.raw`(?:flask\.|self\.)?request\.(?:args|form|values|GET|POST|query_params)\.get\(\s*(["'][\w-]+["'])\s*\)\.\w+\(`).exec(l.code);
    if (missing && !new RegExp(`(?:\\bif|\\band|\\bor|\\bnot)\\s[^\\n]*${missing[1]}`).test(own.slice(0, i + 1).map((x) => x.code).join('\n'))) tell('missing', l.line, 'likely', `Without ${missing[1]}, this is None, and None has no such function`);
    const bare = isDjango && !isSafe ? /\brequest\.GET\[\s*(["'][\w-]+["'])\s*\]/.exec(l.code) : null;
    if (bare && !new RegExp(`${bare[1]}\\s+in\\s+(?:self\\.)?request\\.GET|\\bif\\s+(?:self\\.)?request\\.GET\\b`).test(code)) tell('missing', l.line, 'likely', `Without ${bare[1]} in the address, the page stops with an error. request.GET.get(${bare[1]}) does not`);

    const made = /^\s*(\w+)\s*(?::[^=]+)?=(?!=)\s*([\s\S]+)$/.exec(l.code);
    if (made) {
      const value = made[2].trim();
      typed.delete(made[1]);
      if (new RegExp(`^${ASKED}(?:\\.strip\\(\\))?$`).test(value) && !NOT_TEXT.test(value)) typed.set(made[1], value);
      if (/^(?:flask\.)?request\.(?:get_json\([^()]*\)|json)$/.test(value) || /^json\.loads\(\s*request\.(?:data|body|get_data\(\))\s*\)$/.test(value)) body = made[1];
      else if (made[1] === body) body = null;
    }
    // data["title"], although nobody looked whether it is there
    const part = isSafe ? null : body ? new RegExp(`(?<![\\w.])${body}\\[\\s*(["'][\\w-]+["'])\\s*\\](?!\\s*=(?!=))`).exec(l.code) : isFlask ? /\brequest\.(?:json|get_json\([^()]*\))\[\s*(["'][\w-]+["'])\s*\]/.exec(l.code) : null;
    if (part && !LOOKS_AT_BODY.test(code) && !(body && new RegExp(`\\bin\\s+${body}\\b|\\b${body}\\.(?:get|keys|items)\\(|\\bnot\\s+${body}\\b|\\*\\*${body}\\b|(?!json\\b|loads\\b)\\w\\(\\s*${body}\\s*[,)]`).test(code))) tell('body', l.line, 'likely', `When ${part[1]} is missing in what was sent, the server stops with an error`);
  }
  // form = NoteForm(request.POST) … form.save(), and nobody asked whether the form is valid
  if (!isDjango || !/\bform\s*=\s*\w*Form\w*\([^\n]*request\./.test(code) || /is_valid|\.errors\b|full_clean/.test(code)) return;
  const saved = own.findIndex((l) => /^\s*(?:\w+\s*=\s*)?form\.save\(/.test(l.bare));
  if (saved >= 0 && !isTried(own, saved)) tell('form', own[saved].line, 'confirmed', 'When something in the form is wrong, save() stops with an error. form.is_valid() has to come first');
}
