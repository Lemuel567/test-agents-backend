// How secret values are compared: signatures character by character, and codes with PHP's loose ==.
import { brief, closing } from '../text/reading.js';
import { comparisons, lastName } from './codes.js';
import { sentIn } from './sent.js';
import { isCodeName } from './words.js';

const SIGNS = /createHmac|\bhmac\.new|\bhmac\.digest|hash_hmac|Mac\.getInstance|HmacUtils|HMACSHA|\bHmac\b|OpenSSL::HMAC|\.Sum\(nil\)|\.Sum\(\s*nil\s*\)|computeHmac|hmacSha|compute_?signature|calculate_?signature|generate_?signature/i;
const SAFE = /timingSafeEqual|compare_digest|hash_equals|hmac\.Equal|ConstantTimeCompare|MessageDigest\.isEqual|FixedTimeEquals|secure_compare|fixed_length_secure_compare|constant_time_compare|safeCompare|tsscmp|secure-compare/;

export function checkComparisons(fn, { report }) {
  if (SIGNS.test(fn.text) && !SAFE.test(fn.text)) checkSignature(fn, report);
  if (fn.lang === 'php') checkLoose(fn, report);
}

function checkSignature(fn, report) {
  const sent = sentIn(fn);
  const isSigned = (code) => SIGNS.test(code) || (/^[$@]?\w+$/.test(code) && sent.valuesOf(code.replace(/^[$@]/, '')).some((v) => SIGNS.test(v) || v.split(/[^\w$]+/).slice(0, 4).some((n) => n && n !== code && sent.valuesOf(n).some((x) => SIGNS.test(x)))));
  const isEmpty = (code) => /^(?:null|undefined|None|nil|["'`]\s*["'`])$/.test(code);
  const pairs = [...comparisons(fn)];
  if (/^(?:java|kotlin|csharp)$/.test(fn.lang)) for (const m of fn.bare.matchAll(/([\w$.]+(?:\([^()]*\))?)\s*\.\s*(?:equals|equalsIgnoreCase|Equals|SequenceEqual)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = closing(fn.bare, open);
    if (end > 0) pairs.push({ left: fn.text.slice(m.index, m.index + m[1].length), right: fn.text.slice(open + 1, end).split(',')[0].trim(), sign: 'equals', index: m.index });
  }
  for (const { left, right, sign, index } of pairs) {
    if (isEmpty(left) || isEmpty(right) || !(isSigned(left) || isSigned(right))) continue;
    if (fn.lang === 'php' && sign.length === 2) return; // The loose comparison is reported instead.
    return void report({ rule: 'secret-compared-plainly', file: fn.file.path, line: fn.lineAt(index), certainty: 'likely', note: `${brief(left)} ${sign} ${brief(right)}` });
  }
}

const HASHES = /^\s*(?:md5|sha1|hash|hash_hmac|crypt|sha256)\s*\(/i;
const SECRET_FIELD = /pass(?:word|wd)?$|pwd$|token$|secret$|signature$|\bsig$|_hash$|api_?key$|\botp$|passcode$/i;

function checkLoose(fn, report) {
  const sent = sentIn(fn);
  for (const { left, right, sign, index } of comparisons(fn)) {
    if (sign.length !== 2) continue;
    const isMade = HASHES.test(left) || HASHES.test(right) || [left, right].some((c) => sent.valuesOf(lastName(c)).some((v) => HASHES.test(v)));
    const isSecret = [left, right].some((c) => { const n = lastName(c); return isCodeName(n) || SECRET_FIELD.test(n); });
    const isFromOutside = sent.isSent(left) || sent.isSent(right);
    if (!(isMade && (isFromOutside || isSecret)) && !(isSecret && isFromOutside)) continue;
    // $_POST['password'] == $_POST['password2']: both were typed just now.
    if (sent.isSent(left) && sent.isSent(right) && !HASHES.test(left) && !HASHES.test(right)) continue;
    if (/^(?:null|true|false)$/i.test(left) || /^(?:null|true|false)$/i.test(right)) continue;
    return void report({ rule: 'loose-secret-check', file: fn.file.path, line: fn.lineAt(index), certainty: 'likely', note: `${brief(left)} ${sign} ${brief(right)}` });
  }
}
