// People have roles, such as student and teacher, but the server never looks at them: a login is enough for everything.
import { sideOf } from '../js/side.js';
import { spacedPath } from '../project/logins.js';
import { tablesIn } from '../project/tables.js';

const PEOPLE = /^(?:app|auth|site|shop|my|tbl|custom)?_?(?:user|account|member|person|employee|login)s?_?(?:account|model|data|info|profile)?$/i;
const FIELD = '(?:role|roles|user_?(?:role|type|level)|is_?(?:admin|administrator|staff|super_?user|super_?admin|teacher|instructor|moderator|manager|librarian)|account_?type|access_?level)';
const IS_ROLE = new RegExp(`^${FIELD}$`, 'i');
// Somewhere the role decides about something.
const ASKS = new RegExp([
  String.raw`\b${FIELD}\b["'\])]*\s*(?:!==?|===?|<>|<=?|>=?|\bin\b|\bnot\s+in\b|\bis\b)`,
  String.raw`(?:!==?|===?)\s*[\w.$>\-\[\]"']*\b${FIELD}\b`,
  String.raw`(?:includes|indexOf|in_array|has|contains|some|every|array_intersect|equals|get)\s*\(\s*[^()]{0,80}\b${FIELD}\b`,
  String.raw`\b${FIELD}\b["'\])]*\??\.(?:includes|some|equals|contains|has|indexOf|startsWith|is)\b`,
  String.raw`(?:\bif\b|\bunless\b|\belif\b|&&|\|\||!|\?|\band\b|\bor\b|\bnot\b)\s*\(*\s*!?[\w.$>\-\[\]"'?]*\bis_?(?:admin|administrator|staff|super_?user|super_?admin|teacher|instructor|moderator|manager|librarian)\b`,
  String.raw`\bswitch\s*\([^()]*\b${FIELD}\b|\bmatch\s+[\w.]*\b${FIELD}\b`,
  String.raw`\bwhere\b[^;"']{0,120}\b${FIELD}\s*=`,
  String.raw`\b(?:has_?(?:any_?)?role\w*|has_?perm\w*|require_?role\w*|role_?required|allow\w*_?roles?|check_?role\w*|verify_?(?:role|admin)\w*|restrict_?to|is_?admin_?(?:user|required)?\s*\(|admin_?(?:only|required|auth|middleware)|only_?admins?|IsAdminUser|PermissionRequired\w*|user_passes_test|staff_member_required|authorize\w*|PreAuthorize|RolesAllowed|IsInRole|Gate::|RoleGuard|policies)\b`,
  String.raw`["'](?:role|roles|can|admin)(?::[\w,|-]+)?["']\s*[,\])]`,
].join('|'), 'i');

// What staff look after, and what everybody may do with an account of their own
const MANAGED = /\b(?:quiz(?:zes)?|questions?|exams?|tests?|topics?|subjects?|courses?|class(?:es)?|lessons?|lectures?|products?|categor(?:y|ies)|brands?|coupons?|stock|inventory|rooms?|hostels?|students?|teachers?|employees?|staff|patients?|doctors?|departments?|books?|candidates?|elections?|notices?|announcements?|results?|grades?|marks?|fees?|salar(?:y|ies)|attendance|settings?|users?|menus?|foods?|movies?|vehicles?|medicines?|suppliers?)\b/i;
const OWN = /\b(?:me|my|own|profile|cart|wish\s?list|favou?rites?|likes?|comments?|reviews?|submit|submissions?|attempts?|answers?|votes?|bookings?|orders?|checkout|pay(?:ments?)?|password|logout|login|log|sign|register|messages?|chats?|follow\w*|enrol\w*|borrow\w*|rent\w*|avatar|account|token|refresh|start|take|save|join)\b/i;

export function checkRoleUse({ project, report }) {
  const place = roleField(project);
  if (!place) return;
  const server = project.files.filter((f) => f.isCode && !f.isTest && !f.isExample && !isInBrowser(f, project));
  if (server.some((f) => ASKS.test(f.path === place.file ? withoutTable(f, place) : f.text))) return;
  const open = (project.routes ?? []).filter((r) => {
    if (r.forAdmins || r.handler?.role || !(r.guards.length || r.handler?.auth || r.central)) return false;
    if (!(/^(?:POST|PUT|PATCH|DELETE)$/.test(r.method) || (r.isPage && r.handler?.writes))) return false;
    const words = spacedPath(r.path).replace(/[-_/:<>{}.]+/g, ' ').replace(/([a-z])(quiz|question|exam|course|product|student|room|book|user|category|topic|subject)/gi, '$1 $2');
    return MANAGED.test(words) && !OWN.test(words);
  });
  if (!open.length) return;
  report({
    rule: 'role-never-asked', file: place.file, line: place.line, certainty: 'likely',
    note: `"${place.name}" is kept for everyone, but no code on the server asks for it. ${open[0].method === 'ALL' ? '' : `${open[0].method} `}${open[0].path}${open.length > 1 ? ` and ${open.length - 1} more ${open.length > 2 ? 'addresses need' : 'address needs'}` : ' needs'} only a login`,
  });
}

// Next.js and others also run pages on the server, and those may ask.
const isInBrowser = (file, project) => /^(?:vue|svelte|html)$/.test(file.lang) || (/^(?:javascript|typescript)$/.test(file.lang)
  && (sideOf(file, project) === 'browser' || (/\.[jt]sx$/.test(file.path) && !project.hasPackage('next', '@remix-run/node', 'react-router', '@tanstack/react-start'))));

// The part of a file that describes the table says which roles there are. That is no question.
const withoutTable = (file, { from, to }) => [...file.lines.slice(0, from - 1), ...file.lines.slice(to)].join('\n');

function roleField(project) {
  for (const t of tablesIn(project)) {
    if (!PEOPLE.test(t.name)) continue;
    const columns = [...t.columns.values()];
    const role = columns.find((c) => IS_ROLE.test(c.name));
    if (!role || !columns.some((c) => /pass|pwd|hash/i.test(c.name))) continue;
    const line = role.line ?? t.line;
    return { file: t.file, line, name: role.name, from: t.line, to: t.line + (t.code?.split('\n').length ?? 30) };
  }
  return null;
}
