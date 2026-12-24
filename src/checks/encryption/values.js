// What a value in the code is: written out, the same row of numbers every time, or made somewhere else. Read from the text, in one way for every language.
import { valueAt } from '../decisions/sent.js';
import { closing } from '../text/reading.js';

const TEXT = String.raw`[bBuUrR@]{0,2}(?:"(?:[^"\\\n]|\\.){0,300}"|'(?:[^'\\\n]|\\.){0,300}')`;
const NUMBERS = String.raw`[\s\dxA-Fa-f,()byte-]{0,600}`;
const ONLY_TEXT = new RegExp(`^${TEXT}$`);
// new byte[16], ByteArray(16), bytes(16), make([]byte, 16), { 1, 2, 3 }, "\0" * 16
const ROW = new RegExp(`^(?:${[
  String.raw`new\s+byte\s*\[[^\]\n]{0,60}\]\s*(?:\{${NUMBERS}\})?`,
  String.raw`new\s+Uint8Array\(\s*(?:[\w.]{1,40}|\[${NUMBERS}\])\s*\)`,
  String.raw`(?:ByteArray|byteArrayOf)\((?:[\w.\s]{1,40}|${NUMBERS})\)`,
  String.raw`(?:bytes|bytearray)\(\s*(?:\d+|\[${NUMBERS}\](?:\s*\*\s*[\w.]{1,40})?|AES\.block_size)\s*\)`,
  String.raw`make\(\s*\[\]byte\s*,[^()\n]{1,60}(?:\([^()\n]{0,40}\))?\s*\)`,
  String.raw`Buffer\.alloc\([^()\n]{1,60}\)|Buffer\.from\(\s*\[${NUMBERS}\]\s*\)`,
  String.raw`str_repeat\(\s*${TEXT}\s*,[^()\n]{1,60}\)`,
  String.raw`${TEXT}\s*\*\s*[\w.]{1,40}`,
  String.raw`(?:\[\]byte\s*)?\{${NUMBERS}\}`,
  String.raw`\[${NUMBERS}\](?:\.pack\([^()\n]{0,20}\))?`,
  String.raw`(?:\[UInt8\]|Array)\(\s*repeating:[^()\n]{1,60}\)`,
  String.raw`IV\.(?:fromLength|allZerosOfLength)\([^()\n]{1,40}\)`,
].join('|')})$`);
// The same value in another form: Encoding.UTF8.GetBytes(x), []byte(x), Buffer.from(x, "hex"), hex2bin(x), sha256(x)
const CHANGES = /(?:^|[.\s])(?:update|digest|hexdigest|sha1|sha256|sha384|sha512|md5|Sum256|Sum512|ComputeHash|HashData|scryptSync|pbkdf2Sync|createSecretKey|hmacShaKeyFor|GetBytes|FromHexString|FromBase64String|fromhex|unhexlify|b64decode|decode|Decode|decodeBase64|decodeHex|parse|parseHex|parseBase64|fromUtf8|fromBase16|fromBase64|fromCharCode|toBytes|hexToBytes|utf8ToBytes|encode|from|hex2bin|base64_decode|bytes|bytearray|pack|String|str|new|substr|mb_substr|str_pad|copyOf|copyOfRange|Data|SymmetricKey|SecretKeySpec)$|^\[\]byte$/;
// process.env.IV, os.environ["SALT"], config('app.iv')
const SETTING = /^(?:process\.env\b|import\.meta\.env\b|os\.(?:environ|getenv|Getenv)\b|getenv\(|env\(|\$_ENV\b|System\.getenv\(|ENV(?:\[|\.fetch)|Environment\.GetEnvironmentVariable\(|config\(|settings\.|config\.|_?[cC]onfig(?:uration)?\[|viper\.Get)/;
const OWN_FORM = /\.(?:digest|hexdigest|getBytes|toByteArray|encode|toCharArray|bytes|b|utf8|data|unpack1?|trim|strip)$/;
// key.getBytes(StandardCharsets.UTF_8), but not encoder.encode(key)
const CHARSET = /^(?:["'](?:utf-?8|utf-?16\w*|(?:us-)?ascii|latin-?1|iso-8859-1|hex|base64\w*|binary|[a-z]\*)["']|(?:Standard)?Charsets?\.\w+|Charset\.\w+\([^()]*\)|using:\s*\.\w+|encoding\s*=\s*\S+|[\w.]*UTF_?8)?$/i;
// A part of a value: iv[0..15], iv[:16], iv.slice(0, 16)
const PART = /(?:\[[^[\]\n"']{0,30}(?:\.\.|:|,)[^[\]\n"']{0,30}\]|\.(?:slice|substring|substr|subarray|byteslice|copyOf|padEnd|ljust)\([^()\n]{0,40}\))$/;
const USES_IT = /^(?:IvParameterSpec|GCMParameterSpec|Create(?:En|De)cryptor|(?:En|De)crypt\w*|New(?:CBC|CFB)(?:En|De)crypter|NewCTR|NewOFB|Seal|Open|len|print\w*|Print\w*|echo|log|encodeToString|EncodeToString|ToBase64String|ToHexString|toString|append|concat|hexlify|b64encode|encode\w*|init|new|encrypt\w*|decrypt\w*|openssl_\w+|CBC|CTR|CFB8?|OFB|GCM|create(?:De)?[cC]ipheriv|update|if|while|for|return|catch|bin2hex|base64_encode|PBEKeySpec|\w*(?:pbkdf2|Pbkdf2|PBKDF2|scrypt)\w*|Key|IDKey|Rfc2898DeriveBytes|hashpw)$/;

const clean = (value) => value.trim().replace(/[;!\s]+$/, '');

// "this.iv", "self.iv", "@iv", "$iv", "self::IV" and "Crypt.IV" → "iv" or "IV"
function nameOf(value) {
  const m = /^(?:(?:this|self|static)(?:\.|::)|\$this->|@@?)?\$?([A-Za-z_]\w{0,60})$/.exec(value) ?? /^[A-Z]\w{0,60}(?:\.|::)([A-Z][A-Z\d_]{0,60})$/.exec(value);
  return m && !/^(?:null|nil|None|undefined|true|false|this|self)$/.test(m[1]) ? m[1] : null;
}

// The name and the settings of a function: function hide(data, iv), def hide(data, iv), static byte[] hide(byte[] data, byte[] iv), const hide = (data, iv) =>
const HEADERS = [
  /(?:\bfunction\b\s*(\w*)|\bdef\s+(?:self\.)?(\w+[!?]?)|\bfunc\s+(?:\([^()]{0,80}\)\s*)?(\w+)|\bfun\s+(?:\w+\.)?(\w+)|\b(?:public|private|protected|internal|static|async|override|final)\s(?:[\w<>[\],.?\s]{0,80}[\s\]>])?(\w+))\s*\(([^()]{0,600})\)/g,
  /(?:([\w$]+)\s*[:=]\s*(?:async\s*)?)?\(([^()]{0,400})\)\s*(?::[^=()\n]{0,60})?=>/g,
];

// The name is handed to the function around this place, so its value is decided elsewhere: { called, place }.
function handedOver(name, code, at, given) {
  const from = Math.max(0, at - 4000);
  const before = code.slice(from, at);
  const isIt = new RegExp(`(?<![\\w])\\$?${name}\\b`);
  let last = null;
  for (const header of HEADERS) for (const m of before.matchAll(header)) {
    const settings = m.at(-1);
    if (isIt.test(settings) && from + m.index > (last?.at ?? -1)) last = { at: from + m.index, called: m.slice(1, -1).find(Boolean) ?? '', place: settings.split(',').findIndex((s) => isIt.test(s)) };
  }
  return last && !given.some((g) => g.at > last.at && g.at < at) ? last : null;
}

// A row of zeros that is filled later: random.nextBytes(iv), rand.Read(iv), copy(iv, data), iv[0] = …
function isFilled(name, code) {
  if (new RegExp(`(?<![\\w.])\\$?${name}\\s*(?:\\[[^\\]\\n]{0,40}\\]\\s*[\\^+|&-]?=(?!=)|\\.(?:set|fill|copy\\w*|put|extend|write\\w*)\\s*\\()`).test(code)) return true;
  for (const m of code.matchAll(new RegExp(`([\\w$]+)\\s*\\([^()\\n]{0,200}(?<![\\w.])\\$?${name}\\b`, 'g'))) if (!USES_IT.test(m[1])) return true;
  return false;
}

const textIn = (v) => v.replace(/^[bBuUrR@]{0,2}["']|["']$/g, '');

// Where the last bracket of the text was opened.
function opening(v) {
  let depth = 0;
  for (let i = v.length - 1; i >= 0; i--) {
    const c = v[i];
    if (c === '"' || c === "'") {
      for (i--; i >= 0 && (v[i] !== c || v[i - 1] === '\\'); i--);
    } else if (c === ')') depth++;
    else if (c === '(' && --depth === 0) return i;
  }
  return -1;
}

// Everything a name is given in this code.
function search(name, code) {
  const out = [];
  const pattern = new RegExp(String.raw`(?<![\w.])(?:(?:this|self)\.|\$this->|@@?)?\$?${name}\b\s*(?:\[\s*\d*\s*\]\s*)?(?:,\s*[\w$]{1,40}\s*){0,3}(?::\s*[\w<>\[\]?.]{1,40}\s*)?:?=(?![=>~])\s*|\bdefine\s*\(\s*['"]${name}['"]\s*,\s*|(?<![\w.])${name}\s*\(\s*\)\s*(?::?\s*[\w<>\[\]]{1,40}\s*)?\{\s*return\s+|\bdef\s+(?:self\.)?${name}\b[^\n]{0,80}\n(?:\s*(?:raise|return\s+nil)\b[^\n]*\n)?\s*(?:return\s+)?(?=[^\n]+(?:\n\s*end\b|$|\n\s*(?:def|@|\n)))`, 'gm');
  for (const m of code.matchAll(pattern)) {
    const at = m.index + m[0].length;
    out.push({ at, value: code[at] === '{' ? code.slice(at, closing(code, at) + 1) : valueAt(code, at) });
    if (out.length > 20) break;
  }
  return out;
}

// Looks up values in the code of one file. Every name is worked out once, so names that refer to each other cost nothing.
// elsewhere(name): what a constant such as START_VALUE is given in other files. calls(name): the calls of a function in this file.
export function valuesIn(code, { elsewhere = () => [], calls = () => [] } = {}) {
  const known = { given: new Map(), kind: new Map(), text: new Map(), number: new Map() };
  const once = (map, name, work) => {
    if (!map.has(name)) {
      map.set(name, null); // a = b; b = a;
      map.set(name, work());
    }
    return map.get(name);
  };
  const givenTo = (value) => {
    const name = nameOf(clean(value));
    if (!name) return [];
    return once(known.given, name, () => {
      const own = search(name, code);
      return own.length || !/^[A-Z][A-Z\d_]+$/.test(name) ? own : elsewhere(name);
    }) ?? [];
  };
  const same = (list) => (list.length && list.every((x) => x !== null && x === list[0]) ? list[0] : null);

  // What a value is when it is the same every time: { kind, text, at }, where kind is 'text', 'row' or 'setting'. Otherwise null.
  // at: where it is written. file: in which other file.
  function fixed(value, at, file) {
    const v = clean(value);
    if (!v || v.length > 1200) return null;
    if (ONLY_TEXT.test(v)) return /\$[A-Za-z_{]|#\{/.test(v) ? null : { kind: 'text', text: textIn(v), at, file };
    if (ROW.test(v)) return { kind: 'row', text: v, at, file };
    if (SETTING.test(v)) return { kind: 'setting', text: v, at, file };
    const name = nameOf(v);
    if (name) {
      const given = givenTo(name);
      const giver = handedOver(name, code, at, given);
      if (giver) return once(known.kind, `${giver.called}(${giver.place})`, () => (giver.called ? calls(giver.called).map((c) => fixed(c.args[giver.place] ?? '', c.index)).find(Boolean) ?? null : null));
      if (!given.length) return null;
      return once(known.kind, name, () => {
        const found = [];
        for (const g of given) {
          found.push(fixed(g.value, g.at, g.file));
          if (!found.at(-1)) return null;
        }
        return found.some((f) => f.kind === 'row') && isFilled(name, code) ? null : found[0];
      });
    }
    if (v.endsWith(')') && !PART.test(v)) {
      const open = opening(v);
      if (open < 0) return null;
      const [called, inside] = [v.slice(0, open).trim(), v.slice(open + 1, -1).trim()];
      if (!called) return fixed(inside, at, file);
      if (!inside && nameOf(called)) return fixed(called, at, file); // getIv()
      if (OWN_FORM.test(called) && CHARSET.test(inside)) return fixed(called.replace(OWN_FORM, ''), at, file);
      return CHANGES.test(called) ? fixed(valueAt(inside, 0), at, file) : null;
    }
    const whole = v.replace(OWN_FORM, '').replace(PART, '');
    return whole !== v ? fixed(whole, at, file) : null;
  }

  // The text a value stands for: "AES/CBC/PKCS5Padding", or the constant that holds it.
  function text(value) {
    const v = clean(value);
    if (ONLY_TEXT.test(v)) return textIn(v);
    const name = nameOf(v);
    if (!name) return /["'`]([\w/-]{3,60})["'`]$/.exec(v)?.[1] ?? null; // process.env.METHOD || 'aes-256-cbc'
    return once(known.text, name, () => same(givenTo(name).map((g) => text(g.value))));
  }

  // 1000, 600_000, 10 * 1000, 1 << 14, or a constant that holds one of these.
  function number(value) {
    const v = clean(value).replace(/(?<=\d)_(?=\d)/g, '').replace(/(?<=\d)[lLuU]+$/, '');
    if (/^\d{1,9}$/.test(v)) return Number(v);
    const sum = /^(\d{1,6})\s*(\*\*|\*|<<)\s*(\d{1,6})$/.exec(v);
    if (sum) return sum[2] === '*' ? sum[1] * sum[3] : sum[2] === '**' ? sum[1] ** sum[3] : sum[1] * 2 ** sum[3];
    const name = nameOf(v);
    return name ? once(known.number, name, () => same(givenTo(name).map((g) => number(g.value)))) : null;
  }

  return { givenTo, fixed, text, number };
}
