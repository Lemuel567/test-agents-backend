// Weak settings in any program: old encryption, keys that are too short, and servers that read broken requests.
import { withoutComments } from '../text/reading.js';

// Protocols that no longer keep data safe
const OLD_TLS = [
  [/^(javascript|typescript)$/, /\bminVersion\s*:\s*['"]TLSv1(?:\.1)?['"]|\bsecureProtocol\s*:\s*['"](?:SSLv\w+?|TLSv1(?:_1)?)_(?:client_|server_)?method['"]/g],
  [/^python$/, /\bssl\.PROTOCOL_(?:SSLv2|SSLv3|TLSv1(?:_1)?)\b|\bminimum_version\s*=\s*(?:ssl\.)?TLSVersion\.(?:SSLv3|TLSv1(?:_1)?)\b/g],
  [/^go$/, /\bMinVersion\s*:\s*tls\.Version(?:SSL30|TLS10|TLS11)\b/g],
  [/^csharp$/, /\bSecurityProtocolType\.(?:Ssl3|Tls|Tls11)\b|\bSslProtocols\.(?:Ssl2|Ssl3|Tls|Tls11)\b/g],
  [/^(java|kotlin|scala)$/, /\bSSLContext\.getInstance\(\s*"(?:SSLv[23]|TLSv1(?:\.1)?)"/g],
  [/^php$/, /\bCURL_SSLVERSION_(?:SSLv2|SSLv3|TLSv1_0|TLSv1_1)\b/g],
  [/^ruby$/, /\bssl_version\s*=\s*:(?:SSLv\w+|TLSv1(?:_1)?)\b|\bmin_version\s*=\s*(?:OpenSSL::SSL::)?(?:SSL3|TLS1(?:_1)?)_VERSION\b/g],
];

// Two servers behind each other must agree on where a request ends. These settings let a server guess.
const LOOSE = [
  [/(?<!['"`])\binsecureHTTPParser\s*:\s*true\b/, 'insecureHTTPParser: true'],
  [/\b(?:node|nodemon|tsx|NODE_OPTIONS)(?=["'`\s=:])[^\n]{0,200}(?<=[\s'"`=])--insecure-http-parser\b/, '--insecure-http-parser'],
  [/^[ \t]*option\s+(accept-(?:invalid-http-request|unsafe-violations-in-http-request))\b/m, null],
  [/^[ \t]*(?:permit_unconventional_http_version|permit_unconventional_http_method|permit_obsolete_folding|strip_header_spaces)\s*=\s*True\b/m, null],
  [/\brejectIllegalHeader\s*=\s*["']false["']/, null],
  [/^[ \t]*HttpProtocolOptions\s+Unsafe\b/m, null],
  [/\bHttpCompliance\.(?:LEGACY|RFC2616_LEGACY)\b/, null],
];

const SIZE = '(?:512|768|1024|1536)';
const SHORT_KEY = new RegExp([
  `\\bmodulusLength["']?\\s*:\\s*${SIZE}\\b`,
  `\\bkey_size\\s*=\\s*${SIZE}\\b`,
  `\\bRSA\\.generate\\(\\s*${SIZE}\\b`,
  `\\bRSA\\.Create\\(\\s*${SIZE}\\s*\\)`,
  `\\bRSACryptoServiceProvider\\(\\s*${SIZE}\\b`,
  `\\brsa\\.GenerateKey\\([^,()]*,\\s*${SIZE}\\s*\\)`,
  `private_key_bits["']\\s*=>\\s*${SIZE}\\b`,
  `\\bRSA\\.(?:new|generate)\\(\\s*${SIZE}\\s*\\)`,
  `\\bgenrsa\\b[^\\n|;&]*\\s${SIZE}\\b`,
  `\\brsa:${SIZE}\\b`,
  `\\brsa_bits\\s*=\\s*${SIZE}\\b`,
].join('|'));

const NOT_SETTINGS = /^(?:docs|html|css|sql|lock|keys)$/;
const MAY_BE_WEAK = /TLS|SSL|insecure-?HTTP-?Parser|accept-(?:invalid|unsafe)|permit_|strip_header|rejectIllegal|HttpProtocolOptions|HttpCompliance|rsa|modulusLength|key_size|private_key_bits/i;
const known = new WeakMap();

// Returns [{ rule, index, note }].
export function weakSettingsIn(file) {
  if (!known.has(file)) known.set(file, NOT_SETTINGS.test(file.lang) || file.text.length > 1_000_000 || !MAY_BE_WEAK.test(file.text) ? [] : find(file));
  return known.get(file);
}

function find({ text: whole, lang }) {
  const text = /^(?:shell|yaml|config|terraform|docker)$/.test(lang) ? withoutComments(whole, 'python') : lang === 'xml' ? whole.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' ')) : withoutComments(whole, lang);
  const out = [];
  for (const [langs, pattern] of OLD_TLS) if (langs.test(lang)) for (const m of text.matchAll(pattern)) out.push({ rule: 'old-tls', index: m.index, note: m[0].replace(/\s+/g, ' ') });
  for (const [pattern, note] of LOOSE) {
    const m = pattern.exec(text);
    if (!m) continue;
    out.push({ rule: 'loose-http-reading', index: m.index + m[0].search(/\S/), note: note ?? m[0].trim().replace(/\s+/g, ' ') });
    break;
  }
  let key = SHORT_KEY.exec(text);
  if (key && /key_size/.test(key[0]) && !/\brsa\b|\bdsa\b/i.test(text)) key = null;
  if (!key && /^(?:java|kotlin|scala)$/.test(lang) && /KeyPairGenerator\.getInstance\(\s*"RSA"/.test(text)) key = new RegExp(`\\.initialize\\(\\s*${SIZE}\\b`).exec(text);
  if (key) out.push({ rule: 'short-key', index: key.index, note: `${new RegExp(SIZE).exec(key[0])[0]} bits` });
  return out;
}
