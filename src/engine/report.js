// Turns single hits into findings, scores each field and builds the report.
import { FIELDS } from './fields.js';
import { cvssScore } from './cvss.js';
import { applyLessons, isOut } from './learn.js';
import { maskFor, maskSecrets } from './mask.js';
import { exampleFor } from '../rules/examples.js';
import { owaspFor, RULES } from '../rules/index.js';
import { combine } from './together.js';
import { tryoutsFor } from './tryouts.js';

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
const CERTAINTIES = ['confirmed', 'likely', 'potential'];
const WEIGHT = { critical: 0.45, high: 0.25, medium: 0.1, low: 0.03, info: 0 };
const TRUST = { confirmed: 1, likely: 0.8, potential: 0.35 };
// The best score that a field or a whole app can still get with such a flaw.
const AT_MOST = { critical: 39, high: 69, unfinished: 59, medium: 89 };
// What visitors see well enough for a score. How an app treats logins, data and mistakes is decided in its code.
const SEEN_FROM_OUTSIDE = new Set(['completeness', 'performance', 'accessibility', 'web']);
const ONLY_OUTSIDE = 'Only the outside was checked, so there is no score. Hand in the code too.';
// Parts of an app that are not finished: [how much one of them counts, one, several]
const UNFINISHED = {
  'template-page': [5, 'page still shows the start page of a template', 'pages still show the start page of a template'],
  'dead-form': [5, 'form goes nowhere', 'forms go nowhere'],
  'fake-success': [5, 'part says that it worked, but does nothing', 'parts say that they worked, but do nothing'],
  'open-sign-in': [5, 'sign-in accepts every password', 'sign-ins accept every password'],
  'empty-page': [2, 'page is empty', 'pages are empty'],
  'dead-button': [1, 'button does nothing', 'buttons do nothing'],
  'dead-link': [1, 'link leads nowhere', 'links lead nowhere'],
  'broken-link': [1, 'link leads to a missing page', 'links lead to missing pages'],
  'looks-clickable': [1, 'part only looks clickable', 'parts only look clickable'],
  'field-not-sent': [1, 'field is never sent', 'fields are never sent'],
  'placeholder-text': [1, 'place has filler text', 'places have filler text'],
};
const MAX_PLACES = 50;
const WITH_CODE = 12;
const WITH_CODE_BUILT = 30; // In a packed script, the code itself is the only way to find a place again.

const byList = (list, key) => (a, b) => list.indexOf(a[key]) - list.indexOf(b[key]);

// outside: what a live site hands to its visitors, as a project of its own
export function buildFindings(hits, project, lessons = [], outside = null) {
  const homeOf = (hit) => (hit.check === 'site-code' || hit.isOutside ? outside : project);
  const groups = new Map();
  for (const hit of hits) {
    const key = hit.group ? `${hit.rule}#${hit.group}` : hit.rule;
    (groups.get(key) ?? groups.set(key, []).get(key)).push(hit);
  }
  const findings = applyLessons([...groups].map(([key, list]) => {
    const rule = RULES[list[0].rule];
    const own = list.find((h) => h.title) ?? {};
    // Files come before pages, because the file is what gets changed.
    list.sort((a, b) => byList(CERTAINTIES, 'certainty')(a, b) || Number(!a.file) - Number(!b.file) || (a.file ?? a.url ?? '').localeCompare(b.file ?? b.url ?? '') || (a.line ?? 0) - (b.line ?? 0));
    const vector = own.cvss !== undefined ? own.cvss : own.severity ? null : rule.cvss ?? null;
    return {
      key, rule: list[0].rule, check: list[0].check, field: rule.field, severity: own.severity ?? rule.severity, certainty: list[0].certainty,
      title: maskSecrets(own.title ?? rule.title), why: own.why ?? rule.why, fix: own.fix ?? rule.fix, example: own.example ?? list[0].example ?? (own.fix ? null : exampleFor({ ...list[0], rule: list[0].like ?? list[0].rule }, homeOf(list[0]))),
      cwe: rule.cwe ?? null, owasp: rule.cwe ? owaspFor(rule.cwe) : null, wcag: rule.wcag ?? null,
      cvss: vector ? { vector, score: own.score ?? cvssScore(vector) } : null,
      links: own.links ?? [], total: list.length, atMost: list.find((h) => h.atMost)?.atMost ?? rule.atMost ?? null,
      places: list.slice(0, MAX_PLACES).map((h, i) => placeOf(h, homeOf(h), i < (homeOf(h)?.fileAt(h.file)?.isBuilt ? WITH_CODE_BUILT : WITH_CODE))),
    };
  }), lessons);
  // Flaws in the app itself come before problems in packages of the same severity.
  const inPackages = (f) => Number(f.field === 'dependencies');
  findings.sort((a, b) => byList(SEVERITIES, 'severity')(a, b) || inPackages(a) - inPackages(b) || byList(CERTAINTIES, 'certainty')(a, b) || b.total - a.total || a.title.localeCompare(b.title));
  return findings.map((f, i) => ({ id: `SENTINEL-${String(i + 1).padStart(3, '0')}`, ...f }));
}

