// Keys that are written in the code: the ones that hide data, sign logins and sign messages. Everyone who can read the code can use them.
import { valueAt } from '../decisions/sent.js';
import { given } from './ciphers.js';

const JS = /^(?:javascript|typescript)$/;
const JVM = /^(?:java|kotlin)$/;
const HIDES = 'The key that hides data is written out';
const LOGINS = 'The key that protects logins is written out';
const SIGNS = 'The signing key is written out';

// Language, function, where the key stands, what it is for, and what the file must also have.
const KEYS = [
  [JS, /(?:^|\.)create(?:Dec|C)ipheriv$/, 1, HIDES],
  [JS, /(?:^|\.)(?:AES|DES|TripleDES|Rabbit|RC4)\.(?:en|de)crypt$/, 1, HIDES],
  [JS, /(?:^|\.)subtle\.importKey$/, 1, HIDES],
  [JS, /^(?:Cryptr|SimpleCrypto|Encryptor)$/, 0, HIDES],
  [JS, /(?:^|\.)createHmac$/, 1, SIGNS],
  [JS, /(?:^|\.)(?:jwt|jsonwebtoken)\.(?:sign|verify)$|^jwtVerify$/i, 1, LOGINS],
  [JS, /^(?:sign|verify)$/, 1, LOGINS, /['"]jsonwebtoken['"]/],
  [JS, /(?:^|\.)sign$/, 0, LOGINS, /\bSignJWT\b/],
  [/^python$/, /(?:^|\.)(?:AES|DES3?|Blowfish|ARC4)\.new$|(?:^|\.)(?:Fernet|AESGCM|AESCCM|ChaCha20Poly1305|algorithms\.\w+)$/, 0, HIDES],
  [/^python$/, /(?:^|\.)hmac\.(?:new|digest)$/, 0, SIGNS],
  [/^python$/, /(?:^|\.)jwt\.(?:encode|decode)$/, 1, LOGINS],
  [/^php$/, /^openssl_(?:en|de)crypt$/, 2, HIDES],
  [/^php$/, /^sodium_crypto_secretbox(?:_open)?$/, 2, HIDES],
  [/^php$/, /^hash_hmac$/, 2, SIGNS],
  [/^php$/, /(?:^|\\)JWT::(?:encode|decode)$/, 1, LOGINS],
  [/^php$/, /^(?:\\?Firebase\\JWT\\)?Key$/, 0, LOGINS, /Firebase\\JWT/],
  [JVM, /^(?:SecretKeySpec|DESKeySpec|DESedeKeySpec)$/, 0, HIDES],
  [JVM, /(?:^|\.)(?:hmacShaKeyFor|setSigningKey)$/, 0, LOGINS],
  [JVM, /(?:^|\.)signWith$/, 1, LOGINS],
  [JVM, /(?:^|\.)HMAC(?:256|384|512)$/, 0, LOGINS],
  [/^csharp$/, /(?:^|\.)SymmetricSecurityKey$/, 0, LOGINS],
  [/^csharp$/, /^(?:HMACSHA\d+|HMACMD5)$/, 0, SIGNS],
  [/^csharp$/, /^(?:AesGcm|AesCcm|ChaCha20Poly1305)$/, 0, HIDES],
  [/^csharp$/, /(?:^|\.)Create(?:En|De)cryptor$/, 0, HIDES],
  [/^go$/, /^(?:aes\.NewCipher|chacha20poly1305\.New\w*)$/, 0, HIDES],
  [/^go$/, /^hmac\.New$/, 1, SIGNS],
  [/^go$/, /(?:^|\.)SignedString$/, 0, LOGINS],
  [/^ruby$/, /HMAC\.(?:hex|base64)?digest$/, 1, SIGNS],
  [/^ruby$/, /(?:^|\.)JWT\.(?:encode|decode)$/, 1, LOGINS],
  [/^ruby$/, /Message(?:Encryptor|Verifier)\.new$/, 0, HIDES],
  [/^dart$/, /^(?:Key\.from(?:Utf8|Base64|Base16)|SecretKey)$/, 0, HIDES],
  [/^swift$/, /^(?:AES|ChaCha20)$/, -1, HIDES],
  [/^swift$/, /^SymmetricKey$/, -1, HIDES],
];

// Fixed words that well-known protocols use as the key. They hide nothing: the secret part is the message.
const LABELS = /^(?:WebAppData|Bitcoin seed|ed25519 seed|Nist256p1 seed)$/i;

export function checkKeys({ file, code, lang, calls, values }, hit) {
  const seen = new Set();
  const look = (value, index, note) => {
    const found = value ? values.fixed(value, index) : null;
    if (!found || found.kind === 'setting') return;
    // Rows of numbers count when they are more than zeros: new byte[] { 12, 7, 99 }
    if (found.kind === 'text' ? found.text.length < 3 || LABELS.test(found.text) : !/[{[(][^{}[\]()]*[1-9][^{}[\]()]*,/.test(found.text)) return;
    const place = `${found.file?.path ?? ''}@${found.at}`;
    if (seen.has(place)) return;
    seen.add(place);
    hit('hardcoded-secret', found.at, 'confirmed', note, { secrets: [found.text], file: found.file ?? file });
  };
  for (const [langs, name, place, note, needs] of KEYS) if (langs.test(lang) && (!needs || needs.test(code))) for (const c of calls(name)) look(given(c, place, 'key|data|secret|secret_?or_?(?:private|public)_?key'), c.index, note);
  // aes.Key = …, cipher.key = …
  if (lang === 'csharp') {
    const own = [...code.matchAll(/(\w+)\s*=\s*(?:new\s+)?(?:\w+\.){0,4}(?:Aes|Rijndael|DES|TripleDES|HMACSHA)\w*\b/g)].map((m) => m[1]);
    for (const m of code.matchAll(/(\w+)\.Key\s*=(?![=>])\s*/g)) if (own.includes(m[1])) look(valueAt(code, m.index + m[0].length), m.index, HIDES);
  }
  if (lang === 'ruby' && /Cipher/.test(code)) for (const m of code.matchAll(/\.key\s*=(?![=>~])\s*/g)) look(valueAt(code, m.index + m[0].length).replace(/\s+(?:if|unless)\s[\s\S]*$/, ''), m.index, HIDES);
  // jwt.Parse(text, func(t *jwt.Token) (any, error) { return []byte("…"), nil })
  if (lang === 'go') for (const m of code.matchAll(/func\s*\(\s*\w+\s+\*jwt\.Token\s*\)[^{\n]{0,60}\{([\s\S]{0,400}?)\breturn\s+([^,\n]{1,120}),\s*nil/g)) look(m[2], m.index + m[0].lastIndexOf('return'), LOGINS);
}
