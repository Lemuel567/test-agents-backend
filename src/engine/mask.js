// Hides secret values before anything is stored, shown or sent to an AI model. Reports must never repeat a password or key.
import { besideNames, inCalls, inProse } from './secret-places.js';

// Shapes of well-known keys. Shared with the secrets check, so everything it can find is also masked.
export const KEY_PATTERNS = [
  { name: 'Private key', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g, level: 'critical' },
  { name: 'AWS access key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, level: 'critical' },
  { name: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g, level: 'critical' },
  { name: 'GitLab token', re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g, level: 'critical' },
  { name: 'Live payment key (Stripe or Paystack)', re: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/g, level: 'critical' },
  { name: 'Test payment key (Stripe or Paystack)', re: /\b(?:sk|rk)_test_[A-Za-z0-9]{16,}\b/g, level: 'low' },
  { name: 'Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, level: 'critical' },
  { name: 'OpenAI API key', re: /\bsk-(?!ant-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g, level: 'critical' },
  { name: 'Slack token', re: /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g, level: 'critical' },
  { name: 'Slack webhook', re: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{7,12}\/B[A-Z0-9]{7,12}\/[A-Za-z0-9]{20,30}/g, level: 'high' },
  { name: 'Discord webhook', re: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/g, level: 'high' },
  { name: 'Telegram bot token', re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, level: 'high' },
  { name: 'SendGrid key', re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, level: 'critical' },
  { name: 'npm token', re: /\bnpm_[A-Za-z0-9]{36}\b/g, level: 'critical' },
  { name: 'Supabase secret key', re: /\bsb_secret_[A-Za-z0-9_-]{20,}/g, level: 'critical' },
  { name: 'Cloudinary address with secret', re: /\bcloudinary:\/\/\d+:[\w-]+@[\w-]+/g, level: 'high' },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, level: 'public' },
];

// Every repeat below has a limit. Without one, a long line of the same words would take minutes.
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@'"`]{1,200}:)([^\s@'"`/]{1,300})(@)/gi;
const JWT = /(?<![\w-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
// password: "…", 'password' => '…', config["password"] = "…"
const NAMED_VALUE = /((?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret)[\w-]{0,60}["'`]?[\])]?\s{0,20}(?:\?:|[:=]>?|,|\|\||\?\?|or\b|===?|!==?)\s{0,20})(["'`])([^"'`\s]{4,2000})\2/gi;
// A secret can also be a whole sentence. Next to "password", a sentence is a text for people, such as "Enter your password".
const SECRET_SENTENCE = /((?:secret|private[_-]?key|signing[_-]?key)(?:[_-]?key|[_-]?base)?["'`]?\]?\s{0,20}[:=]>?\s{0,20})(["'`])((?:(?!\2)[^\n]){8,200})\2/gi;
const ENV_VALUE = /^([ \t]*(?:export[ \t]{1,9})?[\w.-]{0,80}(?:password|passwd|pwd|secret|token|key)[\w.-]{0,80}[ \t]{0,20}[=:]\s{0,60})([^\s"'#]{4,})/gim;
// - DB_PASSWORD=… in a list for Docker, and ENV DB_PASSWORD=… or ENV DB_PASSWORD … in a Dockerfile
const LISTED_VALUE = /^([ \t]*(?:-[ \t]{1,9}["']?|(?:ENV|ARG)[ \t]{1,9})\w{0,80}(?:password|passwd|pwd|secret|token|key)\w{0,80}(?:=|(?<=ENV[ \t]{1,9}\w{1,80})[ \t]{1,9})["']?)([^\s"'#]{4,})/gim;

// What can stand beside such a name without being a secret: the rules for a field, how it is kept, and places that are filled in later
const HARMLESS = /^(?:(?:required|nullable|sometimes|confirmed|bail|string|min:\d+|max:\d+)(?:\|\S*)?|hashed|encrypted|varchar(?:\(\d+\))?|\$?\{[^{}]*\}|\{\{[^{}]*\}\}|<[%?].*|%\(?\w+\)?s?|\$\w+|true|false|null|none|undefined)$/i;

export function hide(value) {
  const s = String(value);
  // The first letters help to recognise a key. Of a password they would say too much.
  return s.length <= 16 ? '•••• (hidden)' : `${s.slice(0, 4)}•••• (hidden, ${s.length} characters)`;
}

// A password can be a plain word, such as "admin". It is blanked out where it stands as a value, so that the rest can still be read.
function blankOut(text, value) {
  const everywhere = () => (value.length < 3 ? text : text.split(value).join(hide(value)));
  if (!/^\w{1,16}$/.test(value)) return everywhere();
  const asValue = new RegExp(`(?<![\\w-])${value}(?=\\s?\\\\?["'](?!\\s*(?::|=>)))|(?<=[:=][ \\t]{0,20})${value}(?=[ \\t]*(?:[,;}#\\r]|$))`, 'gm');
  const out = text.replace(asValue, hide(value));
  return out === text ? everywhere() : out;
}

export function maskSecrets(text, extra = []) {
  if (typeof text !== 'string' || !text) return text;
  let out = text;
  for (const value of [...new Set(extra)].filter(Boolean).map(String).sort((a, b) => b.length - a.length)) out = blankOut(out, value);
  for (const { re } of KEY_PATTERNS) out = out.replace(re, (m) => (m.startsWith('-----') ? m : hide(m)));
  out = out.replace(JWT, hide);
  out = out.replace(URL_PASSWORD, (_, before, secret, at) => `${before}${/^\$?\{|^</.test(secret) ? secret : '••••'}${at}`);
  const cover = (value) => (value.includes('••••') || HARMLESS.test(value) ? value : hide(value));
  const between = (_, before, quote, secret) => before + quote + cover(secret) + quote;
  return besideNames(inCalls(out.replace(NAMED_VALUE, between).replace(SECRET_SENTENCE, between), cover), cover);
}

// For README files, where people write down how to log in
export function maskProse(text, extra = []) {
  return inProse(maskSecrets(text, extra), (value) => (value.includes('•') || /^\(?hidden\)?$/.test(value) ? value : hide(value)));
}

// For .env, YAML and properties files, where values have no quotes around them.
export function maskConfigLine(text, extra = []) {
  const cover = (_, before, secret) => `${before}${secret.includes('••••') ? secret : hide(secret)}`;
  return maskSecrets(text, extra).replace(ENV_VALUE, cover).replace(LISTED_VALUE, cover);
}

export const maskFor = (lang) => (/^(env|yaml|config|json|docker|terraform|xml)$/.test(lang) ? maskConfigLine : lang === 'docs' ? maskProse : maskSecrets);
