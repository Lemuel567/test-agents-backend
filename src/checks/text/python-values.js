// Python: conditions that decide nothing, and texts that are used like numbers.
import { decidesNothing, questionsIn } from './always.js';
import { ASKED, NOT_TEXT } from './python-about.js';
import { parametersOf, plain } from './python-code.js';
import { opensLogin } from './python-logins.js';
import { colonAt } from './python-tree.js';
import { brief, closing } from './reading.js';

const NUMBER = String.raw`-?\d+(?:\.\d+)?`;

/** list: the lines of one function, or those outside of all functions. own: { fn, info, app, project, hit } */
export function checkValues(list, own) {
  const kinds = new Map(); // name → 'typed' (somebody typed this text), 'mixed' (or a number, when it is missing), 'number'
  const made = new Map(); // name → what it was set to last
  const all = list.map((l) => l.bare).join('\n');
  for (const l of list) {
    checkMath(l, kinds, all, own.hit);
    checkConditions(l, made, own);
    checkLoneLine(l, own.hit);
    remember(l, kinds, made);
  }
}

function checkLoneLine({ bare, code, line }, hit) {
  if (/^\s*[A-Za-z_][\w.]*(?:\[[^\]]*\])?\s*==\s*[^=]+$/.test(bare)) hit('broken-logic', line, 'confirmed', 'This line only compares. To store a value, write one =');
  else if (/^\s*[A-Za-z_]\w*(?:\.\w+)*\.(?:close|save|commit|run|clear|start|stop|sort|reverse|append|flush|quit|destroy|update|refresh|rollback|logout|strip|lower|upper)\s*$/.test(bare)) {
    if (!/\.commit\s*$/.test(bare)) hit('broken-logic', line, 'confirmed', `"${brief(code, 40)}" does nothing without the brackets: ${brief(code, 40)}()`);
  }
}

function remember({ code, bare }, kinds, made) {
  const forget = (n) => { kinds.delete(n); made.delete(n); };
  const loop = /^\s*(?:async\s+)?for\s+([\w\s,()]+?)\s+in\b/.exec(bare)?.[1] ?? /^\s*(?:async\s+)?with\b.*\bas\s+(\w+)/.exec(bare)?.[1];
  for (const n of loop?.match(/\w+/g) ?? []) forget(n);
  const several = /^\s*(\w+(?:\s*,\s*\w+)+)\s*=(?!=)\s*/.exec(bare);
  if (several) {
    const areNumbers = /^[\w\s,]+=\s*map\(\s*(?:int|float)\b/.test(bare);
    for (const n of several[1].match(/\w+/g)) {
      forget(n);
      if (areNumbers) kinds.set(n, 'number');
    }
    return;
  }
  const m = /^\s*(\w+)\s*(?::[^=]+)?=(?!=)\s*([\s\S]+)$/.exec(code);
  if (!m) return;
  forget(m[1]);
  const value = m[2].trim();
  made.set(m[1], value);
  if (/^input\((?:[^()]|\([^()]*\))*\)(?:\.strip\(\))?$/.test(value)) kinds.set(m[1], 'typed');
  else if (new RegExp(`^${ASKED}(?:\\.strip\\(\\))?$`).test(value) && !NOT_TEXT.test(value)) kinds.set(m[1], /,\s*(?:default\s*=\s*)?-?\d+(?:\.\d+)?\s*\)$/.test(value) ? 'mixed' : 'typed');
  else if (/^(?:int|float|len|round|sum|abs)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)$/.test(value) || /^-?\d+(?:\.\d+)?$/.test(value)) kinds.set(m[1], 'number');
}

