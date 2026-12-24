// How passwords are hashed: one salt for everybody, and rounds that make guessing too fast.
import { given } from './ciphers.js';

const PASSWORD = /pass(?:word|wd|phrase|code)?|\bpwd\b|\bpw\b|\bpin\b|plain/i;
const NOT_OF_A_PERSON = /env|config|setting|secret|master/i;
const HIDES = /createCipher|createDecipher|openssl_(?:en|de)crypt|\bCipher\b|\bAES\b|Encryptor|\baes\.New/; // The password becomes a key, which is not stored.
const FEWEST = 100_000;

// Language, function, where the password, the salt and the number of rounds stand, and the salts that count.
const SLOW = [
  [/script$/, /(?:^|\.)pbkdf2(?:Sync|Async)?$/, 0, 1, 2],
  [/script$/, /(?:^|\.)scrypt(?:Sync|Async)?$/, 0, 1],
  [/script$/, /^CryptoJS\.PBKDF2$/, 0, 1, -1],
  [/script$/, /(?:^|\.)argon2(?:id)?\.hash$/, 0, -1],
  [/script$/, /(?:^|\.)subtle\.derive(?:Bits|Key)$/, null, -1, -1],
  [/script$/, /(?:^|\.)(?:bcrypt|bcryptjs)\.hash(?:Sync)?$/, 0, 1, null, /^\W{0,3}\$2/],
  [/^python$/, /(?:^|\.)pbkdf2_hmac$/, 1, 2, 3],
  [/^python$/, /(?:^|\.)scrypt$/, 0, 1],
  [/^python$/, /(?:^|\.)PBKDF2$/, 0, 1, 3],
  [/^python$/, /(?:^|\.)PBKDF2HMAC$/, null, 2, 3],
  [/^python$/, /(?:^|\.)bcrypt\.hashpw$/, 0, 1],
  [/^python$/, /^crypt\.crypt$/, 0, 1],
  [/^php$/, /^hash_pbkdf2$/, 1, 2, 3],
  [/^php$/, /^crypt$/, 0, 1],
  [/^php$/, /^password_hash$/, 0, -1],
  [/^(?:java|kotlin)$/, /^PBEKeySpec$/, 0, 1, 2],
  [/^(?:java|kotlin)$/, /(?:^|\.)BCrypt\.hashpw$/, 0, 1],
  [/^csharp$/, /^Rfc2898DeriveBytes(?:\.Pbkdf2)?$/, 0, 1, 2],
  [/^csharp$/, /^KeyDerivation\.Pbkdf2$/, 0, 1, 3],
  [/^csharp$/, /(?:^|\.)BCrypt\.HashPassword$/, 0, 1],
  [/^go$/, /^pbkdf2\.Key$/, 0, 1, 2],
  [/^go$/, /^(?:scrypt\.Key|argon2\.(?:ID)?Key)$/, 0, 1],
  [/^ruby$/, /(?:^|\.)pbkdf2_hmac(?:_sha1)?$/, 0, 1, 2],
  [/^ruby$/, /KDF\.scrypt$/, 0, -1],
  [/^ruby$/, /BCrypt::Engine\.hash_secret$/, 0, 1],
];

export function checkSlow({ code, lang, calls, values }, hit) {
  for (const [langs, name, password, salt, rounds, isSalt] of SLOW) if (langs.test(lang)) for (const c of calls(name)) {
    const isNewGo = lang === 'go' && /\bNew\b|^sha/.test(c.args[0] ?? ''); // Since Go 1.24 the hash comes first.
    const at = (place) => (isNewGo ? place + 1 : place);
    const person = password === null ? (PASSWORD.test(code) ? 'password' : '') : given(c, at(password), 'password|passphrase|key_?material') ?? '';
    if (!PASSWORD.test(person) || NOT_OF_A_PERSON.test(person) || values.givenTo(person).some((g) => NOT_OF_A_PERSON.test(g.value))) continue;
    if (/\bsubtle\./.test(c.name) && !/PBKDF2/.test(c.inside)) continue;
    const certainty = HIDES.test(code) ? 'potential' : 'likely';
    const own = given(c, at(salt), 'salt');
    const isNumber = own !== null && values.number(own) !== null; // bcrypt.hash(password, 10)
    if (own && !isNumber && (!isSalt || isSalt.test(own) || values.givenTo(own).some((g) => isSalt.test(g.value))) && values.fixed(own, c.index)) hit('same-salt', c.index, certainty);
    if (rounds === undefined || rounds === null) continue;
    const number = values.number(given(c, at(rounds), 'iterations?|iteration_?count|count|c') ?? '');
    if (number !== null && number > 0 && number < FEWEST) hit('low-hash-rounds', c.index, certainty === 'likely' ? 'confirmed' : 'potential', `Only ${number.toLocaleString('en')} ${number === 1 ? 'round' : 'rounds'} of PBKDF2`);
  }
}

