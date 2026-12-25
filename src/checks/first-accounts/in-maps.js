// Lists that give every name its password: USERS = {"admin": "admin123"}
import { closing, splitArguments } from '../text/reading.js';
import { passwordOf, textOf } from './easy.js';

const LISTS = /\b\w{0,20}(?:users|accounts|credentials|logins|passwords|members)\b["']?[^\n;"'{}()]{0,80}?(?:=(?![=>~])|:|=>)[^\n;"'{}(]{0,60}([{[(])/gi;
const PUTS = /\b\w{0,20}(?:users|accounts|credentials|logins|passwords|members)\.(?:put|set|Add|add)(?=\()/gi;
// users = {"ama": "admin"} says what somebody may do.
const ROLE = /^(?:admin(?:istrator)?|users?|guest|staff|manager|member|owner|editor|author|viewer|reader|writer|student|teacher|doctor|patient|nurse|customer|client|cashier|operator|supervisor|employee|root|super_?(?:admin|user|visor)?|tester|test|demo|system|driver|seller|buyer|vendor)$/i;
const SAYS_PASSWORD = /credential|password|login/i;
// credentials = { username: 'admin', password: '…' } is one account. in-code.js reads those.
const IS_FIELD = /^(?:user_?name|user|login|(?:full|first|last)?_?name|e_?mail|pass(?:word|wd|code)?|pwd|roles?|types?|id|title|label|host|port|key|value|status|url|provider|connection|table|driver|model|guard)$/i;
const NO_TEXT = /^(?:[\d.]+|true|false|null|none|nil|undefined|[[{].*|array\s*\(.*)$/is; // Settings have numbers and lists. Passwords are texts.

export function accountsInMaps(text, add) {
  const nameOf = (key) => textOf(key) ?? /^:?([A-Za-z]\w{1,30})$/.exec(key.trim())?.[1];
  const pair = (at, list, key, value) => {
    const name = nameOf(key);
    const password = value === undefined ? null : passwordOf(value);
    if (!name || !password || /\s/.test(password) || (ROLE.test(password) && !SAYS_PASSWORD.test(list) && !/hash|encode|crypt/i.test(value))) return;
    add(at, [name], password, false);
  };
  for (const m of text.matchAll(LISTS)) {
    const open = m.index + m[0].length - 1;
    const end = closing(text.slice(open, open + 4000), 0);
    if (end < 0) continue;
    const inside = text.slice(open + 1, open + end);
    const entries = splitArguments(inside);
    const isRow = /\bof\s*\($/i.test(m[0]); // Map.of("admin", "admin123", "ama", "…")
    let from = open + 1;
    const pairs = entries.map((entry, i) => {
      const at = (from = Math.max(from, text.indexOf(entry, from)));
      if (isRow) return i % 2 ? null : { at, key: entry, value: entries[i + 1] };
      const [, key, value] = /^\{?\s*(["'][^"'\n]{1,60}["']|:?[A-Za-z]\w{0,30})\s*(?::(?!:)|=>|,|\bto\b)\s*([\s\S]{1,300}?)\s*\}?$/.exec(entry) ?? [];
      return key ? { at, key, value } : null;
    }).filter(Boolean);
    if (!pairs.some((p) => IS_FIELD.test(nameOf(p.key) ?? '') || NO_TEXT.test(p.value ?? ''))) for (const { at, key, value } of pairs) pair(at, m[0], key, value);
  }
  for (const m of text.matchAll(PUTS)) {
    const open = m.index + m[0].length;
    const end = closing(text.slice(open, open + 300), 0);
    const args = end < 0 ? [] : splitArguments(text.slice(open + 1, open + end));
    if (args.length === 2) pair(m.index, m[0], ...args);
  }
}
