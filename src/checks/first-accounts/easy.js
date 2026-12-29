// Which passwords everybody tries first, and which password a piece of code gives to an account.
import { createHash } from 'node:crypto';
import { closing, splitArguments } from '../text/reading.js';

const COMMON = new Set(`admin administrator password passwd passwort pass passcode p@ssw0rd p@ssword passw0rd pa55word root toor test tester testing testuser user username guest demo
  default secret changeme changeit changethis change_me welcome letmein qwerty qwertyuiop qwerty123 azerty asdf asdfgh asdf1234 abc abcd abcdef abc123 1q2w3e 1q2w3e4r 1q2w3e4r5t master super
  superadmin superuser superman manager staff employee student teacher login hello iloveyou monkey dragon football sunshine princess company temp temporary customer client member doctor patient
  cashier operator supervisor owner system server database mysql postgres oracle`.split(/\s+/));
const NUMBERS = '1 12 123 1234 12345 123456 1234567 12345678 123456789 1234567890 111111 000000 123123 654321'.split(' ');

export const isKnownNumber = (text) => NUMBERS.includes(text) && text.length > 3;
const wordIn = (text) => text.toLowerCase().replace(/^[\W_]+|[\W\d_]+$/g, '');
const ownWord = (name) => wordIn(name.split('@')[0]);

// names: what the account is called
function isEasy(password, names) {
  const p = password.trim().toLowerCase();
  if (!p || p.length > 24 || /[{}<>%]/.test(p)) return false; // {PASSWORD} is a gap to fill in.
  if (COMMON.has(p) || NUMBERS.includes(p) || /^\d{1,8}$|^([a-wyz\d])\1{2,}$/.test(p)) return true;
  const word = wordIn(p);
  // admin123, Password1!, and john/john123
  const isKnown = (w) => COMMON.has(w) || (w.length > 2 && names.some((n) => ownWord(n) === w || wordsIn(n).includes(w)));
  return p.length - word.length <= 6 && word.split(/[\W_]+/).every((part) => isMadeOf(part, isKnown));
}

const wordsIn = (name) => name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);

// adminpassword and shopadmin: two or three easy words in a row
function isMadeOf(word, isKnown, left = 3) {
  if (isKnown(word)) return true;
  if (left < 2) return false;
  for (let i = 3; i <= word.length - 3; i++) if (isKnown(word.slice(0, i)) && isMadeOf(word.slice(i), isKnown, left - 1)) return true;
  return false;
}

// A quick hash of such a password protects nothing: it only has to be compared with the hashes of all easy ones.
const ENDINGS = ['', '1', '12', '123', '1234', '12345', '123456', '@123', '#123', '!', '@', '@1', '@1234'];
const HASHES = { 32: 'md5', 40: 'sha1', 64: 'sha256', 128: 'sha512' };
const hashesOf = (words, algorithm) => new Set([...words].flatMap((w) => [w, w[0].toUpperCase() + w.slice(1)]).flatMap((w) => ENDINGS.map((e) => w + e)).concat(NUMBERS)
  .map((t) => createHash(algorithm).update(t).digest('hex')));
const known = new Map();

function isEasyHash(value, names) {
  const algorithm = /^[\da-f]+$/i.test(value) ? HASHES[value.length] : null;
  if (!algorithm) return value === '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi'; // "password" in Laravel's own example, which many apps copied
  if (!known.has(algorithm)) known.set(algorithm, hashesOf(COMMON, algorithm));
  return known.get(algorithm).has(value.toLowerCase()) || hashesOf(names.map(ownWord).filter(Boolean), algorithm).has(value.toLowerCase());
}

/** Whether anybody would guess this password, given in plain text or as a quick hash. */
export const isGuessed = (password, names) => Boolean(password) && (isEasy(password, names) || isEasyHash(password, names));

/** Whether a stored password is there for everybody to read, and not a hash or a gap to fill in. */
export const isPlain = (value) => /^[^$*!{}<>%\s][^{}<>%]{2,23}$/.test(value) && !/^[\da-f]{16,}$|^([x*.])\1+$/i.test(value);

// Someone who may do more than others
export const POWER = /^(?:[\w ]{0,12}[ _-])?(?:admin|administrator|root|super_?(?:user|admin)|owner|manager)(?:[ _@\d-][\w@.\d -]{0,40})?$/i;

// The name to log in with says most, then the email address, then the name of the person.
export const rankOf = (field) => (/user_?name|uname|^user$|login|nick|handle|^admin$|account/i.test(field) ? 0 : /mail/i.test(field) ? 1 : 2);

// The value of a text in quotes, also behind b, N, u, @ or in []byte(…). null when it is anything else, or holds a variable.
export function textOf(code) {
  const m = /^(?:[bBuUrRNn@$]|\[\]byte\()?\s*(["'`])((?:\\.|(?!\1)[^\\\n]){0,200})\1\)?$/.exec(code.trim());
  return m && !/\$\{|\{\$|#\{|^\$[a-z_]\w*$/i.test(m[2]) ? m[2].replace(/^\{noop\}/, '').trim() : null;
}

const HASHER = /pass|pwd|crypt|hash|encode|argon|scrypt|md5|sha\d|(?:::|\.)make$/i;
const ALGORITHM = /^(?:bf|md5|sha\d?[_-]?\d*|bcrypt|argon2\w*|utf-?8|hex|base64|pbkdf2[\w:]*)$/i;

// What a password is set to: 'admin', or hash('admin', 10), or new Encoder().encode("admin")
export function passwordOf(value) {
  const code = value.trim().replace(/\(\s*\)/g, '');
  const plain = textOf(code);
  if (plain !== null) return plain;
  const call = /^(?:await\s+)?(?:new\s+)?([\w$.:>\\?-]{1,100})\s*\(/.exec(code);
  if (!call || !HASHER.test(call[1])) return null;
  const end = closing(code, call[0].length - 1);
  return splitArguments(code.slice(call[0].length, end < 0 ? undefined : end)).slice(0, 3).map(passwordOf).find((t) => t && !ALGORITHM.test(t)) ?? null;
}