// bcrypt: every number doubles the work. JavaScript is read by its own check.
const COSTS = [
  [/^python$/, /\bgensalt\(\s*(?:rounds\s*=\s*)?([\w.]+)|\bBCRYPT_LOG_ROUNDS['"\]]{0,3}\s*[:=]\s*(\d+)|\bbcrypt__(?:default_)?rounds\s*=\s*(\d+)/g],
  [/^(?:java|kotlin)$/, /\bBCryptPasswordEncoder\(\s*(?:\w[\w.$]*Version\.\w+\s*,\s*)?(\w+)|\bBCrypt\.gensalt\(\s*(\w+)|\bBCrypt\.withDefaults\(\)\s*\.hash\w*\(\s*(\w+)/g],
  [/^csharp$/, /\bworkFactor\s*:\s*(\w+)|\bBCrypt\.(?:Enhanced)?HashPassword\([^(),\n]{1,80},\s*(?:workFactor\s*:\s*)?(\w+)|\bGenerateSalt\(\s*(\w+)/g],
  [/^go$/, /\bbcrypt\.GenerateFromPassword\((?:[^(),\n]|\([^()\n]*\)){1,80},\s*([\w.]+)/g],
  [/^ruby$/, /\bBCrypt::Password\.create[ (][^\n]{0,80}?\bcost:\s*(\w+)|\bBCrypt::Engine\.cost\s*=\s*(\d+)|\bconfig\.stretches\s*=\s*(\d+)\s*$/gm],
];

export function checkCost({ file, code, lang, calls, values }, hit) {
  if (!/bcrypt|password_hash|Hash::make|config\.stretches|gensalt/i.test(code)) return;
  const tell = (index, cost) => {
    if (cost !== null && cost > 0 && cost < 10) hit('low-hash-rounds', index, 'confirmed', `bcrypt with a cost of ${cost}`);
  };
  if (lang === 'php') {
    for (const c of calls(/^(?:password_hash|\\?(?:Illuminate\\Support\\Facades\\)?Hash::make)$/)) {
      const settings = c.args.at(-1) ?? '';
      const own = /^\$/.test(settings) && c.args.length > 1 ? values.givenTo(settings).map((g) => g.value).find((v) => /^(?:\[|array\()/.test(v)) : settings;
      const cost = /['"](?:cost|rounds)['"]\s*=>\s*([$\w]+)/.exec(own ?? '')?.[1];
      if (cost) tell(c.index, values.number(cost));
    }
    const rounds = /(^|\/)config\/hashing\.php$/.test(file.path) ? /['"]rounds['"]\s*=>\s*(?:env\([^,()]{1,60},\s*)?(\d+)/.exec(code) : null;
    if (rounds) tell(rounds.index, Number(rounds[1]));
    return;
  }
  for (const [langs, pattern] of COSTS) if (langs.test(lang)) for (const m of code.matchAll(pattern)) {
    const value = m.slice(1).find(Boolean);
    const inClass = [...code.slice(Math.max(0, m.index - 3000), m.index).matchAll(/^[ \t]*class\s+(\w+)/gm)].at(-1)?.[1] ?? '';
    if (/test|dev|local/i.test(inClass)) continue; // class TestingConfig: …
    tell(m.index, value === 'bcrypt.MinCost' ? 4 : values.number(value));
  }
}
