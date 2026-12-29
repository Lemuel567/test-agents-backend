// Addresses that hand out the personal data of other people, although nobody has to log in for them.
import { singular } from '../project/tables.js';
import { namedTables, rowsGiven } from './given.js';
import { asksAdmin } from './words.js';

const PERSONAL = /^(?:(?:user|contact|customer|student|parent|guardian|home|primary|personal|billing|shipping)_?)?(?:e_?mail(?:_?(?:id|address))?|phone(?:_?(?:number|no|num))?|mobile(?:_?(?:number|no|num))?|contact_?(?:no|number|num)|telephone|whatsapp(?:_?number)?|address|street(?:_?address)?|birth_?(?:date|day)|date_?of_?birth|dob|ssn|national_?id|passport(?:_?(?:no|number))?|salary|password|password_?hash|hashed_?password)$/i;
// Tables about people who did not choose to be shown.
const PRIVATE = /^(?:app|auth|site|my|tbl)?(?:user|account|member|customer|client|student|pupil|employee|patient|voter|applicant|participant|guest|tenant|resident|subscriber|contact|order|booking|reservation|appointment|registration|application|enquiry|inquiry|message|feedback|lead|volunteer|parent|person|people|admin|visitor|attendee)(?:info|data|detail|profile|account)?$/;
// Their contact data may be there for everyone.
const FOR_EVERYBODY = /shop|store|restaurant|hotel|compan|business|branch|office|agenc|vendor|seller|doctor|faculty|professor|team|about|contact_?info|donor|directory|listing|setting|site_?info/i;

export function checkPeopleData(fn, { project, report }) {
  if (!fn.isOpen || fn.forAdmins || !fn.routes.some((r) => /^(?:GET|ALL)$/.test(r.method)) || FOR_EVERYBODY.test(fn.says)) return;
  const names = new Map([...namedTables(project)].map(([id, t]) => [t, id]));
  for (const rows of rowsGiven(fn, project)) {
    if (!rows.many || !PRIVATE.test(names.get(rows.table) ?? singular(rows.table.name))) continue;
    const fields = [...rows.table.fields].filter((f) => PERSONAL.test(f) && rows.has(f));
    if (!fields.length) continue;
    const isSure = fn.isPage || fn.routes.some((r) => r.reached !== false && !r.isDoubtful && !r.central);
    const route = fn.routes[0];
    return void report({ rule: 'people-data-open', file: fn.file.path, line: fn.lineAt(rows.index), certainty: isSure ? 'likely' : 'potential', note: `${route.method === 'ALL' ? '' : `${route.method} `}${route.path} gives out ${fields.slice(0, 4).map((f) => `"${f}"`).join(', ')} of ${rows.table.name}` });
  }
}

