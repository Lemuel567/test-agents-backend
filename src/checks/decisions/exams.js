// Exams, quizzes, votes and games: people have a reason to cheat here, so only the server may decide.
import { singular, tablesIn } from '../project/tables.js';
import { brief, closing } from '../text/reading.js';
import { ifsIn, leaves } from './conditions.js';
import { namedTables, rowsGiven } from './given.js';
import { sentIn, settingsIn } from './sent.js';
import { asksAdmin, isLoggedIn } from './words.js';

const QUESTIONS = /question|quiz|exam|mcq|trivia|riddle|test_?item/i;
// What people answered, and not what is right
const HANDED_IN = /result|attempt|submission|score|histor|respons|session|progress|(?:student|user|given|selected|candidate|participant)_?\w*answer/i;
const RIGHT = /^(?:is_?)?(?:correct|right|true)_?(?:answers?|options?|choices?|index|indices|responses?|values?|ans|key)?(?:_?(?:index|idx|ids?|key|text|option))?$|^(?:answer|solution)_?(?:key|index|idx)$|^solutions?$|^is_?answer$/i;
const PLAIN_ANSWER = /^(?:answers?|ans)$/i;
const CHOICE = /^(?:options?|choices?|opt(?:ion)?_?(?:[a-e]|\d|one|two)|choice_?(?:[a-e]|\d)|[a-d]|incorrect_?answers?|wrong_?answers?)$/i;
// Somebody's points hang on it.
const COUNTS = /result|score|attempt|submission|grade|marks?$|leader_?board|ranking|exam|certificate|candidate/i;
// People who write the questions or look at what was handed in
const STAFF = /admin|teacher|instructor|lecturer|professor|faculty|examiner|tutor|trainer|staff|creator|author|owner|editor|manager|moderator|coach|judge|referee|role|permission|authorize|allow|restrict/i;
const REVIEWS = /result|review|submi|score|attempt|solution|history|report|grade|evaluat|explanation|answer|manage|admin|teacher|instructor|edit|create|import|export|my_|mine|seed|generate/i;

const known = new WeakMap();

/** The field that holds the right answer, for every table with questions: Map(table → field) */
function rightAnswers(project) {
  if (known.has(project)) return known.get(project);
  const out = new Map();
  for (const t of namedTables(project).values()) {
    const isPart = /answer|option|choice/i.test(t.name); // Each possible answer in a row of its own, with is_correct
    if ((!QUESTIONS.test(t.name) && !isPart) || HANDED_IN.test(t.name)) continue;
    const names = [...t.fields];
    if (isPart && !QUESTIONS.test(t.name) && names.some((n) => /user|student|attempt|result|session|selected|candidate/i.test(n))) continue;
    const field = names.find((n) => RIGHT.test(n)) ?? (names.some((n) => CHOICE.test(n)) ? names.find((n) => PLAIN_ANSWER.test(n)) : undefined);
    if (field) out.set(t, field);
  }
  known.set(project, out);
  return out;
}

const isForStaff = (fn) => fn.forAdmins || fn.routes.every((r) => r.guards.some((g) => STAFF.test(g))) || asksAdmin(fn.text);

// Not the questions of the person who asks for them: Quiz.find({ createdBy: req.user.id })
const OWN_QUESTIONS = /\b(?:created_?by|author|owner|creator|teacher|instructor|user)(?:_?id)?["'`]?\s*(?:[:=]|=>)\s*(?:\?|%s|:\w+|\$\d|[\w$.>[\]'"()-]*(?:user|session|auth|teacher|instructor|current|owner|author|_?id\b))/i;

export function checkRightAnswers(fn, { project, report }) {
  if (!fn.routes.length || !fn.routes.some((r) => /^(?:GET|ALL)$/.test(r.method)) || REVIEWS.test(fn.says) || isForStaff(fn)) return;
  const answers = rightAnswers(project);
  if (!answers.size || OWN_QUESTIONS.test(fn.text)) return;
  // What somebody has handed in is read here as well: they may see the right answers now.
  if (rowsRead(fn, project).some((t) => HANDED_IN.test(t.name))) return;
  for (const rows of rowsGiven(fn, project)) {
    const field = answers.get(rows.table);
    if (!field || !rows.has(field)) continue;
    const counts = [...namedTables(project).values()].some((t) => COUNTS.test(t.name));
    return void report({ rule: 'right-answers-sent', file: fn.file.path, line: fn.lineAt(rows.index), certainty: counts ? 'likely' : 'potential', note: `${rows.table.name} goes to the browser with "${field}"` });
  }
}

