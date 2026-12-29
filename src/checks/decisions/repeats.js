// A quiz that can be handed in as often as somebody likes, while the ranking adds up every result. And points that come again with each click on "Done".
import { singular, tablesIn } from '../project/tables.js';
import { brief, closing } from '../text/reading.js';
import { looksFor, savesInto } from './exams.js';
import { asksAdmin } from './words.js';

const POINTS = /^(?:total|quiz|exam|test|final|earned|obtained)?_?(?:scores?|points?|marks?|xp|coins)(?:_?(?:obtained|earned|gained|total|count))?$/i;
const PERSON = /user|student|member|player|participant|candidate|learner|account|profile|author|person|employee|e?mail|^_?id$/i;
const HANDED_IN = /result|attempt|submission|score|response|completion|answer|entry|entries|record|history|play/i;
const THING = /quiz|exam|test|question|lesson|course|chapter|module|challenge|task|puzzle|riddle|trivia|video|level|assignment|daily|check_?in|bonus|reward|referral/i;
const IS_DONE = /submit|finish|complete|hand_?in|save|store|add|create|record|claim|collect|done|result|attempt|score|answer|check_?in/i;
// Something in the function asks whether it was done before.
const ASKS_BEFORE = /already|\bonce\b|\bagain\b|\btwice\b|duplicate|only one|earlier|previous|existing|\bexists\b|\bfirst_?time\b|\bis_?new\b|has_?(?:taken|submitted|attempted|completed|finished|done|played|claimed|answered)|(?:is|was)_?(?:taken|submitted|completed|finished|claimed|solved)|max_?attempts?|attempts?_?(?:left|count|number|no|limit|allowed|remaining|used)|last_?(?:claim|check|played|attempt)\w*|\bbest\w*|highest|high_?score|streak/i;
const ONLY_ONE = /transaction_?id|ON CONFLICT|ON DUPLICATE|INSERT\s+IGNORE|INSERT\s+OR\s+(?:IGNORE|REPLACE)|REPLACE\s+INTO|upsert|updateOrCreate|update_or_create|get_or_create|firstOrCreate|\$addToSet|findOneAnd(?:Update|Replace)\s*\(/i;
const BUYS = /order|purchase|payment|checkout|refund|deposit|withdraw|transfer|admin|teacher|grant|award_?to|import|seed/i;

/** Where the app adds up points for each person: [{ tables: Set of names or null, field, file, line }] */
function sumsIn(project) {
  const out = [];
  for (const file of project.files) {
    if (!file.isCode || file.isTest || file.isExample || file.isBuilt || !/\bsum\b|_sum\b/i.test(file.text)) continue;
    const { text } = file;
    const add = (index, tables, field) => out.push({ tables: tables && new Set(tables), field, file, line: file.lineAt(index) });
    // Result.aggregate([{ $group: { _id: '$user', total: { $sum: '$score' } } }])
    for (const m of text.matchAll(/\b(\w{2,60})\.aggregate\s*(?:<[^<>]{0,80}>)?\(/g)) {
      const end = closing(text, m.index + m[0].length - 1);
      const inside = text.slice(m.index, end < 0 ? m.index + 3000 : end);
      const sum = /\$sum["'`]?\s*:\s*["'`]\$(?:\w+\.)*(\w+)["'`]/.exec(inside);
      const by = /_id["'`]?\s*:\s*(?:\{[^{}]{0,200}?)?["'`]\$(\w+)/.exec(inside);
      if (sum && by && POINTS.test(sum[1]) && PERSON.test(by[1]) && !/\$(?:max|first|last|top)\b/.test(inside)) add(m.index, [m[1].replace(/(?<=\w)Model$/, '')], sum[1]);
    }
    // SELECT u.name, SUM(r.score) FROM results r JOIN users u … GROUP BY u.id
    for (const m of text.matchAll(/\bsum\s*\(\s*(?:\w+\.)?[`"]?(\w{2,40})[`"]?\s*\)/gi)) {
      if (!POINTS.test(m[1])) continue;
      const before = text.slice(Math.max(0, m.index - 600), m.index);
      const start = before.toLowerCase().lastIndexOf('select');
      const group = /\bgroup\s+by\s+([^;)"'`]{1,120})/i.exec(text.slice(m.index, m.index + 1500));
      if (start < 0 || !group || !PERSON.test(group[1].replace(/\b\w+\./g, '').trim().split(/[\s,]/)[0])) continue;
      const query = before.slice(start) + text.slice(m.index, m.index + group.index + group[0].length);
      if (/;|\bmax\s*\(|\bfrom\s*\(|\bdistinct\b/i.test(query)) continue;
      add(m.index, [...query.matchAll(/\b(?:from|join)\s+[`"[]?(\w+)/gi)].map((t) => t[1]), m[1]);
    }
    // db.session.query(User.name, func.sum(Result.score)).group_by(User.id)
    for (const m of text.matchAll(/\bfunc\.sum\(\s*(\w+)\.(\w+)\s*\)/g)) if (POINTS.test(m[2]) && /\.group_by\(/.test(text.slice(m.index, m.index + 800)) && !/func\.max\(/.test(text.slice(Math.max(0, m.index - 400), m.index + 800))) add(m.index, [m[1]], m[2]);
    // User.objects.annotate(total=Sum('result__score'))
    for (const m of text.matchAll(/\.annotate\(\s*\w+\s*=\s*(?:models\.)?Sum\(\s*["'](?:(\w+)__)?(\w+?)["']/g)) if (POINTS.test(m[2])) add(m.index, m[1] ? [m[1].split('__').at(-1)] : null, m[2]);
    // prisma.result.groupBy({ by: ['userId'], _sum: { score: true } })
    for (const m of text.matchAll(/\.(\w+)\.groupBy\(\s*\{([^;]{1,600})/g)) {
      const sum = /_sum\s*:\s*\{\s*(\w+)\s*:\s*true/.exec(m[2]);
      if (sum && POINTS.test(sum[1]) && PERSON.test(/\bby\s*:\s*\[\s*["'`](\w+)/.exec(m[2])?.[1] ?? '')) add(m.index, [m[1]], sum[1]);
    }
  }
  return out;
}

// user.points += 10, { $inc: { points: 10 } }, points: { increment: 10 }, UPDATE users SET points = points + 10, F('points') + 10
const GROWS = [
  /(?:^|[^\w$])((?:\w+(?:\.|->))*(?:\w*(?:user|student|member|player|profile|learner|account)\w*))(?:\.|->)(\w+)\s*(?:\+=|=\s*(?:\(\s*)?(?:\$?\w+(?:\.|->))+\2\s*(?:\|\||\?\?|or\b)?\s*[\w\s)]*\+(?!\+))/i,
  /\b(\w*(?:User|Student|Member|Player|Profile|Learner|Account)\w*)\.(?:findByIdAndUpdate|findOneAndUpdate|updateOne|update)\s*\([^;]{0,300}?\$inc["'`]?\s*:\s*\{\s*["'`]?(\w+)/,
  /\.(\w*(?:user|student|member|player|profile|learner|account)\w*)\.update\s*\(\s*\{[^;]{0,400}?\b(\w+)\s*:\s*\{\s*increment\s*:/i,
  /\bupdate\s+[`"[]?(\w*(?:user|student|member|player|profile|learner|account)\w*)[`"\]]?\s+set\s+[^;]{0,200}?[`"]?(\w+)[`"]?\s*=\s*(?:coalesce\s*\(\s*)?[`"]?\2[`"]?\s*(?:,\s*0\s*\)\s*)?\+/i,
  /\b(\w*(?:user|student|member|player|profile|learner|account)\w*)\.(\w+)\s*=\s*F\(\s*["']\2["']\s*\)\s*\+/i,
];

export function checkRepeats(fns, { project, report }) {
  const handIns = fns.filter((fn) => fn.routes.some((r) => /^(?:POST|PUT|PATCH|ALL)$/.test(r.method)) && /^(?:javascript|typescript|python|php)$/.test(fn.lang) && !fn.forAdmins && !asksAdmin(fn.text) && !BUYS.test(fn.says)
    && IS_DONE.test(fn.says) && THING.test(`${fn.says} ${fn.file.path} ${fn.bare}`) && !ASKS_BEFORE.test(fn.text) && !ONLY_ONE.test(fn.text) && !fn.routes.some((r) => r.guards.some((g) => ASKS_BEFORE.test(g))));
  if (!handIns.length) return;
  const sums = project.ask('adds up points', () => sumsIn(project));
  for (const fn of handIns) {
    const looks = looksFor(fn).map((l) => singular(l.table));
    const isOnce = (name) => looks.includes(singular(name)) || tablesIn(project).some((t) => singular(t.name) === singular(name) && [...t.columns.values()].some((c) => c.pair || (c.unique && !/^_?id$/i.test(c.name))));
    const found = sums.flatMap((s) => (s.tables ? [...s.tables] : tablesIn(project).filter((t) => HANDED_IN.test(t.name) && [...t.columns.values()].some((c) => c.name === s.field)).map((t) => t.name)).map((name) => ({ s, name })))
      .find(({ name }) => HANDED_IN.test(name) && savesInto(fn, name, 0) >= 0 && !isOnce(name));
    if (found) {
      const { s, name } = found;
      report({ rule: 'repeats-count-again', file: fn.file.path, line: fn.lineAt(savesInto(fn, name, 0)), certainty: 'likely', note: `Every hand-in is stored in ${brief(name, 40)}, and ${brief(s.file.path, 60)} adds them all up (line ${s.line})` });
      continue;
    }
    const grows = GROWS.map((r) => r.exec(fn.text)).find((m) => m && POINTS.test(m[2]));
    // It looks into another list first, or remembers what is done: user.done.includes(id)
    if (!grows || looks.some((l) => !/^(?:user|student|member|player|profile|learner|account|quiz|question|lesson|course|exam|test|challenge|task|option|topic)$/i.test(l)) || /\.(?:includes|some|has|find|indexOf|contains|exists)\s*\(|\bin_array\s*\(|\bnot\s+in\b|\bin\s+(?:user|current_user|profile)\b/i.test(fn.text)) continue;
    const at = grows.index + grows[0].search(/\S/);
    report({ rule: 'repeats-count-again', file: fn.file.path, line: fn.lineAt(fn.text.indexOf(grows[2], at)), certainty: 'likely', note: `"${brief(grows[2], 30)}" grows with every request, and nothing remembers what was done already` });
  }
}