function placeOf(hit, project, withCode) {
  const file = hit.file ? project?.fileAt(hit.file) : null;
  const place = { certainty: hit.certainty };
  // What a site hands out has an address instead of a file, and no lines that people could find again when a tool packed it.
  const isChanged = Boolean(file?.isBuilt || file?.isPacked);
  if (hit.file && !file?.url) place.file = hit.file;
  if (hit.url) place.url = hit.url;
  if (hit.line && !isChanged) place.line = file ? file.shownLine(hit.line) : hit.line;
  if (hit.note) place.note = maskSecrets(hit.note, hit.secrets);
  if (hit.element) place.element = maskSecrets(hit.element, hit.secrets);
  if (hit.second) place.second = hit.second;
  if (withCode && file && hit.line > 0 && !/^(keys|lock)$/.test(file.lang) && !/(^|\/)(package-lock|npm-shrinkwrap)\.json$|pnpm-lock\.yaml$/.test(file.path)) {
    const from = Math.max(1, hit.line - 1);
    // Mask the lines as one text first, so that a secret spread over lines is hidden too. A secret that is cut in half would not be recognised.
    // The lines above them help as well: "How to log in" says what the names and words below it are.
    const above = Math.min(4, from - 1);
    const secrets = [...(hit.secrets ?? []), ...project.hiddenNear(hit.file, hit.line)];
    const shown = maskFor(file.lang)(file.lines.slice(from - 1 - above, hit.line + 1).map((l) => l.slice(0, 2000)).join('\n'), secrets).split('\n').slice(above);
    const lines = shown.map((l) => (l.length > 220 ? `${l.slice(0, 220)}…` : l));
    if (!(file.isPacked && lines.some((l) => l.length > 200))) place.code = { from: isChanged ? 1 : place.line - (hit.line - from), lines };
  }
  return place;
}

function scoreOf(findings) {
  let score = 1;
  let most = 100;
  for (const f of findings) {
    const spread = 1 + Math.min(0.5, Math.log10(Math.max(1, f.total)) * 0.25);
    score *= 1 - Math.min(0.9, WEIGHT[f.severity] * TRUST[f.certainty] * spread);
    if (f.certainty !== 'potential') most = Math.min(most, AT_MOST[f.severity] ?? 100, f.atMost ?? 100);
  }
  return Math.min(most, Math.round(score * 100));
}

const isOutside = (app) => Boolean(app?.site) && !app.files;
const listOf = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(''));

// "2 forms go nowhere, 12 buttons do nothing and 3 pages are empty", or null when only a few small parts are open.
function whatIsOpen(findings, files) {
  const open = findings.filter((f) => UNFINISHED[f.rule]).map((f) => ({ ...f, all: UNFINISHED[f.rule][0] * f.total }));
  if (open.reduce((n, f) => n + f.all, 0) < Math.max(4, files / 50) && !open.some((f) => f.severity === 'high')) return null;
  return listOf(open.sort((a, b) => b.all - a.all).slice(0, 3).map((f) => `${f.total} ${UNFINISHED[f.rule][f.total === 1 ? 1 : 2]}`));
}

