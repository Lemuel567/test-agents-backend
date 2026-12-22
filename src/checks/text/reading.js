// Shared helpers for languages that are read as text rather than parsed into a tree.
export const SQL = /^\s*\(?\s*(?:select\b[\s\S]*?\bfrom\b|insert\s+(?:ignore\s+)?into\b|update\b[\s\S]*?\bset\b|delete\s+from\b|replace\s+into\b|(?:create|drop|alter|truncate)\s+(?:table|database|user)\b|with\s+\w+\s+as\s*\()/i;
export const SQL_CASE = /\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE|TRUNCATE|WITH)\b|=|\bwhere\b|\bvalues\s*\(|\*/;
// Text just before a value, as in "... WHERE id = " or "... LIKE '%".
export const VALUE_SPOT = /(?:=|<|>|\blike|\bin\s*\(|\bvalues\s*\(|\bbetween|\band|,)\s*['"]?%?\s*$/i;
export const SECRET_WORD = /^(password|passwd|pwd|pass|token|access_?token|refresh_?token|auth_?token|secret|otp|pin|cvv|card_?number|credit_?card|ssn|api_?key|private_?key|jwt)$/i;
export const CODE_WORD = /token|secret|passw|\botp|otp$|\bpin\b|pin_?code|session_?id|api_?key|reset_?code|verif\w*code|auth_?code|nonce|salt/i;

// Position of the bracket that closes the one at `open`, or -1.
export function closing(text, open) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const stack = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (pairs[c]) stack.push(pairs[c]);
    else if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== c) return -1;
      if (!stack.length) return i;
    }
  }
  return -1;
}

// Splits "a, f(b, c), d" at the commas that separate arguments.
export function splitArguments(text) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) {
      out.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  const last = text.slice(from).trim();
  if (last) out.push(last);
  return out;
}

// Every call to a function whose full name matches, with its arguments: { name, args, index }.
export function callsIn(text, nameTest) {
  const out = [];
  for (const m of text.matchAll(/([A-Za-z_$\\][\w$\\]*(?:(?:\.|->|::|\?->)[A-Za-z_]\w*)*)\s*\(/g)) {
    if (!nameTest.test(m[1])) continue;
    const open = m.index + m[0].length - 1;
    const close = closing(text, open);
    const inside = close < 0 ? text.slice(open + 1) : text.slice(open + 1, close);
    out.push({ name: m[1], args: splitArguments(inside), inside, index: m.index, end: close < 0 ? text.length : close + 1 });
  }
  return out;
}

export function brief(text, max = 40) {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}