// --- Anyone can make an account, and then sees the data of everybody ---
// Tables about people who do not log in themselves: somebody else wrote them down.
const WRITTEN_DOWN = /^(?:tbl_?)?(?:student|pupil|patient|employee|worker|staff|customer|client|member|tenant|resident|guest|applicant|participant|voter|donor|parent|guardian|teacher|driver|passenger|beneficiar(?:y|ie)|contact|person|visitor|candidate|alumnus|alumni)(?:_?(?:detail|info|record|profile|list|data|master))?$/i;
const SENSITIVE = /^(?:(?:\w+_)?(?:phone|mobile|contact|telephone|whatsapp|cell)(?:_?(?:number|no|num))?|(?:home_|street_|permanent_|present_|current_)?address(?:_?line)?(?:_?\d)?|d_?o_?b|(?:date_?of_?birth|birth_?(?:date|day)?|birthdate)|national_?id\w*|n_?id(?:_?(?:no|number))?|aadh?aa?r\w*|passport\w*|ssn|cnic\w*|blood_?(?:group|type)|disease|diagnosis|symptoms|medical\w*|salary|guardian\w*|father\w*|mother\w*|parent_\w+|emergency\w*)$/i;
const HAS_OWNER = /^(?:user|owner|account|creator|created_?by|added_?by|author|login|company|organi[sz]ation|org|school|team|shop|agent|doctor|coach|landlord|manager)_?(?:id|uuid|_?by)?$|^created_?by$|^added_?by$/i;
const WAITS_FOR_YES = /approv|invit|is_?active\s*=\s*(?:False|false|0)|["']pending["']|\bpending\b|activat|whitelist|allowed_?(?:emails?|domains?)/i;
const OWN_ONLY = /\$_SESSION|current_?user|\breq(?:uest)?\.(?:user|session|auth)|\bsession\b|\bg\.user|auth\(\)|Auth::|\bowner|\buser_?id\b/i;

/** signUp: where people make an account, or null. Tells once per table where its people are shown. */
export function checkOpenSignUp(fns, { project, report }, signUp) {
  const file = signUp && project.byPath.get(signUp.file);
  if (!file || WAITS_FOR_YES.test(file.text)) return;
  const tables = [...namedTables(project)].filter(([id, t]) => WRITTEN_DOWN.test(id) && ![...t.fields].some((f) => /passw|pwd|^pass$/i.test(f) || HAS_OWNER.test(f)) && [...t.fields].some((f) => SENSITIVE.test(f)));
  for (const [id, table] of tables) {
    const places = fns.flatMap((fn) => {
      if (!fn.routes.length || fn.isOpen || fn.forAdmins || asksAdmin(fn.text) || fn.routes.every((r) => r.handler?.role || r.guards.some((g) => /admin|role|staff|permission|can\(/i.test(g)))) return [];
      return shownIn(fn, id, table);
    });
    if (!places.length) continue;
    const { fn, index, fields } = places[0];
    report({
      rule: 'open-sign-up-sees-all', file: fn.file.path, line: fn.lineAt(index), certainty: 'likely',
      note: `${fields.slice(0, 3).map((f) => `"${f}"`).join(', ')} of all ${table.name}${places.length > 1 ? `, here and in ${places.length - 1} more ${places.length > 2 ? 'places' : 'place'}` : ''}. ${signUp.note}`,
    });
  }
}

// Where a function reads this table without asking whose data it is: SELECT * FROM students, Student.query.all(), Patient.find()
function shownIn(fn, id, table) {
  const sensitive = [...table.fields].filter((f) => SENSITIVE.test(f));
  const names = [...new Set([table.name, ...table.tables.map((t) => t.name), id])].map((n) => n.replace(/\W/g, '')).filter(Boolean).join('|');
  for (const m of fn.text.matchAll(new RegExp(`\\bselect\\s+([^;"']{1,600}?)\\s+from\\s+[\`"[]?(?:${names})\\b([^;"']{0,300})`, 'gi'))) {
    if (OWN_ONLY.test(`${m[2]} ${fn.text.slice(m.index + m[0].length, m.index + m[0].length + 160).split('\n')[0]}`) || /\bcount\s*\(/i.test(m[1])) continue;
    const fields = /\*/.test(m[1]) ? sensitive.filter((f) => !fn.isPage || new RegExp(`["'>]${f}\\b`).test(fn.file.text)) : sensitive.filter((f) => new RegExp(`\\b${f}\\b`, 'i').test(m[1]));
    if (fields.length) return [{ fn, index: m.index, fields }];
  }
  const all = new RegExp(`\\b(?:${names})(?:s|Model|_model)?(?:\\.objects\\.(?:all|filter|get|order_by)|\\.query\\.(?:all|order_by|get|paginate|filter\\w*)|\\.(?:find|findAll|findMany|findById|findByPk|find_one|aggregate)|::(?:all|get|paginate|orderBy|latest|find|findOrFail|with|query))\\s*\\(([^;\\n]{0,200})`, 'i').exec(fn.text);
  return all && !OWN_ONLY.test(all[1]) && !/count\(\)|\.count\b/.test(all[1]) && /render|json|send|return|view\(/i.test(fn.text) ? [{ fn, index: all.index, fields: sensitive }] : [];
}
