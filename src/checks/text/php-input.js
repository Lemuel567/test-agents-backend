// Follows what visitors send through PHP code: into variables, through the app's own functions, and into the files it includes.
import { brief, callsIn, named } from './reading.js';

const SOURCE = /\$_(GET|POST|REQUEST|COOKIE|FILES)\b(?:\s*\[\s*(?:['"]?[\w-]+['"]?|\$\w+)\s*\])*|\$_SERVER\s*\[\s*['"](?:PHP_SELF|REQUEST_URI|QUERY_STRING|HTTP_\w+|PATH_INFO)['"]\s*\]|(?:\$request|request\(\))->(?:input|get|query|post|all|cookie)\(\s*(?:['"][\w.-]*['"])?\s*\)?|php:\/\/input|\bInput::(?:get|all)\(\s*(?:['"][\w.-]*['"])?\s*\)?/;
const BLANK_SOURCE = /\$_(?:GET|POST|REQUEST|COOKIE|FILES)\b|\$_SERVER\b|(?:\$request|request\(\))->(?:input|get|query|post|all|cookie)\(|php:\/\/input|\bInput::(?:get|all)\(/g;
const NUMBER = /^(intval|floatval|abs|count|strlen|sizeof|round|floor|ceil|boolval|is_\w+|isset|empty|md5|sha1|hash|crc32|password_hash|password_verify|date|strtotime|time|bin2hex|random_int|random_bytes|in_array|array_key_exists|filter_var|filter_input|ctype_\w+|preg_match|strcmp|hash_equals|uniqid|number_format)$/;
const SAFE = {
  sql: /(^|->|::)(mysqli_real_escape_string|real_escape_string|escape_string|quote|esc_sql|prepare|pg_escape_\w+|mysql_real_escape_string|addslashes|sqlite_escape_string|escapeString)$/,
  html: /^(htmlspecialchars|htmlentities|strip_tags|e|esc_html|esc_attr|esc_url|esc_textarea|wp_kses\w*|json_encode|urlencode|rawurlencode|h|nl2br_safe|sanitize_\w+|clean\w*|xss_clean)$/i,
  file: /^(basename|realpath|pathinfo|preg_replace)$/,
  shell: /^(escapeshellarg|escapeshellcmd)$/,
  mail: /^(str_i?replace|preg_replace|urlencode|rawurlencode|mb_encode_mimeheader|sanitize_\w+)$/i,
};
// What a value can be used for. A value that is safe in a page may still do harm in a query.
export const USES = ['sql', 'html', 'file', 'shell', 'mail', 'code', 'url'];
const ASSIGNMENT = /^\s*(?:if\s*\(\s*|return\s+)?\$(\w+)(?:\[[^\]]*\])?\s*(\.?=)(?![=>])\s*([\s\S]+)$/;

export function assignmentIn(s) {
  const m = ASSIGNMENT.exec(s.bare);
  return m && { name: m[1], operator: m[2], value: m[3], written: s.code.slice(s.code.length - m[3].length) };
}

// The files and functions of the app: who calls whom, what they are given and what they hand back.
export function createPhpApp(infos) {
  const byName = new Map();
  for (const info of infos) for (const fn of info.functions.values()) byName.set(fn.name.toLowerCase(), [...(byName.get(fn.name.toLowerCase()) ?? []), fn]);
  const given = new Map(); // Function or file → name of the variable → input.
  const answers = new Map();
  const only = (list) => (list.length === 1 ? list[0] : null);

  function find(call, around, info) {
    const parts = call.split(/\??->|::|\\/);
    const all = byName.get(parts.at(-1).toLowerCase()) ?? [];
    if (!all.length) return null;
    if (!/->|::/.test(call)) {
      const plain = all.filter((f) => !f.owner);
      return only(plain) ?? only(plain.filter((f) => f.info === info));
    }
    const methods = all.filter((f) => f.owner);
    if (/^(\$this|self|static)$/.test(parts.at(-2))) return only(methods.filter((f) => f.owner === around?.owner)) ?? only(methods);
    return call.includes('::') ? only(methods.filter((f) => f.owner === parts.at(-2))) : only(methods);
  }

  // Whether this told us something new about the function or file.
  function give(target, name, input) {
    const names = given.get(target) ?? given.set(target, new Map()).get(target);
    const before = names.get(name);
    if (before && [...before.safeFor].every((use) => input.safeFor.has(use))) return false;
    names.set(name, before ? { ...before, safeFor: new Set([...before.safeFor].filter((use) => input.safeFor.has(use))) } : input);
    return true;
  }

  // include 'views/list.php', include __DIR__ . '/../config.php'
  function included(info, s) {
    const path = (/^\s*(?:include|require)(?:_once)?\b/.test(s.code) ? s.strings.map((q) => q.value).join('') : '').replace(/^(\.?\/)+/, '');
    if (!/\.(php|inc|phtml)$/.test(path)) return null;
    const dir = info.file.path.split('/').slice(0, -1);
    const full = [];
    for (const part of [...dir, ...path.split('/')]) if (part === '..') full.pop(); else if (part !== '.') full.push(part);
    const end = path.replace(/^(\.\.\/)+/, '');
    return infos.find((x) => x.file.path === full.join('/')) ?? only(infos.filter((x) => x.file.path === end || x.file.path.endsWith(`/${end}`)));
  }

  // What a function hands back, for each use: the places of its values that come back as they are, and input it reads itself.
  function answerOf(fn) {
    if (answers.has(fn)) return answers.get(fn);
    const answer = Object.fromEntries(USES.map((use) => [use, new Set()]));
    answers.set(fn, answer); // Also stops functions that call themselves.
    const start = new Map(fn.params.map((name, index) => [name, { from: `$${name}`, index, safeFor: new Set() }]));
    followPhp(fn.info, app, (s, i, { inputsOf }) => {
      const back = /^\s*return\b([\s\S]*)$/.exec(s.bare)?.[1];
      if (back) for (const use of USES) for (const input of inputsOf(back, use)) answer[use].add(input.index ?? { from: input.from, safeFor: input.safeFor, via: { file: fn.info.file.path, line: s.line } });
    }, { fn, start });
    return answer;
  }

  const app = { find, give, included, answerOf, given: (target) => given.get(target) ?? [] };
  return app;
}

// Goes through the statements of a file in order. `visit` sees each one, together with what is known at that point.
// alone: { fn, start } to follow only one function, with these values.
export function followPhp(info, app, visit, alone = null) {
  const { file, list, whole, functions } = info;
  let fn = alone?.fn ?? null;
  let tainted = new Map(alone?.start ?? app.given(info));
  let s = null;
  const outer = [];

  // Every input that is still in the expression, once everything that makes it safe for `use` is taken out.
  const inputsOf = (expression, use) => {
    const offset = s.bare.indexOf(expression);
    const direct = [];
    let text = expression.replace(BLANK_SOURCE, (m, index) => {
      const written = offset < 0 ? expression.slice(index) : s.code.slice(offset + index);
      const source = SOURCE.exec(written);
      if (source?.index !== 0) return m;
      direct.push({ from: brief(source[0], 45), safeFor: new Set() });
      return `$__${direct.length - 1}__${m.endsWith('(') ? '.(' : ''}`;
    });
    for (let round = 0; round < 25; round++) {
      let swap = null;
      const call = callsIn(text, /./).find((c) => {
        const target = app.find(c.name, fn, info);
        if (target) swap = target;
        return target || NUMBER.test(c.name) || SAFE[use]?.test(c.name);
      });
      if (!call) break;
      const kept = !swap ? ['SAFE'] : [...app.answerOf(swap)[use]].map((x) => (typeof x === 'number' ? call.args[x] ?? '' : `$__${direct.push(x) - 1}__`));
      text = `${text.slice(0, call.index)} ${kept.join(' , ')} ${text.slice(call.end)}`;
    }
    text = text.replace(/\((int|integer|float|double|bool|boolean)\)\s*\$[\w[\]'">-]+/gi, ' SAFE ');
    return [...text.matchAll(/\$(?:__(\d+)__|(\w+))/g)].map((m) => (m[1] ? direct[m[1]] : tainted.get(m[2]))).filter((t) => t && !t.safeFor.has(use));
  };
  const taintOf = (expression, use) => {
    const input = inputsOf(expression, use)[0];
    return input ? named(input, file.path) : null;
  };
  // Whether the file compares this value with a list or a pattern somewhere.
  const checked = (expression) => [...expression.matchAll(/\$(\w+)(?:\[['"](\w+)['"]\])?/g)].some((m) => {
    info.checks ??= new Map();
    if (info.checks.has(m[0])) return info.checks.get(m[0]);
    const v = m[2] ? `\\$${m[1]}\\[['"]${m[2]}['"]\\]` : `\\$${m[1]}\\b`;
    const found = new RegExp(`(in_array|is_numeric|ctype_\\w+|array_key_exists|preg_match)\\([^;]*${v}|switch\\s*\\(\\s*${v}`).test(whole);
    info.checks.set(m[0], found);
    return found;
  });
  // The input inside an expression, with everything it is still dangerous for.
  const mixed = (expression) => {
    const perUse = USES.map((use) => inputsOf(expression, use)[0]);
    const input = perUse.find(Boolean);
    return input ? { ...input, safeFor: new Set(USES.filter((use, k) => !perUse[k])) } : null;
  };

  const from = alone ? alone.fn.start + 1 : 0;
  for (let i = from; i < (alone?.fn.end ?? list.length); i++) {
    s = list[i];
    const next = functions.get(i);
    if (next) {
      outer.push({ fn, tainted });
      fn = next;
      tainted = new Map(app.given(next));
    }
    if (outer.length && fn?.end === i) ({ fn, tainted } = outer.pop());
    visit(s, i, { taintOf, inputsOf, mixed, checked, fn, tainted });

    const a = assignmentIn(s);
    if (a && !/^_(?:SERVER|GET|POST|REQUEST|COOKIE|FILES|ENV)$/.test(a.name)) {
      const input = checked(a.value) ? null : mixed(a.value);
      if (input) tainted.set(a.name, input);
      else if (a.operator === '=') tainted.delete(a.name);
    }
    const each = /^\s*foreach\s*\(\s*(\S[\s\S]*?)\s+as\s+(?:\$\w+\s*=>\s*)?\$(\w+)/.exec(s.bare);
    const many = each && mixed(each[1]);
    if (many) tainted.set(each[2], many);
  }
}

// Hands input on to the functions and files that a statement calls. Returns the files that now know more.
export function passOn(info, app, s, { mixed, checked, fn, tainted }) {
  const changed = new Set();
  const sent = (input) => ({ from: input.from, safeFor: input.safeFor, via: input.via ?? { file: info.file.path, line: s.line } });
  for (const c of callsIn(s.bare, /./)) {
    const target = app.find(c.name, fn, info);
    if (!target) continue;
    c.args.forEach((arg, index) => {
      const input = target.params[index] && !checked(arg) ? mixed(arg) : null;
      if (input && app.give(target, target.params[index], sent(input))) changed.add(target.info);
    });
  }
  const other = tainted.size ? app.included(info, s) : null;
  if (other && other !== info) for (const [name, input] of tainted) if (app.give(other, name, sent(input))) changed.add(other);
  return changed;
}
