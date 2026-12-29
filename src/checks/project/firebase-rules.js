// The rules of Firebase databases: open to everybody, or to everybody who has made an account.
import { closing, replaceComments } from '../text/reading.js';

const V = 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N';
const ALL = {
  title: 'Every signed-in user can change the data of all others', severity: 'high', cvss: V, cwe: 'CWE-639',
  why: 'The rules only ask whether somebody is signed in, not who it is. Anybody who makes an account can change or delete what belongs to other people, without using your app at all.',
  fix: 'Compare the person who asks with the owner of the record, for reading, changing and deleting. What only staff may change needs a mark for staff that users cannot set themselves.',
  example: 'match /posts/{id} {\n  allow read: if request.auth != null;\n  allow create: if request.auth.uid == request.resource.data.author;\n  allow update, delete: if request.auth.uid == resource.data.author;\n}',
};
const READ = {
  title: 'Every signed-in user can read the private data of all others', severity: 'medium', cvss: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N', cwe: 'CWE-639',
  why: 'The rules only ask whether somebody is signed in. Anybody who makes an account can load the whole list, with email addresses and everything else that stands in the records.',
  fix: 'Only let people read their own record. Keep what others may see, such as a name and a picture, in a collection of its own.',
  example: 'match /users/{id} {\n  allow read: if request.auth.uid == id;\n}',
};
const PRIVATE = /^(?:users?|profiles?|accounts?|customers?|clients?|members?|students?|patients?|employees?|orders?|payments?|invoices?|bookings?|reservations?|addresses|messages?|chats?|conversations?|notifications?|documents?|contacts?|appointments?|health\w*|medical\w*|private\w*)$/i;

export function readFirebaseRules(file, project, report) {
  const text = replaceComments(file.text, /\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
  const hit = (index, note, more) => report({ rule: 'firebase-open-rules', file: file.path, line: file.lineAt(index), certainty: 'confirmed', note, ...more });
  for (const m of text.matchAll(/\ballow\s+([\w,\s]{1,200}?)(?::\s*if\s+true\s*)?;/g)) if (/read|write|create|update|delete|get|list/.test(m[1])) hit(m.index, `Everyone may ${m[1].trim().replace(/\s+/g, ' ')}`);
  for (const m of text.matchAll(/request\.time\s*<\s*timestamp\.date\((\d{4}),\s*(\d+),\s*(\d+)\)/g)) {
    if (new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) > new Date()) hit(m.index, `Test mode: open to everyone until ${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
  }
  if (file.name.endsWith('.json')) return readRealtime(text, hit);

  // function isSignedIn() { return request.auth != null; }
  const signedIn = [...text.matchAll(/\bfunction\s+(\w+)\s*\(\s*\)\s*\{\s*return\s+([^;{}]{1,200});?\s*\}/g)].filter((m) => ONLY_SIGNED_IN.test(m[2].trim())).map((m) => m[1]);
  const isLoose = (condition) => ONLY_SIGNED_IN.test(condition) || signedIn.some((name) => condition.replace(/\s/g, '') === `${name}()`);
  const places = [];
  for (const m of text.matchAll(/\bmatch\s+(\/[^\s{]*(?:\{[^{}]*\}[^\s{]*)*)\s*\{/g)) places.push({ path: m[1], from: m.index, to: closing(text, m.index + m[0].length - 1) });
  for (const m of text.matchAll(/\ballow\s+([\w,\s]{1,200}?)\s*:\s*if\s+([^;{}]{1,600});/g)) {
    if (!isLoose(m[2].trim())) continue;
    const place = places.filter((p) => p.from < m.index && (p.to < 0 || p.to > m.index)).at(-1);
    if (!place || /\/(?:b|o)\/?$/.test(place.path)) continue;
    const does = m[1].split(',').map((w) => w.trim());
    const name = [...place.path.matchAll(/\/(\w+)(?=\/|$)/g)].map((x) => x[1]).at(-1);
    const isAll = /=\*\*\}/.test(place.path) && !name;
    const where = isAll ? 'everything in the database' : `"${name ?? place.path}"`;
    if (does.some((w) => /^(?:write|update|delete)$/.test(w))) hit(m.index, `Everybody who is signed in may ${does.includes('write') ? 'change and delete' : does.filter((w) => /update|delete/.test(w)).join(' and ')} ${where}`, ALL);
    else if (does.some((w) => /^(?:read|list)$/.test(w)) && (isAll || PRIVATE.test(name ?? ''))) {
      // The rules say themselves which fields a record can have: keys().hasOnly(['uid', 'name', 'photo'])
      const only = /\bhasOnly\(\s*\[([^\]]*)\]/.exec(text.slice(place.from, place.to < 0 ? undefined : place.to))?.[1];
      if (only && !PERSONAL.test(only)) continue;
      const field = isAll || !PEOPLE.test(name) ? '' : writtenInto(project, name);
      hit(m.index, `Everybody who is signed in may read ${where}${field ? `, also "${field}"` : ''}`, { ...READ, certainty: isAll || field || !PEOPLE.test(name) ? 'likely' : 'potential' });
    }
  }
}
const PEOPLE = /^(?:users?|profiles?|members?)$/i;
const PERSONAL = /e-?mail|correo|phone|telefon|mobile|address|birth|\bdob\b|gender|salary|passport|token|password|location/i;
// setDoc(doc(db, 'users', id), { email, … })
function writtenInto(project, name) {
  for (const f of project.files) {
    if (!f.isCode || f.isTest || !f.text.includes(name)) continue;
    for (const m of f.text.matchAll(new RegExp(`(["'\`])${name}\\1`, 'g'))) {
      const near = /^[^{}]{0,200}\{([^{}]{0,800})/.exec(f.text.slice(m.index, m.index + 1200))?.[1];
      const field = near && new RegExp(`\\b\\w*(?:${PERSONAL.source})\\w*`, 'i').exec(near)?.[0];
      if (field) return field;
    }
  }
  return '';
}
const ONLY_SIGNED_IN = /^\(?\s*(?:request\.auth(?:\.uid)?\s*!=\s*null|null\s*!=\s*request\.auth(?:\.uid)?)\s*\)?$/;

// { "rules": { "posts": { ".write": "auth != null" } } }
function readRealtime(text, hit) {
  for (const m of text.matchAll(/"\.(read|write)"\s*:\s*"?true"?/g)) hit(m.index, `Everyone can ${m[1]}`);
  for (const m of text.matchAll(/"\.(read|write)"\s*:\s*"\s*auth(?:\.uid)?\s*!==?\s*null\s*"/g)) {
    const before = text.slice(0, m.index);
    const name = /"([^"$.][^"]*)"\s*:\s*\{[^{}]*$/.exec(before)?.[1];
    const isTop = !name || name === 'rules';
    if (m[1] === 'write') hit(m.index, `Everybody who is signed in may change and delete ${isTop ? 'everything in the database' : `"${name}"`}`, ALL);
    else if (isTop || PRIVATE.test(name)) hit(m.index, `Everybody who is signed in may read ${isTop ? 'everything in the database' : `"${name}"`}`, { ...READ, certainty: 'likely' });
  }
}