// The titles say what was found, and never that an app is fine: SENTINEL does not find everything.
function verdictOf(findings, fields, app) {
  const sure = findings.filter((f) => f.certainty !== 'potential');
  const open = whatIsOpen(sure, app?.files ?? 0);
  const count = (severity) => sure.filter((f) => f.severity === severity && !(open && UNFINISHED[f.rule])).length;
  const [critical, high, medium] = [count('critical'), count('high'), count('medium')];
  const checked = fields.filter((f) => f.score !== null);
  const total = checked.reduce((n, f) => n + f.weight, 0);
  const score = total ? Math.round(checked.reduce((n, f) => n + f.score * f.weight, 0) / total) : null;
  const say = (n, word) => `${n} ${word} ${n === 1 ? 'flaw' : 'flaws'}`;
  const unsure = findings.length - sure.length;
  const byHand = unsure ? ` ${unsure} more ${unsure === 1 ? 'needs' : 'need'} a check by hand.` : '';
  const outside = isOutside(app);
  // Each further flaw of the worst kind costs a few points more, down to where the next kind begins.
  // Finding a worse flaw in an unfinished app never makes its score better.
  const ofUnfinished = open ? Math.max(40, AT_MOST.unfinished - medium - 3 * high) : 100;
  const atMost = (most, n, step, least) => (outside || score === null ? null : Math.min(score, ofUnfinished, Math.max(least, most - step * (n - 1))));
  const more = `${byHand}${outside ? ` ${ONLY_OUTSIDE}` : ''}`;
  const alsoOpen = open ? ` The app is not finished either: ${open}.` : '';
  if (critical) return { level: 'stop', score: atMost(AT_MOST.critical, critical, 5, 5), title: 'Not safe to use yet', text: `${say(critical, 'critical')}${high ? ` and ${say(high, 'high-risk')}` : ''} found. Fix ${critical === 1 ? 'the critical one' : 'the critical ones'} before anyone uses this app.${alsoOpen}${more}` };
  if (high) return { level: 'fix', score: atMost(AT_MOST.high, high, 3, 40), title: 'Fix the high-risk flaws first', text: `${say(high, 'high-risk')}${medium ? ` and ${say(medium, 'medium')}` : ''} found. Start at the top of the list.${alsoOpen}${more}` };
  if (open) return { level: 'unfinished', score: atMost(AT_MOST.unfinished, 1, 1, 40), title: 'Not finished yet', text: `${open}. Finish these parts or take them out before you show the app to people.${medium ? ` ${say(medium, 'medium')} of other kinds ${medium === 1 ? 'is' : 'are'} worth fixing as well.` : ''}${more}` };
  if (outside && fields.some((f) => f.status !== 'not-checked')) return { level: 'outside', score: null, title: 'Only the outside was checked', text: `SENTINEL found ${findings.length ? `${findings.length} ${findings.length === 1 ? 'kind of flaw' : 'kinds of flaws'}` : 'nothing'} in what visitors can see. Most flaws are in the code behind it: who may see whose data, how passwords are kept, what happens when something goes wrong. Hand in the code too to have that checked.` };
  if (score === null) return { level: 'unknown', score: null, title: 'Nothing could be checked', text: 'See the notes for the reason.' };
  // Finding little is no good sign when most of the app was not read.
  const security = fields.find((f) => f.id === 'security');
  if (security?.score === null) return { level: 'unknown', score: null, title: 'Too little could be checked', text: `${security.why ?? 'See the notes for the reason.'}${findings.length ? ` ${findings.length} ${findings.length === 1 ? 'thing was' : 'things were'} found in the rest.` : ''}` };
  if (medium) return { level: 'improve', score: atMost(AT_MOST.medium, medium, 2, 70), title: 'Some flaws to fix', text: `${say(medium, 'medium')} found. No high-risk flaw was found, which does not prove that there is none.${byHand}` };
  if (findings.length) return { level: 'good', score, title: 'No serious flaws found', text: 'Only small things were found, or things to check by hand. SENTINEL cannot see every flaw, so try the app yourself as well.' };
  return { level: 'good', score, title: 'No flaws found', text: 'Nothing was found in what could be checked. That does not prove there are none.' };
}

// Older reports named the shape that an app is in. In the list, they get the words of today.
const OLD_TITLES = { 'In good shape': 'No serious flaws found', 'In fair shape, with things to improve': 'Some flaws to fix' };
export function inTodaysWords(summary) {
  const title = OLD_TITLES[summary?.verdict?.title];
  if (!title) return summary;
  const isOnlySite = summary.site && !summary.files;
  return { ...summary, verdict: { ...summary.verdict, ...(isOnlySite ? { level: 'outside', score: null, title: 'Only the outside was checked' } : { title }) } };
}

