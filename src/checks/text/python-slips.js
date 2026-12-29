// Bugs that people often write in their first programs in Python. One function or one file is enough to see them.
import { checkAnswer, checkInput } from './python-answers.js';
import { parametersOf, plain } from './python-code.js';
import { checkSignIn } from './python-logins.js';
import { checkSaved } from './python-saving.js';
import { inside, statements } from './python-tree.js';
import { checkValues } from './python-values.js';
import { brief, callsIn } from './reading.js';

const MAKES_ROUTE = /\.(?:route|get|post|put|patch|delete|api_route)\(/;
const routeOf = (fn) => fn.decorators.find((d) => MAKES_ROUTE.test(d)) ?? '';
const routerOf = (fn) => /^@([\w.]+)\./.exec(routeOf(fn))?.[1];
const namesEndpoint = (fn) => /\bendpoint\s*=/.test(fn.decorators.join('\n'));

export function checkSlips(info, app, project, report) {
  const { lines, functions, file } = info;
  const hit = (rule, line, certainty, note, more = {}) => report({ rule, file: file.path, line, certainty, note, ...more });
  const isFlask = /\b(?:flask|quart)\b/.test(file.text);
  const isDjango = !isFlask && /\bdjango\b/.test(file.text);
  checkTwice(info, isFlask, hit);
  if (isFlask) checkWrappers(info, app, hit);
  if (isFlask || /\bfastapi\b/.test(file.text)) checkLateRoutes(info, hit);
  for (const fn of functions) {
    const own = { fn, info, app, project, hit, isFlask, isDjango, body: statements(fn.own) };
    checkValues(fn.own, own);
    checkPlaceholders(fn.own, fn, hit);
    checkLists(own.body, hit);
    checkWaiting(own);
    checkSignIn(own);
    if (!fn.route && !fn.answers) continue;
    checkAnswer(own);
    checkInput(own);
    checkSaved(own);
  }
  const outside = lines.filter((l, i) => !functions.some((f) => i >= f.start && i < f.end));
  checkValues(outside, { fn: null, info, app, project, hit });
  checkPlaceholders(outside, null, hit);
  checkLists(statements(outside), hit);
}

// ---- Two functions with one name: Python only keeps the last one.
const HARMLESS = /^@(?:[\w.]+\.)?(?:staticmethod|classmethod|\w*login_required|\w+_required|csrf_exempt|require_\w+|cached?|lru_cache|override)\b/;
function checkTwice({ functions, lines, path }, isFlask, hit) {
  const seen = new Map();
  for (const fn of functions) {
    if (fn.isNested || (fn.owner ? fn.indent !== lines[fn.owner.start + 1]?.indent : fn.indent > 0) || fn.name === '_') continue;
    const key = `${fn.owner?.start ?? ''} ${fn.name}`;
    const before = seen.get(key);
    seen.set(key, fn);
    if (!before) continue;
    if (isFlask && routeOf(before) && routeOf(fn)) {
      if (routerOf(before) === routerOf(fn) && !namesEndpoint(before) && !namesEndpoint(fn)) hit('handler-replaced', fn.line, 'confirmed', `${fn.name}() already stands in line ${before.line}`, {
        title: 'The app does not start, because two addresses have the same function name', severity: 'high',
        why: 'Flask knows every address by the name of its function. When a second one has the same name, Flask stops with "View function mapping is overwriting an existing endpoint function".',
        fix: 'Give each function a name of its own.', example: '@app.route("/notes")\ndef notes(): …\n\n@app.route("/notes/add")\ndef add_note(): …',
      });
      continue;
    }
    // With a decorator, the first one may be kept somewhere else, such as @app.get(…) in FastAPI.
    if ([before, fn].some((f) => f.decorators.some((d) => !HARMLESS.test(d))) || (before.code === fn.code && before.params.join() === fn.params.join())) continue;
    const name = new RegExp(`(?<![\\w.])${plain(fn.name)}\\b`);
    if (!fn.owner && lines.slice(before.end, fn.start).some((l) => l.indent === 0 && !/^\s*(?:async\s+)?(?:def|class)\b/.test(l.bare) && name.test(l.bare))) continue; // It was used before the second one came.
    hit('handler-replaced', before.line, /test/.test(path) ? 'likely' : 'confirmed', `${fn.name}() comes again in line ${fn.line}${before.params.length === fn.params.length ? '' : ', with other values'}. Only that one counts`, {
      title: 'Two functions have the same name, so the first one is gone', severity: 'high',
      why: 'Python only keeps the last function with a name. Every call goes to that one, also where the first one was meant.',
      fix: 'Give each function a name of its own, or delete the one that is not needed.', example: 'def price(pens): …\n\ndef price_with_paper(pens, paper): …',
    });
  }
}

// def login_required(f): def wrapper(…): … return wrapper. Without @wraps(f), Flask knows every function behind it as "wrapper".
function checkWrappers(info, app, hit) {
  const users = new Map();
  for (const fn of info.functions) {
    if (!routeOf(fn) || namesEndpoint(fn)) continue;
    const next = fn.decorators.slice(fn.decorators.findLastIndex((d) => MAKES_ROUTE.test(d)) + 1)[0];
    const [, name, args] = /^@(\w+)(\([^]*\))?$/.exec(next ?? '') ?? [];
    const target = name && app.resolve(info, null, name);
    if (!target) continue;
    const inner = target.info.functions.filter((f) => f.start > target.fn.start && f.end <= target.fn.end);
    const last = inner.at(-1);
    const maker = args ? inner[0] : target.fn; // @role("admin") has one more level.
    if (!last || !maker || last === maker || last.decorators.length || !new RegExp(`\\breturn\\s+${last.name}\\s*$`, 'm').test(target.fn.code) || /\bwraps\b|__name__|update_wrapper/.test(target.fn.code)) continue;
    const key = `${routerOf(fn)} ${last.name}`;
    users.set(key, [...(users.get(key) ?? []), { name, target, last }]);
  }
  for (const list of users.values()) {
    if (list.length < 2) continue;
    const { target, last } = list[0];
    hit('handler-replaced', last.line, 'confirmed', `${[...new Set(list.map((x) => `@${x.name}`))].join(' and ')} stands above ${list.length} addresses. Flask knows all of them as "${last.name}" and stops`, {
      file: target.info.path, title: 'The app does not start, because a decorator hides the names of the functions', severity: 'high',
      why: 'Flask knows every address by the name of its function. This decorator gives back its own inner function, so all addresses behind it have the same name. Flask stops with "View function mapping is overwriting an existing endpoint function".',
      fix: 'Put @wraps(f) above the inner function. It keeps the name.', example: 'from functools import wraps\n\ndef login_required(f):\n    @wraps(f)\n    def wrapper(*args, **kwargs):\n        …\n        return f(*args, **kwargs)\n    return wrapper',
    });
  }
}

// app.run() only comes back when the server stops. What stands behind it is added too late.
function checkLateRoutes({ lines, functions, file }, hit) {
  const apps = new Set([...file.text.matchAll(/^(\w+)[ \t]*(?::[ \t]*\w+[ \t]*)?=[ \t]*(?:\w+\.)?(?:Flask|Quart|FastAPI)\(/gm)].map((m) => m[1]));
  if (!apps.size) return;
  const at = lines.findIndex((l, i) => {
    const m = /^\s*(?:(\w+)\.run\(|uvicorn\.run\(\s*(\w+)\s*[,)]|(?:serve|socketio\.run)\(\s*(\w+)\s*[,)])/.exec(l.bare);
    if (!m || !apps.has(m[1] ?? m[2] ?? m[3])) return false;
    const above = lines.slice(0, i).findLast((x) => x.indent < l.indent);
    return l.indent === 0 || (above?.indent === 0 && /^if\s+__name__\s*==/.test(above.bare));
  });
  if (at < 0) return;
  for (const fn of functions.filter((f) => f.start > at && f.indent === 0 && apps.has(routerOf(f))).slice(0, 5)) {
    hit('route-never-reached', fn.line, 'likely', `${fn.route?.[2] ?? fn.name} stands behind ${brief(lines[at].code, 30)} in line ${lines[at].line}`, {
      why: 'Starting the server only ends when the server stops. The addresses behind this line are not there yet, so the browser shows "Not Found".',
      fix: 'Move the lines that start the server to the end of the file.', example: '@app.route("/notes")\ndef notes(): …\n\nif __name__ == "__main__":\n    app.run()',
    });
  }
}

// ---- flash("Welcome {name}") without f in front
const SAYS = /^\s*(?:(return|raise)\b|(?:print|flash|input|HttpResponse|JsonResponse|jsonify|abort|messages\.\w+|(?:st|[\w.]*(?:bot|update|message|ctx|context|channel|client))\.\w+)\()/;
function checkPlaceholders(list, fn, hit) {
  const code = list.map((l) => l.code).join('\n');
  const isSet = (n) => (fn && parametersOf(fn).includes(n)) || new RegExp(`^[ \\t]*(?:\\w+[ \\t]*,[ \\t]*)*${n}[ \\t]*(?:,[^=\\n]+)?(?::[^=\\n]+)?=(?!=)|\\bfor[ \\t]+[\\w, ()]*\\b${n}\\b[\\w, ()]*[ \\t]in\\b|\\bas[ \\t]+${n}\\b`, 'm').test(code);
  for (const l of list) {
    const says = l.strings && /\{[A-Za-z_]/.test(l.code) ? SAYS.exec(l.bare) : null;
    if (!says || /\.format(?:_map)?\b|\.replace\(|Template\(|\bre\.|render_template_string/.test(l.code)) continue;
    for (const s of l.strings) {
      if (s.isF || /^\s*(?:\.|%|:)/.test(l.code.slice(s.end))) continue;
      const names = [...s.value.matchAll(/\{([A-Za-z_]\w*)(?:[.[][^{}]{0,60})?(?::[^{}]{0,20})?\}/g)].map((m) => m[1]);
      if (!names.length || !names.every(isSet) || names.some((n) => new RegExp(`[,(]\\s*${n}\\s*=(?!=)`).test(l.bare))) continue; // _("Hello {name}", name=name)
      hit('literal-placeholder', l.line, says[1] ? 'likely' : 'confirmed', `People see {${names[0]}} instead of its value`, {
        title: 'An f is missing in front of a text', why: 'Python only fills in {name} when an f stands in front of the text. Without it, people see the braces and the name.', fix: 'Write an f in front of the first quote.', example: 'flash(f"Welcome {name}")',
      });
      break;
    }
  }
}

// ---- for item in items: items.remove(item)
function checkLists(body, hit) {
  for (const s of inside(body)) {
    if (s.word !== 'for') continue;
    const over = /\bin\s+([\s\S]+)$/.exec(s.head)?.[1].trim() ?? '';
    const byIndex = /^range\(\s*(?:0\s*,\s*)?len\(\s*([\w.]+)\s*\)\s*\)$/.exec(over)?.[1];
    const given = /^enumerate\(\s*([\s\S]+?)\s*(?:,\s*(?:start\s*=\s*)?\d+\s*)?\)$/.exec(over)?.[1] ?? over;
    const isDict = /\.(?:items|keys|values)\(\)$/.test(given);
    const name = byIndex ?? given.replace(/\.(?:items|keys|values)\(\)$/, '');
    if (!/^[A-Za-z_][\w.]*$/.test(name)) continue;
    const n = plain(name);
    if ([...inside(s.body)].some((x) => new RegExp(`^${n}\\s*=(?!=)`).test(x.text))) continue;
    const loop = /^(?:async\s+)?for\s+\(?\s*(\w+)/.exec(s.head)?.[1];
    const found = findChanged(s.body, new RegExp(`(?<![\\w.])(?:${n}\\.(remove|pop|clear|discard|insert|popitem)\\(|(del)\\s+${n}\\[)`));
    if (!found) continue;
    const isKey = !byIndex && given === over && /^(?:del|pop)$/.test(found.how) && new RegExp(`(?:del\\s+${n}\\[|${n}\\.pop\\()\\s*${loop}\\s*[\\],)]`).test(found.text);
    hit('list-changed-in-loop', found.line, isDict || isKey ? 'confirmed' : 'likely', isDict || isKey ? `Python stops with an error when "${brief(name)}" changes during the loop` : byIndex ? `After this, "${brief(name)}" is shorter than the loop thinks` : 'After this, the loop skips the entry behind it');
  }
}
// The place where the list changes and the loop goes on. With "break" or "return" behind it, nothing goes wrong.
function findChanged(list, pattern, isOver = false) {
  for (const [i, s] of list.entries()) {
    const isLast = isOver || list.slice(i + 1).some((x) => /^(?:break|return|raise)\b/.test(x.text));
    if (isLast || s.word === 'def') continue;
    const m = pattern.exec(s.body.length ? s.head : s.text);
    if (m) return { line: s.line, how: m[1] ?? m[2], text: s.text };
    const deeper = findChanged(s.body, pattern);
    if (deeper) return deeper;
  }
  return null;
}

// ---- send("Hello") without await: the function never runs.
function checkWaiting({ fn, info, app, hit }) {
  for (const l of fn.own) {
    const name = /^\s*([\w.]+)\(/.exec(l.bare)?.[1];
    const call = name && callsIn(l.code, /./)[0];
    if (!call || call.name !== name || l.code.slice(call.end).trim()) continue;
    const sleeps = name === 'asyncio.sleep';
    const target = sleeps ? null : app.resolve(info, fn, name);
    if (!sleeps && !(target?.fn.async && !target.isGuess && !target.fn.decorators.length && !/^[ \t]*yield\b|=[ \t]*yield\b/m.test(target.fn.code))) continue;
    hit('missing-await', l.line, /^(?:\w+|self\.\w+|asyncio\.sleep)$/.test(name) ? 'confirmed' : 'likely', sleeps ? 'Without await, it does not wait at all' : `${name}() is an async function. Without await, it never runs`, {
      title: 'An async function never runs', severity: 'high', why: 'In Python, calling an async function only prepares it. The work begins with await. Without it, nothing happens, and nobody sees an error.',
      fix: 'Put await in front of the call. To let it run on its own, hand it to asyncio.create_task().', example: 'await send("Hello")',
    });
  }
}
