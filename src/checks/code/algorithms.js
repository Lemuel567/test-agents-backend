// Old ways to encrypt and to hash in Java and Kotlin, when their name is not written at that place but comes from a constant, a variable or a settings file.
import { brief } from '../text/reading.js';
import { holds } from './text.js';
import { plainOf } from './words.js';

const ASKS = /^(?:Cipher|KeyGenerator|SecretKeyFactory|MessageDigest)\.getInstance\(\)$/;
const OLD = /^(?:DES|DESede|TripleDES|RC2|RC4|ARCFOUR|Blowfish)\b/i;
const EACH_BLOCK_ALIKE = /^(?!RSA\b)\w+\/ECB\/\w+$|^AES$/i;
const OLD_HASH = /^(?:MD5|SHA-?1)$/i;

export function checkAlgorithm(path, args, v, env, hit) {
  if (!ASKS.test(path) || !args[0] || (args[0].length === 1 && args[0][0].kind === 'text')) return; // Names that are written out: see text/others.js
  const { info, fn, app } = env;
  const { name, from } = named(args[0], env, app.project);
  if (!name) return;
  const line = info.file.lineAt(v.s);
  const where = `${from} is ${brief(name)}`;
  if (path.startsWith('MessageDigest')) {
    if (!OLD_HASH.test(name) || holds(fn, /etag|cache|checksum|gravatar/i)) return;
    if (holds(fn, /passw/i)) hit('fast-password-hash', line, 'likely', where);
    else hit('weak-hash', line, 'potential', where);
  } else if (OLD.test(name) || (path.startsWith('Cipher') && EACH_BLOCK_ALIKE.test(name))) hit('weak-encryption', line, 'confirmed', where);
}

function named(seq, env, project) {
  const [v] = seq;
  const from = brief(env.info.text.slice(v.s, seq.at(-1).e));
  const { value } = env.fixedOf(seq) ?? {};
  if (typeof value === 'string') return { name: value, from };
  const call = settingCall(seq) ?? (v.kind === 'name' && !v.args && !v.steps.length ? settingBehind(v.name, env) : null);
  return call ? { name: settingIn(project, call.key) ?? call.other, from: `"${call.key}"` } : {};
}

// settings.getProperty("algorithm", "DES") → { key, other }
function settingCall(seq) {
  const step = seq.length === 1 && seq[0].op === undefined ? seq[0].steps.at(-1) : null;
  if (!/^(?:getProperty|getString|getRequiredProperty)$/.test(step?.name ?? '') || !step.args?.length || step.args.length > 2) return null;
  const [key, other] = step.args.map((a) => (a.length === 1 && a[0].kind === 'text' ? plainOf(a[0].word) : null));
  return key ? { key, other } : null;
}
function settingBehind(name, env) {
  const m = new RegExp(`(?<![\\w.])${name.replace(/\W/g, '')}\\s*=\\s*\\w+\\s*\\.\\s*get(?:Required)?(?:Property|String)\\(\\s*"([^"\\n]+)"(?:\\s*,\\s*"([^"\\n]*)")?\\s*\\)`).exec(env.text);
  return m && { key: m[1], other: m[2] };
}

// What a .properties file of the app says
function settingIn(project, key) {
  const line = new RegExp(`^[ \\t]*${key.replace(/[^\w-]/g, '\\$&')}[ \\t]*[=:][ \\t]*([^\\r\\n]*?)[ \\t]*$`, 'm');
  for (const f of project.files) if (f.name.endsWith('.properties') && !f.isTest) {
    const m = line.exec(f.text);
    if (m) return m[1];
  }
  return null;
}
