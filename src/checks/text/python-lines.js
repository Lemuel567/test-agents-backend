// Flaws in Python that show in one line: passwords kept as plain text, what an answer gives away, and calls that make everybody wait.
import { isOpenSearch, SMALL_LIST } from '../names.js';
import { choiceInPython } from './choices.js';
import { fixedLogins } from './fixed-login.js';
import { brief, callsIn, inOrder } from './reading.js';

const PASSWORD = /^(user_?|raw_?|plain_?|form_?|new_?)?(password|passwd|pwd|passw|pass)$/i;

// fn and route: the function around the line, when there is one, and the address it answers.
export function checkLine(l, { hit, code: around, fn, isWeb, project, route }) {
  const { code, line } = l;
  for (const { value, certainty } of fixedLogins(code)) hit('hardcoded-login', line, certainty, undefined, [value]);
  if (!fn) return;

  const choice = / in\s+[rub]?["']\w/.test(code) ? choiceInPython(code, around) : null;
  if (choice) hit('broken-logic', line, 'likely', choice);
  const nothing = /^\s*(\w+)\s*=\s*(?:self\.)?request\.session\.(?:create|save|flush|cycle_key)\(/.exec(code);
  if (nothing) hit('broken-logic', line, 'confirmed', `This call gives nothing back, so "${nothing[1]}" is None. Read request.session.session_key after it`);

  // Passwords compared or searched as plain text.
  if (!(fn.usesHash ??= /hash|bcrypt|argon|crypt|verify|digest/i.test(around))) {
    const compare = /(?<![\w.])([\w.]+(?:\[["'][\w-]+["']\])?)\s*[!=]=\s*([\w.]+(?:\[["'][\w-]+["']\])?)/.exec(code);
    if (compare) {
      const names = compare.slice(1, 3).map((x) => /\[["']([\w-]+)["']\]$/.exec(x)?.[1] ?? x.split('.').at(-1));
      if (names.every((n) => PASSWORD.test(n)) && compare[1] !== compare[2]) hit('plain-text-password', line, 'likely', brief(compare[0], 60));
    }
    const search = /\.(filter|filter_by|get|find_one)\(([^)]{0,400})\)/.exec(code);
    if (search && /\b(password|passwd|pwd)["']?\s*(=|:)\s*(\w|\[|\.|["'])+/.test(search[2])) hit('plain-text-password', line, 'likely', 'The password from the form is compared directly in the database');
    if (inOrder(code, /select/i, /\bwhere\b/i, /\bpass(word|wd)?\s*=/i) && !project.hashesSomehow) hit('plain-text-password', line, 'likely', 'The password from the form is compared directly in the database');
  }
  if (!project.hashesSomehow) {
    const isRecord = /\b(password|passwd)\s*=\s*(password|passwd|request\.form\[["']password["']\]|data\[["']password["']\])\s*[,)]/.test(code) && /^\s*\w+\s*=\s*(models\.)?[A-Z]\w*\(/.test(code);
    if (isRecord || inOrder(code, /\binsert\s+into\s/i, /\bpass(word|wd)?\b/i) || /\bset\s+pass(word|wd)?\s*=/i.test(code)) hit('plain-text-password', line, 'likely', 'The password is saved as it was typed, and nothing in the app hashes passwords');
  }
  if (route && /\.(query\.all|objects\.all)\(\)/.test(code) && !/paginate|\[\s*:|limit/.test(around) && isWeb) hit('load-everything', line, 'likely');

  // db.execute("SELECT * FROM books ORDER BY title").fetchall()
  const read = route && isWeb && /\bexecute\s*\(/.test(code) ? /\bexecute\s*\(\s*(["']{1,3})\s*select\b([^"']*?)\bfrom\s+[`"[]?(\w+)([^"']*)\1\s*[),]/i.exec(code) : null;
  if (read && !SMALL_LIST.test(read[3]) && !/\b(?:count|sum|max|min|avg)\s*\(|\bdistinct\b/i.test(read[2]) && !/\b(?:limit|group\s+by|having|union)\b/i.test(read[4]) && (!/\bwhere\b/i.test(read[4]) || isOpenSearch(read[4], around)) && /\.fetchall\(|\bfor\s+\w+\s+in\b/.test(around) && !/\bcsv\b|text\/csv|send_file|\blimit\b/i.test(around)) hit('load-everything', line, 'likely', `${/\bwhere\b/i.test(read[4]) ? 'As long as nobody searches, this' : 'This'} query reads the whole table "${read[3]}"`);

  // The text of an error, sent to the visitor.
  const answers = Boolean(route || fn.answers);
  if (answers && /^\s*(return|raise)\b/.test(code)) {
    if (/traceback\.format_exc\(/.test(code)) hit('error-details-leak', line, 'confirmed', 'The answer holds the full error report');
    const index = fn.own.indexOf(l);
    for (let k = index - 1; k >= 0; k--) {
      if (fn.own[k].indent >= l.indent) continue;
      const caught = /^\s*except\s*(?:\(?\s*(?:Exception|BaseException)\s*\)?)\s+as\s+(\w+)\s*:/.exec(fn.own[k].code)?.[1];
      if (caught && new RegExp(`\\b(?:str|repr)\\(\\s*${caught}\\s*\\)|\\{${caught}(?:![rs])?\\}|%\\s*\\(?${caught}\\b`).test(code)) hit('error-details-leak', line, 'likely', 'The text of any error is sent to the visitor');
      break;
    }
  }

  // Passwords in the answer: {'name': user.name, 'password': user.password}
  const shown = /["'](password|passwd|password_?hash|hashed_password)["']\s*:\s*(\w+)\.\w*pass\w*/i.exec(code);
  if (shown && /^\s*return\b|jsonify|JsonResponse/.test(code) && (answers || /json|dict|serial/i.test(fn.name))) hit('whole-user-sent', line, 'likely', `The answer holds "${shown[1]}"`);

  // Inside "async def", one call that waits holds up everybody.
  if (fn.async) for (const c of callsIn(code, /^(time\.sleep|requests\.(get|post|put|patch|delete|head|request)|urllib\.request\.urlopen|subprocess\.(run|call|check_output|check_call)|os\.system)$/)) if (!/to_thread|run_in_executor|run_in_threadpool/.test(code)) hit('blocking-call', line, 'confirmed', `${c.name}() inside "async def ${fn.name}"`);
}
