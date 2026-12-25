// A login that is written into the code: if ($password == 'admin123'). For the languages that are read as text.
import { isGuessed } from '../first-accounts/easy.js';
import { closing, splitArguments } from './reading.js';

// The name of the password that somebody typed, also as passwordField.text or request.form['user_password']
const PASSWORD = /^_*(?:txt|my|user|admin|login|input|entered|typed|given|raw|plain|form|new|db)?_?(?:password|passwd|passwort|passcode|pass|pwd|kata_?sandi|senha|contrasena)_?(?:field|input|box|controller|text|entry|edit\w{0,10})?\d?$/i;
const NO_NAME = /^(?:text|data|value|val|trim|strip|to_?string|get|as_?str|unwrap|c_?str|string|to_?lower\w*|lower|to_?owned)$/i; // form.password.data.strip()
const NO_PASSWORD = /^(?:null|nil|none|true|false|text|undefined|passwords?|passwd|hidden|visible|confirm|required|string|object|invalid|wrong|empty|exit|quit|unknown|default|reset|change)$|[\s*<>{}%$]/i;
const USER = /user|login|e_?-?mail|uname|admin|\bname\b/i;

const LITERAL = String.raw`[bBuUrR@]?(["'])([^"'\n]{3,60})`;
const BEHIND = new RegExp(String.raw`(?:[!=]==?|\.(?:equals|compare)\()\s*${LITERAL}\1`, 'g'); // password == 'admin123'
const BEFORE = new RegExp(String.raw`${LITERAL}\1\s*(?:[!=]==?)\s*(?=[$\w])`, 'g'); // 'admin123' == password
const CALL = /\b(?:strcmp|strncmp|strcasecmp|hash_equals|compare_digest)\s*(?=\()/g;
const PATH = String.raw`[$\w]{1,40}(?:(?:\.|->|\?\.|::)\w{1,40}|\[\s*["']?\w{1,40}["']?\s*\]|\(\s*(?:["'][\w-]{1,40}["'][^()\n]{0,20})?\)){0,6}`;
const ENDS_WITH_PATH = new RegExp(String.raw`(?<![\w$])(${PATH})[\s)]*$`);
const STARTS_WITH_PATH = new RegExp(String.raw`^(?:(?:trim|str|strtolower|strip_tags|htmlspecialchars|addslashes)\(\s*){0,3}(${PATH})`);

const nameIn = (path) => path?.match(/[A-Za-z_]\w*/g)?.reverse().find((word) => !NO_NAME.test(word)) ?? '';

function isFixed(name, value) {
  if (!PASSWORD.test(name) || NO_PASSWORD.test(value)) return false;
  return !/^_*pass$/i.test(name) || /\d/.test(value) || isGuessed(value, []); // pass == 'second' can be about anything.
}

/** Every place where a password is compared with a fixed text: { index, value, certainty } */
export function fixedLogins(code) {
  const found = [];
  const add = (index, path, value) => {
    if (!isFixed(nameIn(path), value)) return;
    const condition = code.slice(Math.max(0, index - 200), index + 200);
    found.push({ index, value, certainty: USER.test(condition.replace(path, '').replace(value, '')) ? 'confirmed' : 'likely' });
  };
  for (const m of code.matchAll(BEHIND)) add(m.index, ENDS_WITH_PATH.exec(code.slice(Math.max(0, m.index - 160), m.index))?.[1], m[2]);
  for (const m of code.matchAll(BEFORE)) add(m.index, STARTS_WITH_PATH.exec(code.slice(m.index + m[0].length, m.index + m[0].length + 160))?.[1], m[2]);
  for (const m of code.matchAll(CALL)) {
    const open = m.index + m[0].length;
    const end = closing(code.slice(open, open + 300), 0);
    const args = end < 0 ? [] : splitArguments(code.slice(open + 1, open + end));
    const text = args.map((a) => /^[bu]?(["'])([^"'\n]{3,60})\1(?:\.encode\(\))?$/.exec(a.trim())?.[2]);
    const at = text.findIndex(Boolean);
    if (at === 0 || at === 1) add(m.index, STARTS_WITH_PATH.exec(args[1 - at]?.trim() ?? '')?.[1], text[at]);
  }
  return found;
}