const countBySeverity = (findings) => Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length]));

// Works out the scores and the verdict from what someone said about the findings, as { key: right, wrong or fine }.
// What is wrong or fine does not count. What is right counts fully, also when SENTINEL was not sure.
export function judge(report, answers = {}) {
  const hidden = report.findings.filter((f) => isOut(answers[f.key])).map((f) => f.key);
  const findings = report.findings.filter((f) => !isOut(answers[f.key])).map((f) => (answers[f.key] === 'right' ? { ...f, certainty: 'confirmed' } : f));
  const outside = isOutside(report.app);
  const fields = report.fields.map((field) => {
    const own = findings.filter((f) => f.field === field.id);
    const isHalfSeen = outside && !SEEN_FROM_OUTSIDE.has(field.id) && field.status !== 'not-checked';
    return { ...field, ...(isHalfSeen && { status: 'partial', why: field.why ?? ONLY_OUTSIDE }), score: field.isScored && !isHalfSeen ? scoreOf(own) : null, counts: countBySeverity(own), total: own.length };
  });
  return { ...report, fields, counts: countBySeverity(findings), verdict: verdictOf(findings, fields, report.app), together: combine(findings), hidden, answers };
}

// What is different from an earlier report about the same app.
export function compareReports(before, findings, runs) {
  if (!before?.findings) return null;
  const ran = new Set(runs.filter((r) => r.status === 'checked' || r.status === 'not-applicable').map((r) => r.id));
  const now = new Map(findings.map((f) => [f.key, f]));
  const old = new Map(before.findings.map((f) => [f.key, f]));
  const brief = (f) => ({ id: f.id, title: f.title, severity: f.severity, field: f.field, total: f.total });
  return {
    fixed: before.findings.filter((f) => !now.has(f.key) && ran.has(f.check)).map(brief),
    added: findings.filter((f) => !old.has(f.key)).map(brief),
    remaining: findings.filter((f) => old.has(f.key)).map((f) => ({ ...brief(f), before: old.get(f.key).total })),
    unknown: before.findings.filter((f) => !now.has(f.key) && !ran.has(f.check)).map(brief),
    scoreBefore: before.verdict?.score ?? null,
  };
}

// lessons: what people's answers about other apps taught SENTINEL
export function buildReport({ name, project = null, site = null, hits, runs, notes = [], startedAt, previous = null, lessons = [] }) {
  const outside = site?.outside ?? null;
  const findings = buildFindings(hits, project, lessons, outside?.project ?? null);
  const learned = findings.filter((f) => f.learned).length;
  const fields = FIELDS.map((field) => {
    const about = runs.filter((r) => r.fields.includes(field.id));
    const did = about.filter((r) => r.status === 'checked' || r.status === 'partial');
    const failed = about.filter((r) => (r.status === 'failed' || r.status === 'partial') && (r.where?.includes(field.id) ?? true));
    const whys = [...new Set(failed.map((r) => r.why).filter(Boolean))];
    const nothing = project ? 'Nothing in this app could be checked for this.' : 'Only the live site was given. Send the code too to have this checked.';
    return {
      id: field.id, name: field.name, question: field.question, weight: field.weight, limits: field.limits,
      status: did.length ? (failed.length ? 'partial' : 'checked') : 'not-checked',
      why: did.length ? whys.join(' ') || null : whys[0] ?? (project ? about.map((r) => r.why).find(Boolean) : null) ?? nothing,
      // Without its most important check, a field gets no score. A good score would be misleading.
      isScored: did.some((r) => !r.isExtra) && !about.some((r) => r.isEssential && r.status === 'failed'),
    };
  });
  return judge({
    version: 1,
    app: {
      name,
      origin: project?.origin ?? null, files: project?.files.length ?? 0, lines: project ? project.languageStats().reduce((n, l) => n + l.lines, 0) : 0,
      languages: project?.languageStats().slice(0, 8) ?? [], frameworks: project ? frameworksOf(project) : [],
      leftOut: project ? { folders: project.skippedFolders.slice(0, 20), files: project.skippedFiles.slice(0, 30), moreFiles: Math.max(0, project.skippedFiles.length - 30) } : null,
      site: site ? { url: site.url, pages: site.pages.map((p) => p.url), pictures: site.pictures, read: outside ? { scripts: outside.scripts, styles: outside.styles, sources: outside.sources, lines: outside.project.files.reduce((n, f) => n + f.lines.length, 0), requests: site.visitor.count } : null } : null,
    },
    fields, findings,
    endpoints: (project?.endpoints ?? []).slice(0, 400), endpointsTotal: project?.endpoints?.length ?? 0,
    tryouts: tryoutsFor(project, site),
    coverage: runs.map(({ id, surface, fields: f, status, why }) => ({ id, surface, fields: f, status, why })),
    notes: [...new Set([...notes, ...(learned ? [`SENTINEL learned from people's answers. That changed how sure it is about ${learned} ${learned === 1 ? 'finding' : 'findings'} here. Each of them says so.`] : [])])], startedAt: startedAt ?? null, finishedAt: new Date().toISOString(),
    comparison: compareReports(previous, findings, runs),
  });
}

