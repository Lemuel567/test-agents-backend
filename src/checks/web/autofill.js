// Fields that ask people for their own data without telling the browser which field is which.
// The standard behind it: https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html

// The word that browsers know, and what such a field is called in an app.
const WORDS = [
  ['email', /^(?:e-?)?mail(?:-?(?:address|id))?$/],
  ['tel', /^(?:phone|telephone|tel|mobile|cell)(?:-?(?:phone|number|no|num))?$/],
  ['given-name', /^(?:first|given|fore)-?name$|^fname$/],
  ['family-name', /^(?:last|family|sur)-?name$|^lname$/],
  ['name', /^(?:full-?)?name$/],
  ['username', /^(?:user(?:-?name)?|login(?:-?name)?)$/],
  ['street-address', /^(?:street|address|street-?address|address-?(?:line-?)?1)$/],
  ['address-level2', /^(?:city|town)$/],
  ['postal-code', /^(?:zip|post|postal)-?code$|^zip$/],
  ['country-name', /^country(?:-?name)?$/],
  ['bday', /^(?:birth-?(?:day|date)|date-?of-?birth|dob)$/],
  ['cc-number', /^(?:card|cc|credit-?card)-?(?:number|no|num)$/],
  ['cc-csc', /^(?:cvv|cvc|csc|security-?code)$/],
];
// These say nothing about what belongs in the field: signupEmail, txtEmail, "Enter your email"
const BEFORE = /^(?:user|customer|client|member|enter|please|type|your|my|the|new|sign-?up|sign-?in|login|register|registration|reg|contact|billing|shipping|delivery|checkout|profile|account|credit-?card|card|cc|input|inp|txt|text|field|form)-(?=.)/;
const TYPES = /^(?:text|email|tel|date|number|password)?$/;

// Fields for keys and codes hide what is typed as well, and are no password of the person.
const PASSWORD = /pass|pwd|\bpw\b|confirm|repeat|again|kennwort|contrase|senha|parol|wachtwoord|credential/i;
const NO_PASSWORD = /key|token|secret|api|database|\bdb|smtp|wi-?fi|\bpin\b|\botp\b|\bcode\b/i;

const wordFor = (name) => WORDS.find(([, called]) => called.test(name))?.[0];
function purposeOf(field) {
  const word = byName(field);
  if (field.type !== 'password') return word;
  if (word === 'cc-csc') return word;
  return field.names.some((n) => NO_PASSWORD.test(n)) || (field.names.length && !field.names.some((n) => PASSWORD.test(n))) ? null : 'password';
}
function byName({ type = '', names }) {
  if (!TYPES.test(type)) return null;
  for (const given of names) {
    if (typeof given !== 'string' || given.length > 80) continue;
    // user[email], Input.Email and *{email} end with what they are about.
    const last = /([\w \-‐]+)\W*$/.exec(given)?.[1] ?? '';
    let name = last.trim().replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/[\s_]+/g, '-').toLowerCase();
    if (/2$/.test(name)) continue; // the second line of an address
    name = name.replace(/-?\d+$/, '');
    for (let i = 0; i < 4 && name; i++) {
      const word = wordFor(name);
      if (word) return word;
      const shorter = name.replace(BEFORE, '');
      if (shorter === name) break;
      name = shorter;
    }
  }
  return /^(?:email|tel)$/.test(type) ? type : null;
}

const OTHERS = /\b(?:add|create|new|edit|update|manage|invite|search|find|filter|save|register)[\s_/-]*(?:an? |the |new ){0,3}(?:users?|employees?|students?|patients?|customers?|clients?|members?|contacts?|staff|teachers?|doctors?|suppliers?|vendors?|persons?|guests?|drivers?|agents?|leads?|records?)\b|\badmin(?:istrator)?s?\b|\bdashboard\b/i;
const ONESELF = /sign[\s_-]?up|\bregist(?:er|ration)\b|\bcreate (?:an |your |my )?account|check[\s_-]?out|\bbilling\b|\bshipping\b|\bdelivery address|\byour (?:full |first |last )?(?:name|e-?mail|phone|details|address)|\bmy (?:account|profile|details)|\b(?:edit|update)[\s_-]profile|\bsubscribe\b|newsletter|\bcontact[\s_-]?(?:us|form|me)\b|(?:^|\/)contact\.\w+|get in touch|\bsend (?:us |me )?(?:a )?message|\bbook (?:now|an? |your )|\breserv(?:e|ation)|\bapply now|\brsvp\b/i;
const IS_NEW = /sign[\s_-]?up|\bregist(?:er|ration)|\bcreate (?:an |your |my )?account|\breset|\bchange|\bnew[\s_-]password|\bjoin\b/i;
const NEW_PATH = /sign-?_?up|regist|create|reset|change|chpass|join|new/i;
const LOGIN = /log[\s_-]?in|sign[\s_-]?in|sign[\s_-]?on/i;

// fields: [{ type, names, isTold, at }], isTold when the browser already knows. path: of the file or the page. said: the form and what it says.
// Gives [{ at, word }]. Only data about the person who fills it in counts, not a list of customers that somebody else keeps.
export function untoldFields(fields, path, said) {
  const own = fields.map((f) => ({ ...f, purpose: purposeOf(f) })).filter((f) => f.purpose);
  const passwords = own.filter((f) => f.purpose === 'password');
  const isShort = passwords.length === 1 && own.length <= 2;
  if (isShort ? OTHERS.test(path) && !LOGIN.test(`${path} ${said}`) : OTHERS.test(`${path} ${said}`) || (!passwords.length && !ONESELF.test(`${path} ${said}`))) return [];
  // A page for logging in often has a link to the one for signing up, and the other way round. Its name says which one it is.
  const file = path.slice(path.lastIndexOf('/', path.length - 2) + 1);
  const isNew = passwords.length > 1 || (LOGIN.test(file) ? false : NEW_PATH.test(file) || (IS_NEW.test(said) && !(isShort && LOGIN.test(said))));
  return own.filter((f) => !f.isTold).map((f) => ({
    at: f.at,
    word: f.purpose !== 'password' ? f.purpose : isNew && !f.names.some((n) => /current|old/i.test(n ?? '')) ? 'new-password' : 'current-password',
  }));
}
