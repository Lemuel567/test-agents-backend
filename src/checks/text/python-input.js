// Follows what visitors send through Python code: from the request into variables, and from one function or file to the next.
import { parametersOf, plain } from './python-code.js';
import { brief, callsIn } from './reading.js';

const SOURCE = /\b(?:self\.|flask\.)?request\.(?:args|form|values|json|data|files|cookies|headers|GET|POST|query_params|path_params|get_json|body|stream|META|url|full_path|query_string|user_agent|referrer)\b(?:\[[^\]]*\]|\.get\([^)]*\)|\.getlist\([^)]*\)|\(\)(?:\[[^\]]*\]|\.get\([^)]*\))?)?/;
const CLEAN = /^(int|float|bool|len|abs|round|hash|uuid\.UUID|UUID|escape|html\.escape|bleach\.clean|secure_filename|quote|quote_plus|urllib\.parse\.quote|shlex\.quote|generate_password_hash|check_password_hash|check_password|make_password|hashlib\.\w+|bcrypt\.\w+|safe_join|ObjectId|isinstance|is_safe_url|url_for|date\.fromisoformat|datetime\.\w+)$/;
const PASS = /^(str|repr|json\.loads|loads|os\.path\.join|path\.join|Path|pathlib\.Path|dict|list|tuple|sorted|format|unquote|base64\.b64decode|b64decode|urljoin|request\.[\w.]+|self\.request\.[\w.]+)$/;

// Goes through one function line by line. `visit` sees every line together with what is known at that point.
// given: parameter → input. answerOf(name): what a function of the app hands back, see traceInput().
export function followInput(fn, given, visit, answerOf = () => null) {
  const inputs = new Map([...fn.entry, ...given]);
  let at = null;
  const taintOf = (expression) => {
    const { text, answer } = simplify(expression, inputs, answerOf);
    const direct = SOURCE.exec(text);
    if (direct) {
      const index = at.bare.indexOf(direct[0]);
      return { from: brief(index < 0 ? direct[0] : at.code.slice(index, index + direct[0].length), 50) }; // As written, so that field names show.
    }
    for (const [name, input] of inputs) if (new RegExp(`(?<![\\w."'])${plain(name)}\\b(?!\\s*=[^=])`).test(text)) return { ...input, name };
    return answer;
  };
  // Whether the function compares a variable with a list or a pattern before using it.
  const isGuarded = (name) => {
    fn.guards ??= new Map();
    if (!fn.guards.has(name)) fn.guards.set(name, guards(name));
    return fn.guards.get(name);
  };
  const guards = (name) => new RegExp(`(?<!\\bfor\\s[\\w\\s,(]*)(?<![\\w.])${plain(name)}\\s+(not\\s+)?in\\s+[\\w[(]|\\.(match|fullmatch)\\([^)]*(?<![\\w.])${plain(name)}\\b|(?<![\\w.])${plain(name)}\\.(isdigit|isalnum|isnumeric|isdecimal)\\(`).test(fn.code);
  const isChecked = (input) => Boolean(input?.name && isGuarded(input.name));

  for (const l of fn.own) {
    at = l;
    visit(l, { taintOf, isChecked });
    const assignment = /^\s*(\w[\w., ]*?)\s*(?::\s*[\w[\], .|]+)?(\+?=)(?!=)\s*(\S[\s\S]*)$/.exec(l.bare);
    if (assignment) {
      const from = taintOf(assignment[3]);
      for (const name of assignment[1].split(',').map((n) => n.trim()).filter((n) => /^\w+(\.\w+)?$/.test(n))) {
        if (from && !isGuarded(name)) inputs.set(name, from);
        else if (assignment[2] === '=') inputs.delete(name);
      }
    }
    const part = /^\s*(\w+)\[[^\]]*\]\s*=(?!=)\s*([\s\S]+)$/.exec(l.bare); // data['name'] = request.form['name']
    const inPart = part && !inputs.has(part[1]) && taintOf(part[2]);
    if (inPart) inputs.set(part[1], inPart);
    const loop = /^\s*(?:async\s+)?for\s+(?:\(\s*)?(\w[\w, ]*?)\)?\s+in\s+(\S[\s\S]*):\s*$/.exec(l.bare);
    const each = loop && taintOf(loop[2]);
    if (each) for (const name of loop[1].split(',').map((n) => n.trim())) if (!isGuarded(name)) inputs.set(name, each);
  }
}

