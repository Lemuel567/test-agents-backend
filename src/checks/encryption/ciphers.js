// How data is hidden: the starting value, protection against changes, and the padding of RSA.
import { valueAt } from '../decisions/sent.js';

const JS = /^(?:javascript|typescript)$/;
const JVM = /^(?:java|kotlin)$/;
const SAME = 'The starting value (IV) is the same every time';
const FROM_SETTING = 'The starting value (IV) comes from a setting, so it is the same every time';

// What a call is given under a name, such as iv=…, or otherwise at a place.
export function given(call, place, names) {
  const label = new RegExp(`^["']?(?:${names})["']?\\s*(?::|=>?)(?![=>])\\s*`, 'i');
  const own = call.args.find((a) => label.test(a));
  if (own) return own.replace(label, '');
  for (const a of call.args) {
    const inside = /^[[{(]/.test(a) ? new RegExp(`(?:[{,([]|\\n)\\s*["']?(?:${names})["']?\\s*(?::|=>)\\s*`, 'i').exec(a) : null; // { iv: … } and ['cost' => …]
    if (inside) return valueAt(a, inside.index + inside[0].length);
    if (/^\{/.test(a)) {
      const short = new RegExp(`[{,]\\s*(${names})\\s*[,}]`).exec(a); // { name, iv }
      if (short) return short[1];
    }
  }
  const at = call.args[place];
  return at === undefined || /^\w+\s*(?::(?!:)|=)(?!=)/.test(at) || /^\{/.test(at) ? null : at;
}

// --- The starting value ---
const STARTS = [
  [JS, /(?:^|\.)createCipheriv$/, (c) => (/-ecb\b/i.test(c.args[0] ?? '') ? null : c.args[2])],
  [JS, /(?:^|\.)(?:AES|DES|TripleDES|Rabbit)\.encrypt$/, (c) => given(c, -1, 'iv')],
  [JS, /(?:^|\.)subtle\.encrypt$/, (c) => given(c, -1, 'iv|counter')],
  [/^python$/, /(?:^|\.)(?:AES|DES3?|Blowfish|ARC2|CAST)\.new$/, (c) => (/_ECB\b/.test(c.inside) ? null : given(c, 2, 'iv|nonce'))],
  [/^python$/, /(?:^|\.)modes\.(?:CBC|CTR|CFB8?|OFB|GCM)$/, (c) => given(c, 0, 'initialization_vector|nonce')],
  [/^python$/, /(?:^|\.)encrypt$/, (c, code) => (/\b(?:AESGCM|AESCCM|ChaCha20Poly1305)\(/.test(code) && c.args.length === 3 ? given(c, 0, 'nonce') : null)],
  [/^php$/, /^openssl_encrypt$/, (c) => (/ecb\b/i.test(c.args[1] ?? '') ? null : given(c, 4, 'iv'))],
  [JVM, /^IvParameterSpec$/, (c) => c.args[0]],
  [JVM, /^GCMParameterSpec$/, (c) => c.args[1]],
  [/^csharp$/, /(?:^|\.)CreateEncryptor$/, (c) => given(c, 1, 'rgbIV|iv')],
  [/^csharp$/, /(?:^|\.)EncryptC(?:bc|fb)$/, (c) => given(c, 1, 'iv')],
  [/^csharp$/, /(?:^|\.)Encrypt$/, (c, code) => (/\bAesGcm\b|\bAesCcm\b/.test(code) && c.args.length > 3 ? given(c, 0, 'nonce') : null)],
  [/^go$/, /^cipher\.New(?:CBCEncrypter|CFBEncrypter|CTR|OFB)$/, (c) => c.args[1]],
  [/^go$/, /(?:^|\.)Seal$/, (c) => c.args[1]],
  [/^swift$/, /^(?:CBC|CTR|CFB|OFB|GCM|CCM)$/, (c) => given(c, -1, 'iv')],
  [/^swift$/, /^AES$/, (c) => given(c, -1, 'iv')],
];

export function checkStart({ code, lang, calls, values }, hit) {
  const seen = new Set();
  const look = (value, index) => {
    if (!value || seen.has(value)) return;
    seen.add(value);
    const found = values.fixed(value, index);
    if (found) hit('weak-encryption', index, 'likely', found.kind === 'setting' ? FROM_SETTING : SAME);
  };
  for (const [langs, name, value] of STARTS) if (langs.test(lang)) for (const c of calls(name)) look(value(c, code), c.index);
  // aes.IV = …, cipher.iv = …
  const own = lang === 'csharp' ? /\bIV\s*=(?![=>])\s*/g : lang === 'ruby' ? /\.iv\s*=(?![=>~])\s*/g : null;
  if (own && (lang === 'ruby' || /Encrypt|Aes|Rijndael/.test(code))) for (const m of code.matchAll(own)) look(valueAt(code, m.index + m[0].length).replace(/\s+(?:if|unless)\s[\s\S]*$/, ''), m.index);
  if (lang === 'dart') for (const m of code.matchAll(/\bIV\.(?:(?:fromLength|allZerosOfLength)\(|from(?:Utf8|Base16|Base64)\(\s*(?:"[^"$\n]*"|'[^'$\n]*')\s*\))/g)) look('"iv"', m.index);
}

// --- Protection against changes ---
const SEALS = /hmac|gcm|poly1305|\bMac\.getInstance|hash_equals|secretbox|sodium|MessageVerifier|MessageEncryptor|auth_?tag|\b(?:EAX|SIV|CCM)\b|AesCcm|MODE_(?:EAX|SIV|CCM)|Fernet|Signature\.getInstance|DataProtect|verify_?(?:signature|mac|digest)/i;
const OPEN_MODE = /(?:^|[-/])(?:cbc|ctr|cfb\d*|ofb\d*)(?:$|[-/])/i;
const FROM_BROWSER = /\b(?:req|request|ctx|context|c)\.(?:cookies?|signedCookies|query|params|body|headers?|args|form|GET|POST|COOKIES|Cookies|Query|Form|FormValue|Cookie|URL)\b|\$_(?:COOKIE|GET|POST|REQUEST)\b|\$request->|\bcookies(?:\(\))?[.[]|\bparams\[|searchParams|getParameter\(|getCookies\(|@(?:RequestParam|CookieValue|RequestBody|PathVariable)\b|\bRequest\.(?:Cookies|Query|Form)\b|\br\.(?:FormValue|Cookie|URL)\b/;

const OPENS = [
  [JS, /(?:^|\.)createDecipheriv$/, (c, code, values) => values.text(c.args[0] ?? '')],
  [JS, /^CryptoJS\.(?:AES|TripleDES|DES)\.decrypt$/, () => '-cbc'],
  [JS, /(?:^|\.)subtle\.decrypt$/, (c) => /["']AES(-(?:CBC|CTR))["']/.exec(c.inside)?.[1]],
  [/^python$/, /(?:^|\.)(?:AES|DES3?|Blowfish)\.new$/, (c, code) => (/\.decrypt\(/.test(code) ? `-${/MODE_(CBC|CTR|CFB|OFB)\b/.exec(c.inside)?.[1]}` : null)],
  [/^python$/, /(?:^|\.)modes\.(?:CBC|CTR|CFB8?|OFB)$/, (c, code) => (/\.decryptor\(/.test(code) ? '-cbc' : null)],
  [/^php$/, /^openssl_decrypt$/, (c, code, values) => values.text(c.args[1] ?? '')],
  [JVM, /^Cipher\.getInstance$/, (c, code, values) => (/DECRYPT_MODE/.test(code) ? values.text(c.args[0] ?? '') : null)],
  [/^csharp$/, /(?:^|\.)(?:CreateDecryptor|DecryptCbc|DecryptCfb)$/, (c, code) => (/\b(?:Aes\w*|Rijndael\w*|TripleDES\w*|DES\w*|SymmetricAlgorithm)\b/.test(code) ? '-cbc' : null)],
  [/^go$/, /^cipher\.New(?:CBCDecrypter|CFBDecrypter|CTR|OFB)$/, () => '-cbc'],
  [/^ruby$/, /Cipher(?:::AES)?\.new$/, (c, code, values) => (/\.decrypt\b/.test(code) ? (/:(?:CBC|CTR|CFB|OFB)\b/i.test(c.inside) ? '-cbc' : values.text(c.args[0] ?? '')) : null)],
];

// decrypt(req.cookies.user) somewhere in the app
function getsInput(fn, project) {
  if (!/^\w{3,60}$/.test(fn.name)) return false;
  const call = new RegExp(`(?<!\\w)${fn.name}\\(([^;\\n]{0,160})`, 'g');
  return project.files.some((f) => f.isCode && !f.isTest && f.text.includes(fn.name) && [...f.text.matchAll(call)].some((m) => FROM_BROWSER.test(m[1])));
}

export function checkSeal({ file, code, lang, calls, values }, { fns, project }, hit) {
  if (SEALS.test(code)) return;
  for (const [langs, name, mode] of OPENS) if (langs.test(lang)) for (const c of calls(name)) {
    if (!OPEN_MODE.test(mode(c, code, values) ?? '')) continue;
    const fn = fns().find((f) => f.file === file && f.text.includes(c.name) && f.text.includes(c.inside));
    const isSent = Boolean(fn) && (FROM_BROWSER.test(fn.text) || getsInput(fn, project));
    hit('unsealed-encryption', c.index, isSent ? 'likely' : 'potential', isSent ? 'The data comes from a visitor' : 'This matters when others can get at the hidden data, such as in a cookie, a link or a file');
    return;
  }
}

// --- RSA ---
const OLD = 'Uses PKCS#1 v1.5 instead of OAEP';
const RSA = [
  [JS, /(?:^|\.)(?:publicEncrypt|privateDecrypt)$/, (c) => /RSA_(?:PKCS1|NO)_PADDING/.test(c.inside)],
  [/^python$/, /(?:^|\.)PKCS1_v1_5\.new$/, (c, code) => /from\s+Crypto(?:dome)?\.Cipher\s+import\s[^\n]*PKCS1_v1_5/.test(code)],
  [/^python$/, /(?:^|\.)(?:encrypt|decrypt)$/, (c, code) => /\bPKCS1v15\(/.test(c.inside) || (/^rsa\./.test(c.name) && /^[ \t]*import\s+rsa\b/m.test(code))],
  [/^php$/, /^openssl_(?:public_encrypt|private_decrypt)$/, (c) => c.args.length === 3 || /OPENSSL_(?:PKCS1|NO)_PADDING/.test(c.args[3] ?? '')],
  [JVM, /^Cipher\.getInstance$/, (c, code, values) => /^RSA(?:$|\/\w+\/(?:PKCS1Padding|NoPadding)$)/i.test(values.text(c.args[0] ?? '') ?? '')],
  [/^csharp$/, /(?:^|\.)(?:Encrypt|Decrypt)$/, (c, code) => /RSAEncryptionPadding\.Pkcs1\b/.test(c.inside) || (/\bRSACryptoServiceProvider\b/.test(code) && c.args[1] === 'false')],
  [/^go$/, /^rsa\.(?:En|De)cryptPKCS1v15\w*$/, () => true],
  [/^ruby$/, /(?:^|\.)(?:public_encrypt|private_decrypt)$/, (c) => c.args.length === 1 || /PKCS1_PADDING|NO_PADDING/.test(c.args[1] ?? '')],
];

export function checkRsa({ code, lang, calls, values }, hit) {
  for (const [langs, name, isOld] of RSA) if (langs.test(lang)) for (const c of calls(name)) if (isOld(c, code, values)) hit('old-rsa-padding', c.index, 'confirmed', OLD);
}