// ---- Numbers and texts
const TEXT_AS_NUMBER = {
  title: 'Text is used like a number', severity: 'high',
  why: 'Everything that people type is text, also when it looks like a number. Python does not turn it into one by itself.',
  fix: 'Turn it into a number first, and say what happens when it is none.', example: 'try:\n    age = int(request.form["age"])\nexcept ValueError:\n    return "Please type a number", 400',
};
const TEXT_PLUS_NUMBER = {
  title: 'A text and a number are added', severity: 'high',
  why: 'Python can add two texts or two numbers, but not one of each. The app stops here with an error.',
  fix: 'Put the number into the text with f"…{number}…", or turn it into text with str().', example: 'print(f"Next year: {age + 1}")',
};
const TEXTS_ADDED = {
  title: 'Two numbers are put side by side instead of added', severity: 'high',
  why: 'Everything that people type is text. For texts, + means to put one behind the other, so the result is wrong.',
  fix: 'Turn both into numbers first.', example: 'a = float(input("First number: "))\nb = float(input("Second number: "))\nprint(a + b)',
};
const NUMERIC_NAME = /^(?:num\w*|n\d+|[abxy]\d?|\w*(?:number|price|amount|quantity|qty|count|total|age|sum|score|marks?|salary|income|cost|weight|height|year|size|width|length|rate|balance|celsius|fahrenheit|temperature|temp)\d?)$/i;

