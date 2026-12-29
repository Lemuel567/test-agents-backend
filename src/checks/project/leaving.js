// Whether people who made an account can delete it again.
import { isPhoneApp } from '../phone/index.js';

const SIGN_UP_ADDRESS = /(?:^|[/_-])(?:register|registration|sign-?_?up|create-?_?(?:an?-?_?)?(?:user-?_?)?account|new-?_?account)(?:[/_.?-]|$)/i;
// router.post('/users', registerUser). Django and others also write router.register('users', …), which means something else.
const SIGN_UP_NAME = /(?<!\.)regist(?:er|ration)|sign_?up|create_?account/i;
// Services that keep the accounts: Firebase, Supabase, Amplify
const SIGN_UP_CODE = /\bcreateUserWithEmailAndPassword\s*\(|\bcreateUser\(\s*withEmail\b|\bauth(?:\(\))?\s*\??\.\s*signUp\s*\(|\bAuth\.signUp\s*\(|\bUserCreationForm\b/;

const PERSON = '(?:my_?)?(?:own_?)?(?:user|account|profile|member|customer)s?';
const LEAVES = new RegExp([
  `\\b(?:delete|destroy|remove|close|erase|deactivate|anonymi[sz]e|terminate|purge)_?${PERSON}(?![a-z])`,
  `${PERSON}_?(?:delete|deletion|removal|closure|erasure)(?![a-z])`,
  `\\b(?:user|account|member|customer|profile)s?(?:_?(?:repository|repo|service|model|store|dao|table|collection|manager))?\\s*\\??\\.\\s*(?:delete|destroy|remove|deleteOne|deleteById|deleteAsync|findByIdAnd(?:Delete|Remove)|findOneAnd(?:Delete|Remove))\\w*\\s*\\(`,
  `\\bprisma\\.(?:user|account)s?\\.delete`,
  `\\bdelete\\s+from\\s+[\\x60"'\\[]?(?:\\w+[\\x60"'\\]]?\\.[\\x60"'\\[]?)?(?:users?|accounts?|members?|customers?|profiles?)\\b`,
  `\\$(?:user|account|member|customer)->(?:delete|forceDelete)\\(`,
  `\\bcurrentUser(?:\\(\\))?\\s*[!?]*\\s*\\.\\s*delete\\b`,
  `\\buser[!?]*\\.delete\\b`,
  `\\b(?:db|session)\\.(?:session\\.)?delete\\(\\s*(?:current_)?(?:user|account)\\b`,
  `:registerable\\b`, // Devise brings an address for it.
  `\\bdeleteUser\\b`,
].join('|'), 'i');
// What a button or a page says about it, in a few languages
const SAYS = /\b(?:delete|close|remove|erase|cancel)\s+(?:(?:my|your|the|this|an?)\s+)?(?:user\s+)?account\b|\baccount\s+(?:deletion|removal)\b|konto\s+l(?:ö|oe)schen|supprimer\s+(?:mon|le|votre|ce)\s+compte|(?:eliminar|borrar)\s+(?:mi\s+|la\s+|tu\s+|su\s+)?cuenta|(?:excluir|apagar)\s+(?:minha\s+|a\s+|sua\s+)?conta|futa\s+akaunti/i;

const APPLE = { title: "Apple's rule about accounts, 5.1.1(v)", url: 'https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage' };
const GOOGLE = { title: "Google Play's rule about deleting accounts", url: 'https://support.google.com/googleplay/android-developer/answer/13327111' };

// The place where people sign up: { file, line, note } or null.
export function signUpPlace(project) {
  // Signing up for an event makes no account.
  const withoutAccount = new Set((project.phpPages ?? []).filter((p) => !p.makesAccount).map((p) => p.file));
  const isSignUp = (e) => !withoutAccount.has(e.file) && (SIGN_UP_ADDRESS.test(e.path) || (/users?|accounts?|members?|customers?/i.test(e.path) && SIGN_UP_NAME.test(project.byPath.get(e.file)?.lines[e.line - 1] ?? '')));
  const address = project.endpoints?.find((e) => !/^GET$/i.test(e.method) && isSignUp(e) && !isAside(project, e.file));
  return address ? { file: address.file, line: address.line, note: `People make an account here: ${address.method} ${address.path}` } : inCode(usual(project));
}
const usual = (project) => project.files.filter((f) => !f.isTest && !f.isExample);

// The same place, when nothing in the app deletes an account
export function stuckAccounts(project) {
  const place = signUpPlace(project);
  if (!place) return null;
  for (const e of project.endpoints ?? []) if (/DELETE/i.test(e.method) && /(?:^|\/)(?:users?|accounts?|profiles?|me|members?|customers?)(?:\/[:{<[*][^/]*)?\/?$/i.test(e.path)) return null;
  for (const f of usual(project)) if ((f.isCode && LEAVES.test(withoutUndoing(f.text))) || SAYS.test(f.text)) return null;
  return place;
}

// const cred = await createUserWithEmailAndPassword(…); … deleteUser(cred.user) takes the new account back when a later step fails.
function withoutUndoing(text) {
  const made = [...text.matchAll(/\b(?:const|let|var)\s+(\{[^{}=]{1,80}\}|\w+)\s*=\s*await\s+createUserWithEmailAndPassword\s*\(/g)].map((m) => (m[1].startsWith('{') ? 'user' : m[1]));
  if (!made.length) return text;
  const taken = new RegExp(`\\bdeleteUser\\(\\s*(?:${made.join('|')})(?:\\.user)?\\s*\\)|\\b(?:${made.join('|')})(?:\\.user)?\\.delete\\(`, 'g');
  if (!taken.test(text)) return text;
  const rest = text.replace(taken, ' ').replace(/\bimport\s*\{[^{}]{0,2000}\}\s*from\s*['"][^'"\n]{1,100}['"]/g, ' ');
  return rest;
}

const isAside = (project, path) => {
  const file = project.byPath.get(path);
  return Boolean(file?.isTest || file?.isExample);
};

function inCode(files) {
  for (const f of files) {
    const m = f.isCode ? SIGN_UP_CODE.exec(f.text) : null;
    if (m) return { file: f.path, line: f.lineAt(m.index), note: 'People make an account here' };
  }
  return null;
}

export function reportStuckAccounts(project, report) {
  const place = stuckAccounts(project);
  if (!place) return;
  const isPhone = isPhoneApp(project);
  report({
    rule: 'no-account-deletion', ...place, certainty: 'potential',
    ...(isPhone && {
      title: 'People cannot delete their account in the app', severity: 'medium', links: [APPLE, GOOGLE],
      why: 'Apple and Google only take an app with accounts when people can delete their account inside it. Google also wants a web page for that. Privacy laws such as the GDPR in Europe ask for a way as well.',
      fix: 'Add "Delete my account" to the settings of the app. Ask for the password again, then delete the account with everything that belongs to it, except what the law makes you keep. For Google Play, make a small web page where people can ask for the same.',
    }),
  });
}
