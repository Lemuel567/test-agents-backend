// Django gives people a new session when they log in. A cart that was kept under the old session key is gone then.
const BY_SESSION = /\b(\w*(?:Cart|Basket|Wish\w*|Order|Bag)\w*)\.objects\.(?:get_or_create|create|get|filter|update_or_create)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g;
const KEY = /\b(?:session_?(?:key|id)?|cart_?id|key)\s*=\s*[^,]*(?:session_?key|_?cart_?id\s*\()/i;
const LOGS_IN = /(?<![\w.])(?:auth\.|auth_)?login\(\s*(?:self\.)?request\b|\bLoginView\b|["']django\.contrib\.auth\.urls["']|allauth/;

export function findLostCart(project, report) {
  const files = project.files.filter((f) => f.lang === 'python' && !f.isTest && !f.isExample);
  if (!files.some((f) => LOGS_IN.test(f.text))) return;
  // The app brings the two carts together, in its login or when Django says that somebody logged in.
  if (files.some((f) => /\buser_logged_in\b/.test(f.text))) return;
  for (const f of files) for (const part of f.text.split(/^(?=[ \t]*(?:async\s+)?def\s)/m)) if (/(?<![\w.])(?:auth\.|auth_)?login\(\s*(?:self\.)?request\b/.test(part) && /session_?key|cart|basket/i.test(part)) return;
  for (const f of files) {
    const text = f.text;
    for (const m of text.matchAll(BY_SESSION)) {
      const before = text.slice(Math.max(0, m.index - 600), m.index);
      if (!KEY.test(m[2]) || !/session/.test(`${m[2]}${before}`)) continue;
      return void report({ rule: 'cart-lost-at-login', file: f.path, line: f.lineAt(m.index), certainty: 'likely', note: `${m[1]} is found by the session key, and nothing moves it to the account` });
    }
  }
}
