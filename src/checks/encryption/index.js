// How data is hidden and how passwords are hashed, in every language: the part of an app that looks right long after it stopped being safe.
import { functionsIn } from '../decisions/functions.js';
import { valueAt } from '../decisions/sent.js';
import { createGuard } from '../guard.js';
import { callsIn, withoutComments } from '../text/reading.js';
import { checkRsa, checkSeal, checkStart } from './ciphers.js';
import { checkKeys } from './keys.js';
import { checkCost, checkSlow } from './passwords.js';
import { valuesIn } from './values.js';

const CODE = /^(?:javascript|typescript|python|php|java|kotlin|csharp|go|ruby|dart|swift)$/;
const HIDES = /cipher|encrypt|decrypt|hmac|jwt|SignedString|SecurityKey|signWith|SecretKey|Fernet|pbkdf2|scrypt|bcrypt|argon2|IvParameterSpec|Rfc2898|hashpw|password_hash|Hash::make|\bAES\b|\bRSA\b|\bcrypt\(|config\.stretches/i;
const reads = (f) => CODE.test(f.lang) && !f.isTest && !f.isExample && f.text.length < 600_000 && HIDES.test(f.text);

export default {
  id: 'encryption',
  surface: 'Encryption, keys and password hashing',
  fields: ['security'],
  notApplicable: 'The code hides nothing, signs nothing and hashes no passwords.',
  applies: (project) => project.files.some(reads),

  async run({ project, report, note }) {
    const guard = createGuard();
    const context = { project, fns: () => functionsIn(project) };
    const constants = new Map();
    // A constant such as START_VALUE that is written out in another file of the same language.
    const elsewhere = (lang) => (name) => {
      const key = `${lang} ${name}`;
      if (!constants.has(key)) {
        const pattern = new RegExp(`(?<![\\w])${name}['"]?\\s*(?:=|:)(?![=:>~])\\s*`);
        const found = project.files.filter((f) => f.lang === lang && !f.isTest && f.text.length < 600_000 && f.text.includes(name)).map((f) => ({ f, m: pattern.exec(f.text) })).filter((x) => x.m);
        constants.set(key, found.slice(0, 5).map(({ f, m }) => ({ at: m.index + m[0].length, file: f, value: valueAt(f.text, m.index + m[0].length) })));
      }
      return constants.get(key);
    };
    for (const file of project.files.filter(reads)) guard.run(file.path, () => {
      const code = withoutComments(file.text, file.lang);
      const calls = (name) => callsIn(code, name).filter((c) => c.inside.length < 4000);
      const read = { file, code, lang: file.lang, calls, values: valuesIn(code, { elsewhere: elsewhere(file.lang), calls: (name) => calls(new RegExp(`(?:^|\\W)(?<!subtle\\.)${name.replace(/[$?]/g, '\\$&')}$`)) }) };
      const hit = (rule, index, certainty, text, { secrets, file: other = file } = {}) => report({ rule, file: other.path, line: other.lineAt(index), certainty, note: text, secrets });
      checkKeys(read, hit);
      checkStart(read, hit);
      checkSeal(read, context, hit);
      checkRsa(read, hit);
      checkSlow(read, hit);
      checkCost(read, hit);
    });
    guard.tell(note);
  },
};