// Removes calls that make a value safe, and arguments of calls whose result says nothing about the value.
function simplify(expression, inputs, answerOf) {
  let text = expression;
  let answer = null;
  for (let round = 0; round < 12; round++) {
    let changed = false;
    for (const c of callsIn(text, /./)) {
      const base = c.name.split('.')[0];
      if (CLEAN.test(c.name) || /(^|\.)(isdigit|startswith|endswith|count|index|find|urlencode)$/.test(c.name)) {
        text = `${text.slice(0, c.index)} SAFE ${text.slice(c.end)}`;
        changed = true;
        break;
      }
      if (PASS.test(c.name) || inputs.has(base) || SOURCE.test(c.name) || /(^|\.)format$/.test(c.name)) continue;
      const back = answerOf(c.name);
      if (back?.passes) continue;
      if (back?.input) answer ??= back.input;
      if (c.args.length || back?.input) {
        text = `${text.slice(0, c.index)} CALL ${text.slice(c.end)}`;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return { text, answer };
}

// Works out which functions receive something a visitor can choose, and which hand it back.
// Returns { given: function → Map(parameter → input), answerOf(info, fn) }.
export function traceInput({ files, resolve }) {
  const resolved = new Map();
  const lookUp = (info, fn, name) => {
    if (!resolved.has(fn)) resolved.set(fn, new Map());
    const known = resolved.get(fn);
    if (!known.has(name)) known.set(name, resolve(info, fn, name));
    return known.get(name);
  };

  const given = new Map();
  const answers = new Map(); // function → { input } from the request itself, or { passes } for what it was given
  const askedBy = new Map(); // function → functions that use its answer
  const answerOf = (info, fn) => (name) => {
    const target = lookUp(info, fn, name);
    if (!target || target.fn === fn) return null;
    if (!askedBy.has(target.fn)) askedBy.set(target.fn, new Map());
    askedBy.get(target.fn).set(fn, info);
    return answers.get(target.fn) ?? null;
  };

  let queue = new Map([...files.values()].flatMap((info) => info.functions.map((fn) => [fn, info])));
  const until = Date.now() + 60_000;
  for (let round = 0; round < 8 && queue.size && Date.now() < until; round++) {
    const next = new Map();
    for (const [fn, info] of queue) {
      let answer = null;
      const start = new Map([...(given.get(fn) ?? [])].map(([k, v]) => [k, { ...v, isGiven: true }]));
      followInput(fn, start, (l, { taintOf, isChecked }) => {
        for (const c of callsIn(l.bare, /./)) {
          if (!c.args.length || CLEAN.test(c.name)) continue;
          const sent = c.args.map((a) => {
            const key = /^(\w+)\s*=(?!=)/.exec(a)?.[1] ?? null;
            const input = /^\*/.test(a) ? null : taintOf(key ? a.slice(a.indexOf('=') + 1) : a);
            return input && !isChecked(input) ? { key, input } : null;
          });
          const target = sent.some(Boolean) ? lookUp(info, fn, c.name) : null;
          if (!target || target.fn === fn) continue;
          const names = parametersOf(target.fn);
          sent.forEach((s, i) => {
            const name = s && (s.key ?? names[i]);
            if (!name || !names.includes(name) || target.fn.entry.has(name)) return;
            if (!given.has(target.fn)) given.set(target.fn, new Map());
            const known = given.get(target.fn);
            if (known.has(name)) return;
            known.set(name, { from: s.input.from, by: s.input.by, via: s.input.via ?? { file: info.path, line: l.line } });
            next.set(target.fn, target.info);
          });
        }
        const back = /^\s*return\s+([\s\S]+)$/.exec(l.bare);
        const input = back && taintOf(back[1]);
        if (input && !isChecked(input) && !answer?.input) answer = input.isGiven ? { passes: true } : { input: { from: input.from, by: input.by, via: input.via ?? { file: info.path, line: l.line } } };
      }, answerOf(info, fn));
      if (answer && !answers.has(fn)) {
        answers.set(fn, answer);
        for (const [user, where] of askedBy.get(fn) ?? []) next.set(user, where);
      }
    }
    queue = next;
  }
  return { given, answerOf };
}