const FRAMEWORKS = [
  ['next', 'Next.js'], ['nuxt', 'Nuxt'], ['@nestjs/core', 'NestJS'], ['express', 'Express'], ['fastify', 'Fastify'], ['koa', 'Koa'], ['hono', 'Hono'], ['react-native', 'React Native'], ['expo', 'Expo'],
  ['react', 'React'], ['vue', 'Vue'], ['svelte', 'Svelte'], ['@angular/core', 'Angular'], ['astro', 'Astro'], ['electron', 'Electron'], ['tailwindcss', 'Tailwind CSS'], ['bootstrap', 'Bootstrap'], ['jquery', 'jQuery'],
  ['mongoose', 'MongoDB'], ['mongodb', 'MongoDB'], ['@prisma/client', 'Prisma'], ['sequelize', 'Sequelize'], ['pg', 'PostgreSQL'], ['mysql2', 'MySQL'], ['mysql', 'MySQL'], ['@supabase/supabase-js', 'Supabase'], ['firebase', 'Firebase'], ['socket.io', 'Socket.IO'], ['graphql', 'GraphQL'], ['stripe', 'Stripe'],
  ['openai', 'OpenAI'], ['@anthropic-ai/sdk', 'Claude API'], ['@google/generative-ai', 'Gemini API'], ['@google/genai', 'Gemini API'], ['ai', 'AI SDK'], ['langchain', 'LangChain'], ['@langchain/core', 'LangChain'],
];

function frameworksOf(project) {
  const found = FRAMEWORKS.filter(([name]) => project.hasPackage(name)).map(([, label]) => label);
  // Each name is only looked for in the code of its own language.
  const add = (lang, re, label) => project.files.some((f) => lang.test(f.lang) && !f.isTest && re.test(f.text)) && found.push(label);
  add(/^python$/, /^[ \t]*(from|import)\s+django\b/m, 'Django');
  add(/^python$/, /^[ \t]*(from|import)\s+flask\b/m, 'Flask');
  add(/^python$/, /^[ \t]*(from|import)\s+fastapi\b/m, 'FastAPI');
  add(/^php$/, /\bIlluminate\\/, 'Laravel');
  add(/^php$/, /\bSymfony\\/, 'Symfony');
  add(/^(java|kotlin|scala)$/, /org\.springframework/, 'Spring');
  add(/^csharp$/, /Microsoft\.AspNetCore/, 'ASP.NET Core');
  if (project.all.some((f) => /ActionController|Rails\.application/.test(f.lang === 'ruby' ? f.text : ''))) found.push('Rails');
  if (project.all.some((f) => f.name === 'pubspec.yaml' && /flutter:/.test(f.text))) found.push('Flutter');
  if (project.all.some((f) => f.name === 'AndroidManifest.xml')) found.push('Android');
  if (project.all.some((f) => /(^|[/-])Info\.plist$/.test(f.path) && /LSRequiresIPhoneOS|UILaunch/.test(f.text))) found.push('iPhone');
  add(/^python$/, /^[ \t]*(from|import)\s+(openai|anthropic|langchain\w*|llama_index|transformers|google\.generativeai)\b/m, 'AI model');
  if (project.all.some((f) => f.lang === 'terraform')) found.push('Terraform');
  return [...new Set(found)];
}
