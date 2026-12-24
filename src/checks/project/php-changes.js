// What a change in a PHP app is about. Everybody may add a message to a contact form, but only the staff adds products.
const FOR_ALL = /visit|hits?$|counter|stat(?:s|istic)|(?:^|_|hit|access|error|audit|activity)logs?(?:$|_)|attempt|session|token|reset|cart|basket|wish|contact|message|feedback|enquir|inquir|subscri|newsletter|mail|poll|vote|view|captcha|guest|lead|quer(?:y|ies)|testimonial|review|comment|rating|otp|verif|chat/i;
const PEOPLE = /user|member|customer|account|client|patient|student|login|regist|people|person|seller|vendor|voter|passenger/i;
// Only the people who run the site add to these.
const BY_STAFF = /product|item|categor|menu|doc|staff|employee|teacher|course|subject|admin|room|price|setting|config|department|class|fee|salar|grade|mark|result|stock|brand|notice|news|post|page|event|candidate|party|train|flight|bus|movie|slide|banner|gallery/i;
const ROLE_COLUMN = /\b(?:\w*role\w*|is_?admin|user_?type|user_?level|privilege\w*)\b/i;
// $user['role'], $role, $_SESSION['type'], $row['type'] == 'admin', "INSERT INTO users (name, role)", userdata('level').
// Not the role="button" of a page, nor the type of a file.
const ROLE_IN_CODE = /\[\s*['"](?:user_?)?role\w*['"]\s*\]|(?:_SESSION|\$\w*(?:user|admin|login|member|account|auth)\w*)\s*\[\s*['"](?:type|level)['"]\s*\]|\[\s*['"]user_?level['"]\s*\]|\[\s*['"](?:type|level)['"]\s*\]\s*[!=]==?\s*['"]\w*(?:admin|user|staff|customer|member|student|teacher|manager)|\$\w*role\b|\bis_?admin\b|\buser_?type\b|,\s*`?role`?\s*[,)]|`role`|userdata\(\s*['"]\w*(?:role|level|type)\w*['"]/i;
// CREATE TABLE users (…, level int(1) …), but not the text of a blog post in a copy of the database
const TABLE_OF_PEOPLE = /\bCREATE\s+TABLE\b[^;(]{0,80}(?:user|admin|account|member|staff|employee|login|person|people|customer|student|teacher|pengguna|usuario|utilisateur)\w*[`"\]\s]{0,4}\(([^;]{0,6000})/gi;
const ROLE_NAMED = /(?:^|[\s,(`"[])(?:\w*role\w*|is_?admin|(?:user_?)?(?:type|level)|privilege\w*)[`"\]]?\s+(?:var|int|enum|tiny|small|big|char|text|bool|bit|set|n?varchar)/i;
const ROLE_ADDED = /\binsert\s+into\s+[`"]?\w*(?:user|admin|account|member)\w*[`"]?\s*\([^)]{0,600}\b(?:\w*role\w*|is_?admin|user_?type|user_?level)\b/i;

/** Whether some accounts may do more than others. */
export const hasRoles = (project) => project.files.some((f) => (f.lang === 'php' && ROLE_IN_CODE.test(f.text))
  || (f.lang === 'sql' && ([...f.text.matchAll(TABLE_OF_PEOPLE)].some((m) => ROLE_NAMED.test(m[1])) || ROLE_ADDED.test(f.text))));

export const isSignUp = (code) => /\binsert\s+(?:ignore\s+)?into\b/i.test(code) && /pass|pwd/i.test(code);

// A change of { kind, table, code } that only the staff should make
export const isServing = (w) => (/^(?:insert|replace)$/.test(w.kind) ? BY_STAFF.test(w.table) || ROLE_COLUMN.test(w.code) : Boolean(w.table));

// Changes that a visitor without a login makes on purpose
export function isForAll({ kind, table, code }, isEntry, isAdminPage) {
  if (isSignUp(code)) return !isAdminPage && !ROLE_COLUMN.test(code);
  if (/^(?:insert|replace)$/.test(kind)) return FOR_ALL.test(table) || (isEntry && PEOPLE.test(table));
  if (kind === 'update' && isEntry && PEOPLE.test(table)) return true;
  // The link in a mail: WHERE reset_token = ?
  return /\bwhere\b[^;]{0,300}\b\w*(?:token|code|hash|otp|key|selector|secret|session)\w*[`"]?\s*=/i.test(code) || FOR_ALL.test(table) || /\b(?:last_?(?:login|seen|activity)|views?|hits?|attempts?|clicks?)[`"]?\s*=/i.test(code);
}
