// Which names mean something that nobody may guess: a token, a password, a login code. Read as words, so that "resetToken", "reset_token" and "RESET-TOKEN" are the same.
const CODE = /token\b|secret\b|passw(?:or)?ds?\b|\b(?:pwd|otp|totp|pin|c?nonce|salt|csrf|xsrf|credentials?)\b|\bsession ?(?:id|key)\b|\bapi ?key\b|\b(?:access|private|encryption|signing|licen[cs]e) key\b|\b(?:reset|verif\w*|auth\w*|login|access|activation|confirm\w*|security|recovery|one ?time|backup|invit\w+|sms|pin|pass) ?code\b|\bremember me\b/;
const NOT_CODE = /\b(?:design|css|style|colou?r|type|name|length|count|index|size|expir\w*|expires?|expiry|ttl|limit|delay|timeout|total|max|min|strength|visible|valid\w*|score|hint|field|label|placeholder|error|rules?|policy|attempts?|time|date|at|interval|cancel|fake|mock|dummy|sample|example|demo|test|animation|position|usage|used|prompt|completion|output|input|budget|price|amount|balance|supply|symbol|transfer\w*)\b|\bsecret (?:number|word|santa|colou?r|card|answer)\b|\btoken id\b|tokeni[sz]/;
// A function with such a name does not make a new code: isToken(), sendPassword()
const USES_ONLY = /^(?:is|has|can|check|verify|validate|compare|send|save|store|set|update|delete|remove|clear|mask|hide|show|toggle|use|on|handle|parse|decode|log|find|load|fetch|refresh|with|wait|test|try|retry)\b/;

const wordsIn = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/[^A-Za-z\d]+/g, ' ').trim().toLowerCase();

const known = new Map();
export function isCodeName(name) {
  if (typeof name !== 'string' || name.length > 60) return false;
  if (known.size > 20_000) known.clear();
  if (!known.has(name)) {
    const words = wordsIn(name);
    known.set(name, CODE.test(words) && !NOT_CODE.test(words));
  }
  return known.get(name);
}

// createResetToken(), generate_otp(), password()
export const makesCode = (name) => isCodeName(name) && !USES_ONLY.test(wordsIn(name));
