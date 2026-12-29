// Python: a change in the database that no commit() follows. The database forgets it as soon as the connection closes.
import { plain } from './python-code.js';
import { brief, callsIn } from './reading.js';

const CHANGES = /^\s*(?:INSERT\s+(?:OR\s+\w+\s+|IGNORE\s+)?INTO|UPDATE\s+[\w."'`[\]]+\s+SET|DELETE\s+FROM|REPLACE\s+INTO)\b/i;
const WAITS = /^[ \t]*(?:import|from)[ \t]+(?:sqlite3|MySQLdb|flask_mysqldb|flaskext\.mysql|pymysql|mysql\.connector|mysql|psycopg2?|pyodbc|cx_Oracle|oracledb|mariadb)\b/m;
const SAVES_BY_ITSELF = /\bautocommit\s*[=(]\s*True|isolation_level\s*=\s*(?:None|["']AUTOCOMMIT)|AUTOCOMMIT|COMMIT_ON_TEARDOWN|^[ \t]*(?:from|import)[ \t]+(?:cs50|databases|asyncpg|duckdb)\b/m;
const WHY = 'A change in the database only counts after commit(). Without it, the database forgets everything as soon as the connection closes, although the answer says that it worked.';
const FIX = 'Call commit() after the change and before the answer.';

// One place commits for everybody: after each request, or around a "yield"
const savesForAll = (project) => (project.pythonSavesForAll ??= [...project.pythonFiles.values()].some((info) => SAVES_BY_ITSELF.test(info.file.text) || info.functions.some((f) => /\.commit\(/.test(f.code)
  && (/^[ \t]*(?:\w+\s*=\s*)?yield\b|\bawait\s+call_next/m.test(f.code) || f.decorators.some((d) => /teardown|after_request|middleware|contextmanager/.test(d))))) ? 'yes' : 'no') === 'yes';

export function checkSaved({ fn, info, app, project, hit, isDjango }) {
  if (isDjango) return; // Django saves by itself.
  const { own, code } = fn;
  const forgot = own.find((l) => /^\s*(?:[\w.]*\.)?(?:\w*conn\w*|con|cnx|\w*db|database|session|connection)\.commit\s*$/.test(l.bare));
  if (forgot) return void hit('never-saved', forgot.line, 'confirmed', `"${brief(forgot.code)}" does nothing without its brackets: ${brief(forgot.code)}()`, { why: WHY });
  if (/\.commit\(|\.begin\(/.test(code) || savesForAll(project)) return;
  // with sqlite3.connect(…) as conn, with get_db() as conn, with conn: it commits at the end. A plain Session() does not.
  if (own.some((l) => /^\s*(?:async\s+)?with\b/.test(l.bare) && /\b(?:connect|begin|transaction|atomic|session\w*|engine|\w*conn\w*|get_\w+|\w*db)\b/i.test(l.bare) && !/^\s*(?:async\s+)?with\s+(?:closing\(|[\w.]+\.cursor\(|(?:\w+\.)?(?:Async)?Session(?:Local|Maker)?\()/.test(l.bare))) return;
  const change = findChange(own, info, project);
  if (!change || helperSaves(fn, info, app)) return;
  hit('never-saved', change.line, change.sure ? 'confirmed' : 'likely', change.note, {
    why: WHY, fix: FIX, example: change.isOrm ? 'db.session.add(note)\ndb.session.commit()' : 'conn.execute("INSERT INTO notes (title) VALUES (?)", (title,))\nconn.commit()',
  });
}

// One of the functions that it calls may do it.
function helperSaves(fn, info, app) {
  const seen = new Set([fn]);
  const look = (f, from, depth) => callsIn(f.code, /./).some((c) => {
    const target = app.resolve(from, f, c.name);
    if (!target || seen.has(target.fn)) return false;
    seen.add(target.fn);
    return /\.commit\(|\.begin\(/.test(target.fn.code) || (depth < 2 && look(target.fn, target.info, depth + 1));
  });
  return look(fn, info, 0);
}

function findChange(own, info, project) {
  const loaded = new Set(); // note = Note.query.get(…)
  const texts = new Map(); // sql = "INSERT …"
  const usesDriver = project.ask('uses a database that waits for commit()', (all) => WAITS.test(all));
  const text = own.map((l) => l.code).join('\n');
  for (const l of own) {
    const orm = /(?<![\w.])((?:\w+\.)*session|\w*db\w*)\.(?:add|add_all|delete|merge)\(/.exec(l.bare);
    if (orm && (/session$/.test(orm[1]) || isSession(orm[1], info))) return { line: l.line, isOrm: true, sure: /db\.session$/.test(orm[1]), note: `Nothing calls ${orm[1]}.commit() after it` };
    const made = /^\s*(\w+)\s*(?::[^=]+)?=(?!=)\s*([\s\S]+)$/.exec(l.code);
    if (made) {
      const value = QUOTED.exec(made[2].trim())?.[2];
      if (value !== undefined) texts.set(made[1], value);
      if (/\.query\b[\s\S]*\.(?:get|first|one|get_or_404|first_or_404|one_or_none)\(|(?:\bdb|session)\.(?:get|get_or_404|first_or_404|one_or_404)\(|\.scalar(?:_one|_one_or_none)?\(/.test(made[2])) loaded.add(made[1]);
    }
    const set = /^\s*(\w+)\.(\w+)\s*(?:[-+*/|&]?=)(?!=)/.exec(l.bare);
    if (set && loaded.has(set[1]) && /\bdb\.session\b|SQLAlchemy/i.test(info.file.text)) return { line: l.line, isOrm: true, sure: false, note: `"${set[1]}.${set[2]}" gets a new value, but nothing calls commit()` };
    for (const c of callsIn(l.code, /(?:^|\.)execute(?:many)?$/)) {
      const on = c.name.split('.').slice(0, -1).join('.');
      if ((!usesDriver && !/session$/.test(on)) || /engine$/.test(on) || /^\s*(?:\w+\s*=\s*)?await\b/.test(l.code)) continue;
      const first = (c.args[0] ?? '').replace(/^(?:\w+\.)?text\(\s*/, '');
      const sql = QUOTED.exec(first)?.[2] ?? texts.get(first) ?? '';
      if (CHANGES.test(sql)) return { line: l.line, sure: /\b(?:connect|cursor)\(/.test(text), note: 'Nothing calls commit() after it' };
    }
  }
  return null;
}
const QUOTED = /^[rbuf]{0,2}("""|'''|"|')([\s\S]*)/i;

// def add(db: Session = Depends(get_db)), db = SessionLocal()
const isSession = (name, info) => new RegExp(`\\b${plain(name)}\\s*(?::\\s*(?:\\w+\\.)?(?:Async)?Session\\b|=\\s*(?:\\w+\\.)?(?:Session\\w*|get_session)\\(|:[^\\n=,]*=\\s*Depends\\(|:\\s*(?:SessionDep|DbSession|DbDep|db_dependency)\\b)`, 'i').test(info.file.text);