// The tables whose names stand in a function.
function rowsRead(fn, project) {
  const words = new Set((fn.text.match(/[A-Za-z_]\w{2,60}/g) ?? []).map((w) => singular(w.replace(/(?:Model|Repository|Repo)$/, ''))));
  return [...namedTables(project).entries()].filter(([id]) => words.has(id)).map(([, t]) => t);
}

// --- One hand-in, one vote, one review for each person ---
const PERSON = /user|student|voter|member|customer|employee|applicant|reviewer|author|candidate|participant|player|patient|e?mail|\bip\b|session|person|account|\buid\b/i;
const SAYS_ONCE = /already|once|again|twice|duplicate|exists?\b|only one|multiple|completed?\b|finished|taken|voted|submitted|claimed/i;
// Two at once cannot both get through: the database refuses the second, or one step does everything.
const SAFE = /transaction|startSession|FOR UPDATE|for_update|lockForUpdate|\block\w*\(|with_lock|redlock|mutex|\batomic|serializable|ON CONFLICT|ON DUPLICATE|INSERT\s+IGNORE|INSERT\s+OR\s+IGNORE|upsert|findOneAnd(?:Update|Replace)|IntegrityError|UniqueViolation|11000|P2002|ER_DUP_ENTRY|1062|23505|get_or_create|firstOrCreate|updateOrCreate|NOT EXISTS/i;
// Something hangs on it that there is only one of. A second like or bookmark does little harm.
const MATTERS = /vote|ballot|poll|result|attempt|submission|exam|quiz|score|review|rating|claim|reward|bonus|application|enrol|registration|booking|reservation|attendance|response|entry|participation/i;
const PEOPLE = /^(?:user|account|member|customer|admin|student|teacher|employee|patient|client|staff|voter|seller|vendor|doctor|driver)s?$/i;

export function checkOnePerPerson(fn, { project, report }) {
  if (!fn.routes.length || !/^(?:javascript|typescript|python|php)$/.test(fn.lang) || SAFE.test(fn.text) || !SAYS_ONCE.test(fn.text)) return;
  if (!fn.routes.some((r) => /^(?:POST|PUT|PATCH|ALL)$/.test(r.method))) return;
  for (const look of looksFor(fn)) {
    if (PEOPLE.test(singular(look.table)) || !PERSON.test(look.where)) continue;
    // if (before) return res.status(400).json({ message: 'You have voted already' })
    const refusal = ifsIn(fn).find((i) => i.at >= look.index && !i.isElse && isThere(i.condition, look) && leaves(fn, i) && SAYS_ONCE.test(fn.text.slice(i.at, i.to + 200)));
    if (!refusal) continue;
    const saved = savesInto(fn, look.table, refusal.to);
    if (saved < 0) continue;
    const tables = tablesIn(project).filter((t) => singular(t.name) === singular(look.table));
    // A unique index over the person and the thing, or over one of them
    if (tables.some((t) => [...t.columns.values()].some((c) => c.pair || (c.unique && !/^_?id$/i.test(c.name) && new RegExp(`\\b${c.name}\\b`, 'i').test(look.where))))) continue;
    const isSure = tables.length > 0 && MATTERS.test(`${look.table} ${fn.says}`);
    return void report({ rule: 'used-twice-at-once', file: fn.file.path, line: fn.lineAt(saved), certainty: isSure ? 'likely' : 'potential', note: `The app looks into ${look.table} first and saves later, and the table has no unique index for this` });
  }
}

// Searches for something that this person did before: { table, name, where, index }
export function looksFor(fn) {
  const out = [];
  const { text } = fn;
  for (const m of text.matchAll(/(?:\b(?:const|let|var)\s+(\w+)\s*=\s*)?(?:await\s+)?(?:\w+\.)*(\w+)\.(?:findOne|findFirst|findUnique|exists|countDocuments|count|find)\s*\(/g)) {
    if (!/^(?:javascript|typescript)$/.test(fn.lang)) break;
    const open = m.index + m[0].length - 1;
    const end = closing(text, open);
    if (end > 0) out.push({ table: m[2].replace(/(?<=\w)_?(?:Model|Repository|Repo|Collection)$/, ''), name: m[1] ?? '', where: text.slice(open + 1, end), index: m.index });
  }
  if (fn.lang === 'python') for (const m of text.matchAll(/(?:^|\n)[ \t]*(?:(?:if|elif)[ \t]+)?(?:(\w+)[ \t]*=[ \t]*)?(?:\w+\.)*?(\w+)\.(?:query|objects)\.(?:filter_by|filter|get)\(([^\n]*)/g)) out.push({ table: m[2], name: m[1] ?? '', where: m[3], index: m.index + 1 });
  for (const m of text.matchAll(/\bselect\s+[\s\S]{1,200}?\s+from\s+[`"[]?(\w+)[`"\]]?\s+where\s+([^;]{1,400}?)(?=["'`]\s*[,);.]|["'`]\s*$|;)/gim)) {
    // The name of the row, or of the statement that is asked later: $stmt->rowCount()
    const start = Math.max(text.lastIndexOf('\n', m.index), text.lastIndexOf(';', m.index)) + 1;
    out.push({ table: m[1], name: /^\s*(?:(?:const|let|var)\s+)?(?:\[\s*|\{\s*)?\$?(\w+)/.exec(text.slice(start, m.index))?.[1] ?? '', where: m[2], index: start, isSql: true });
  }
  return out.sort((a, b) => a.index - b.index);
}

// Whether a condition says that something was found: before, before.length > 0, $stmt->rowCount() > 0, count >= 1
function isThere(condition, { name, isSql }) {
  const c = condition.trim();
  if (/^!|^not\b|===?\s*(?:0|null|None|undefined|false)\b|<\s*1\b|\bis\s+None\b/.test(c)) return false;
  if (name && new RegExp(`\\b${name}\\b`).test(c)) return true;
  return isSql && /num_rows|rowCount|row_count|fetch\w*\(|\bcount\b|exist|already|before|previous|result|\brow\b/i.test(c);
}

// The place behind `from` where a new row goes into the same table, or -1
export function savesInto(fn, table, from) {
  const rest = fn.text.slice(from);
  const model = table.replace(/s$/i, '');
  const m = new RegExp(`\\binsert\\s+into\\s+[\`"[]?${table}\\b|(?<![\\w$])(?:\\w+\\.)*${model}\\w{0,12}\\.(?:create|insertOne|insertMany|insert|save)\\s*\\(|\\bnew\\s+${model}\\w{0,12}\\s*\\(|\\b${table}\\.objects\\.create\\(|\\.add\\(\\s*${table}\\(|=\\s*${table}\\(`, 'i').exec(rest);
  return m ? from + m.index : -1;
}

// --- Points that the browser counts ---
const SCORE = '(?:high|best|total|final|new|quiz|test|exam|game|current)?_?scores?|points|xp|marks|marks_?obtained|percentage|correct_?answers|correct_?count|total_?correct|coins|wins|stars|highest_?level';
const GAME = /quiz|exam|game|score|result|leader_?board|ranking|attempt|challenge|trivia|puzzle|\bxp\b|typing|lesson|level|\btests?\b|mock/i;
const GRADES = /grade|grading|mark_?sheet|evaluat|assess|feedback|rating|review|credit_?score|risk|lead_?score|sentiment|survey|import|sync|webhook|admin|teacher|match|fixture|team|tournament/i;
const OTHER_PERSON = /\b(?:student|candidate|player|participant|employee|learner|child|pupil)(?:_?(?:id|name|email|no|number))?["'`]?\s*[:=,}\]]/i;

export function checkScore(fn, { report }) {
  if (!fn.routes.length || !fn.routes.some((r) => /^(?:POST|PUT|PATCH|ALL)$/.test(r.method)) || !GAME.test(`${fn.says} ${fn.owner} ${fn.bare}`) || GRADES.test(fn.says) || isForStaff(fn)) return;
  const sent = sentIn(fn);
  for (const s of settingsIn(fn, SCORE)) {
    if (!sent.isSent(s.value) || /^(?:0|null|None)$/.test(s.value) || /\breturn\s*\{?[^;{]*$/.test(fn.bare.slice(Math.max(0, s.index - 60), s.index))) continue;
    if (!GAME.test(`${fn.says} ${fn.owner} ${fn.text.slice(Math.max(0, s.index - 400), s.index + 200)}`)) continue;
    // A teacher enters what somebody else has scored.
    if (/\b(?:teacher|examiner|instructor|graded_?by|marked_?by|entered_?by|recorded_?by|coach|judge)\b/i.test(fn.text) || (OTHER_PERSON.test(fn.text) && !isLoggedIn(fn.text))) return;
    return void report({ rule: 'score-from-browser', file: fn.file.path, line: fn.lineAt(s.index), certainty: 'likely', note: `${s.name} = ${brief(s.value)}` });
  }
}

// --- Time that only the page counts ---
const LIMIT = /^(?:(?:quiz|exam|test)_?)?(?:duration|time_?limit|time_?allowed|total_?time|time)(?:_?(?:in_?)?(?:min(?:ute)?s?|sec(?:ond)?s?|hours?))?$/i;
const HANDS_IN = /submit|finish|complete|hand_?in|result|attempt|answers|evaluate|end_?(?:quiz|exam|test)|save_?(?:quiz|exam|test|score)/i;
const NOW = /Date\.now|new Date\(|\.now\(|\bnow\(|utcnow|time\(\)|time\.time|\bmoment\(|\bdayjs\(|Carbon|strtotime|DateTime|CURRENT_TIMESTAMP|getTime\(|\bInstant\b|time\.(?:Now|Since)|Time\.(?:now|current)/;
const MOMENT = /(?<![a-z])(?:start|begin|began|end|expir|deadline|due|closes|closed|elapsed|until)/i;
const TIME_SENT = /time_?(?:left|taken|spent|used|remaining|elapsed)\w*|(?:remaining|elapsed|spent)_?(?:time|seconds|minutes)/i;
const SHOWS_TIME = /\b(?:remaining|left)_?(?:time|seconds|minutes|secs?|mins?|ms)\b|\b(?:time|seconds|minutes)_?(?:left|remaining)\b/i;
const ASKS_TIME = /\b\w*(?:is_?(?:expired|over|late)|expired|time_?(?:is_?)?(?:up|over|out)|check_?(?:time|deadline)|within_?time|after_?deadline|too_?late)\w*\s*\(/i;

// Date.now() > attempt.endsAt, now - started_at > limit, moment().isAfter(end)
const comparesTime = ({ text, lang }) => ASKS_TIME.test(text) || /TIMESTAMPDIFF|DATEDIFF|\bisAfter\(|\bisBefore\(|\.diff\(|differenceIn\w+\(|diffIn\w+\(|\$(?:gt|gte|lt|lte)\s*:\s*(?:new Date|Date\.now)/.test(text)
  || text.split(lang === 'python' ? /\n/ : /;|\n(?=\s*(?:if|const|let|var|return|\$?\w+\s*=)\b)/).some((s) => NOW.test(s) && MOMENT.test(s.replace(/\bend\(|\bstartsWith|\bendsWith/g, '').replace(/([a-z\d])([A-Z])/g, '$1_$2')) && /(?<![=-])[<>]=?(?![=>])|\s-\s/.test(s));

export function checkTimeLimit(fns, { project, report }) {
  const timed = [...namedTables(project).values()].filter((t) => QUESTIONS.test(t.name) && !HANDED_IN.test(t.name)).flatMap((t) => [...t.fields].filter((f) => LIMIT.test(f)).map((f) => ({ t, f })))[0];
  const about = (fn) => QUESTIONS.test(`${fn.says} ${fn.file.path} ${fn.bare}`) && fn.routes.length > 0;
  const candidates = fns.filter((fn) => about(fn) && fn.routes.some((r) => /^(?:POST|PUT|PATCH|ALL)$/.test(r.method)) && HANDS_IN.test(fn.says) && !isForStaff(fn) && !/create|add_?question|edit|delete|update_?(?:quiz|question|exam)|import|generate/i.test(fn.says) && /answer|score|result|response/i.test(fn.text));
  if (!candidates.length) return;
  // Some function of the exam compares the time: then the server does watch it, perhaps when it saves each answer.
  // Working out the time that is left, only to show it on the page, stops nobody.
  const watches = fns.filter((fn) => about(fn) && comparesTime(fn));
  if (watches.some((fn) => fn.routes.some((r) => r.method !== 'GET'))) return;
  const shows = watches.map((fn) => SHOWS_TIME.exec(fn.text)?.[0]).find(Boolean);
  if (watches.length && !shows) return;
  for (const fn of candidates) {
    const from = TIME_SENT.exec(fn.text);
    if (!timed && !from && !shows) continue;
    return void report({ rule: 'time-limit-in-browser', file: fn.file.path, line: fn.lineAt(from?.index ?? 0), certainty: 'likely', note: shows ? `The page gets "${shows}", but handing in never looks at the clock` : timed ? `Nothing on the server compares "${timed.f}" of ${timed.t.name} with the time that has passed` : `"${from[0]}" comes from the browser, and nothing on the server measures the time` });
  }
}