function checkMath({ bare, line }, kinds, all, hit) {
  for (const [name, kind] of kinds) {
    if (kind === 'number' || !new RegExp(`(?<![\\w.])${name}\\b`).test(bare)) continue;
    const m = new RegExp(`(?<![\\w.\\])])${name}\\s*(==|!=|<=|>=|<|>)\\s*${NUMBER}(?![\\w.])`).exec(bare) ?? new RegExp(`(?<![\\w.\\])])${NUMBER}\\s*(==|!=|<=|>=|<|>)\\s*${name}(?![\\w.(\\[])`).exec(bare);
    if (m && !(kind === 'mixed' && /^[!=]=$/.test(m[1]))) {
      return void hit('number-or-text', line, kind === 'mixed' ? 'likely' : 'confirmed', /^[!=]=$/.test(m[1]) ? `"${name}" is text, and a text is never equal to a number` : `"${name}" is text. Python stops with an error when it compares it with a number`, TEXT_AS_NUMBER);
    }
    if (new RegExp(`(?<![\\w.])${name}\\s*(?:[-+/]|\\*\\*|//)\\s*${NUMBER}(?![\\w.])|(?<![\\w.])${NUMBER}\\s*[-+/]\\s*${name}(?![\\w.(\\[])|\\brange\\(\\s*${name}\\s*\\)`).test(bare)) return void hit('number-or-text', line, 'confirmed', `"${name}" is text, so Python stops here with an error`, TEXT_AS_NUMBER);
    const other = new RegExp(`(?<![\\w.])${name}\\s*\\+\\s*(\\w+)(?![\\w.(\\[])`).exec(bare)?.[1];
    if (other && other !== name && /^(?:typed|mixed)$/.test(kinds.get(other) ?? '') && ((NUMERIC_NAME.test(name) && NUMERIC_NAME.test(other)) || new RegExp(`(?<![\\w.])${name}\\s*[-*/]\\s*${other}\\b`).test(all))) {
      return void hit('text-joined', line, 'confirmed', `"${name}" and "${other}" are texts, so 2 + 3 gives 23`, TEXTS_ADDED);
    }
  }
  const direct = new RegExp(`${ASKED}\\s*(==|!=|<=|>=|<|>)\\s*${NUMBER}(?![\\w.])|\\binput\\([^()]*\\)\\s*(==|!=|<=|>=|<|>)\\s*${NUMBER}(?![\\w.])`).exec(bare);
  if (direct && !NOT_TEXT.test(direct[0])) return void hit('number-or-text', line, 'confirmed', /[!=]=/.test(direct[1] ?? direct[2]) ? 'What people send is text, and a text is never equal to a number' : 'What people send is text. Python stops with an error when it compares it with a number', TEXT_AS_NUMBER);
  // "Next year: " + (age + 1), "You have " + count
  for (const m of bare.matchAll(/["']\s*\+\s*(?:(\w+)(?!\s*[\w.([*%/])|\(\s*(\w+)\s*[-+*/]\s*\d+\s*\)|(?:len|int|float|round|sum|abs)\((?:[^()]|\([^()]*\))*\)(?!\s*[*%/]))/g)) {
    const name = m[1] ?? m[2];
    if (name && kinds.get(name) !== 'number' && !/^\d+$/.test(name)) continue;
    return void hit('number-or-text', line, 'confirmed', `${name && !/^\d/.test(name) ? `"${name}" is a number` : 'One side is a number'}. Python stops here with an error`, TEXT_PLUS_NUMBER);
  }
  for (const [name, kind] of kinds) {
    if (kind === 'number' && new RegExp(`(?<![\\w.)\\]]|[*%/-]\\s{0,3})${name}\\s*\\+\\s*[rbuf]{0,2}["']`).test(bare)) return void hit('number-or-text', line, 'confirmed', `"${name}" is a number. Python stops here with an error`, TEXT_PLUS_NUMBER);
  }
}

// ---- Conditions
// if a: … while b: … return c if d else e, [x for x in y if z], and what "return" and "=" work out
function conditionsIn({ bare, code }) {
  const out = [];
  const lead = bare.length - bare.trimStart().length;
  const add = (from, to, isValue = false) => { if (to > from) out.push({ text: code.slice(from, to).trim(), isValue }); };
  const first = /^\s*(if|elif|while|assert)\b/.exec(bare);
  let after = 0;
  if (first) {
    const colon = first[1] === 'assert' ? -1 : colonAt(bare.slice(lead));
    after = colon < 0 ? endOf(bare, first[0].length) : lead + colon;
    add(first[0].length, after);
  } else {
    const value = /^\s*(?:return\b|[\w.]+\s*(?::[^=]+)?=(?!=))/.exec(bare);
    if (value) add(value[0].length, bare.length, true);
  }
  for (const m of bare.matchAll(/(?<=[^\s:])\s+if\s+/g)) if (m.index >= after) add(m.index + m[0].length, endOf(bare, m.index + m[0].length));
  return out;
}
// … else, a closing bracket, a comma, or the end of the line
function endOf(bare, from) {
  for (let i = from; i < bare.length; i++) {
    if ('([{'.includes(bare[i])) {
      const end = closing(bare, i);
      if (end < 0) return bare.length;
      i = end;
    } else if (')]},'.includes(bare[i]) || /^\s(?:else|for|if)\b/.test(bare.slice(i, i + 6))) return i;
  }
  return bare.length;
}

function checkConditions(l, made, { fn, info, app, project, hit }) {
  if (!/\b(?:if|elif|while|assert|or|and)\b/.test(l.bare)) return;
  const always = (certainty, note, more) => {
    const [rule, open] = opensLogin(fn) ?? ['always-true', more];
    hit(rule, l.line, certainty, note, open);
  };
  for (const { text, isValue } of conditionsIn(l)) {
    const wrong = decidesNothing(text, isValue);
    if (wrong) return void (wrong.never ? hit('broken-logic', l.line, 'confirmed', wrong.note) : always('confirmed', wrong.note));
    if (isValue) continue;
    for (const q of questionsIn(text)) {
      const name = /^(?:([A-Za-z_][\w.]*)\.)?([A-Za-z_]\w*)$/.exec(q);
      // if check_password_hash: … the function is there, but nobody calls it.
      if (name && (name[1] ? isMethodOnly(name[2], project) : isFunctionName(q, { fn, info, app }))) return void always(name[1] ? 'likely' : 'confirmed', `${name[2]} is a function. Without its brackets nobody asks it, and that counts as true: ${name[2]}(…)`, UNASKED);
      const found = foundNothing(name && !name[1] ? made.get(q) ?? '' : q, info);
      if (found) return void always('confirmed', found, QUERY);
    }
  }
}
const UNASKED = {
  title: 'A condition is always true, because its function is never asked', severity: 'high',
  why: 'Without brackets, this is only the name of the function. A function always counts as true, so everybody passes. When this should protect something, it is open to all.',
  fix: 'Call the function and hand it what it has to look at.', example: 'if check_password_hash(user.password, password): …',
};
const QUERY = {
  title: 'A search in the database always counts as true', severity: 'high',
  why: 'This is only the question to the database, not its answer. It counts as true, also when the database would find nothing.',
  fix: 'Ask for the first entry. Then you get the entry, or None when there is none.', example: 'user = User.query.filter_by(email=email).first()\nif user: …',
};
// User.query.filter_by(email=email) without .first(), and a cursor of sqlite3 or MongoDB
function foundNothing(value, info) {
  if (!/\bquery\b|\.execute\(|\.find\(/.test(value)) return null;
  const chain = flat(value);
  if (/^(?:[\w.]+\.query|(?:\w+\.)*session\.query\(\))(?:\.(?:filter|filter_by|where|join|outerjoin|order_by|options|distinct|limit)\(\))+$/.test(chain)) return 'The question ends without .first()';
  if (/^[\w.]+(?:\(\)(?:\.\w+)?)?\.execute\(\)$/.test(chain) && /^[ \t]*import[ \t]+sqlite3\b/m.test(info.file.text) && !/MySQLdb|pymysql|psycopg|mysql/i.test(info.file.text)) return 'The answer still has to be fetched: .fetchone()';
  if (/^[\w.]+(?:\[\])?(?:\.\w+)*\.find\(\)$/.test(chain) && /pymongo|flask_pymongo/.test(info.file.text)) return 'find() gives a list to go through, also when nothing fits. Use find_one()';
  return null;
}
// User.query.filter_by(email=x).first() → User.query.filter_by().first()
function flat(value) {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    out += value[i];
    if (value[i] !== '(' && value[i] !== '[') continue;
    const end = closing(value, i);
    if (end < 0) return '';
    out += value[end];
    i = end;
  }
  return out.replace(/\s+/g, '');
}

const KNOWN_CHECK = /^(?:check_password_hash|check_password|verify_password|authenticate|validate_csrf|is_safe_url|url_has_allowed_host_and_scheme)$/;
const BUILT_IN = /^(?:isinstance|callable|any|all|len|hasattr)$/;
function isFunctionName(name, { fn, info, app }) {
  if (/^(?:None|True|False|self|cls)$/.test(name) || (fn && parametersOf(fn).includes(name))) return false;
  const { text } = info.file;
  const n = plain(name);
  // It is also set to something, or it stands for something in a loop.
  if (new RegExp(`^[ \\t]*(?:global[^\\n]*\\b${n}\\b|(?:\\w+[ \\t]*,[ \\t]*)*${n}[ \\t]*(?:,[ \\t]*\\w+[ \\t]*)*(?::[^=\\n]+)?=(?!=))|\\bfor[ \\t]+[\\w, ()]*\\b${n}\\b[\\w, ()]*[ \\t]in\\b|\\bas[ \\t]+${n}\\b|\\b${n}[ \\t]*:=|\\blambda\\b[^:\\n]*\\b${n}\\b`, 'm').test(text)) return false;
  if (BUILT_IN.test(name)) return true;
  if (KNOWN_CHECK.test(name) && new RegExp(`^[ \\t]*from\\b[^\\n]+\\bimport\\b[^\\n]*\\b${n}\\b|^[ \\t]+${n},?[ \\t]*$`, 'm').test(text)) return true;
  const target = app.resolve(info, fn, name);
  return Boolean(target && !target.fn.owner && target.fn.name === name && !target.fn.decorators.some((d) => /property|fixture/.test(d)));
}
// current_user.is_admin, when the classes of the app only have it as a function
function isMethodOnly(name, project) {
  if (!/^(?:is|has|can|may|check|verify|validate)_\w+$/.test(name) || /^is_(?:authenticated|active|anonymous|staff|superuser|ajax|valid|bound|multipart|secure|json|relative|absolute)$/.test(name)) return false;
  const known = (project.pythonMethodOnly ??= new Map());
  if (!known.has(name)) {
    const infos = [...project.pythonFiles.values()];
    const made = infos.flatMap((i) => i.classes).map((c) => c.methods.get(name)).filter(Boolean);
    const isValue = made.some((f) => f.decorators.some((d) => /property|hybrid/.test(d))) || infos.some((i) => new RegExp(`(?:^[ \\t]+|\\.)${name}[ \\t]*(?::[^=\\n]+)?=(?!=)|^[ \\t]+${name}[ \\t]*:[ \\t]*\\w|["']${name}["']`, 'm').test(i.file.text));
    known.set(name, made.length > 0 && !isValue);
  }
  return known.get(name);
}
