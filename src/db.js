// Accounts, sessions, scans and what people said about the findings.
// They are kept in an SQLite file, or in a Postgres database when DATABASE_URL is set. The SQL in here means the same to both.
import { gunzipSync, gzipSync } from 'node:zlib';
import { openFile } from './storage/file.js';
import { openPostgres } from './storage/postgres.js';

const TABLES = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL, created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS scans (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, kind TEXT NOT NULL, target TEXT, site TEXT, previous_id TEXT,
    status TEXT NOT NULL, error TEXT, summary TEXT, report BLOB, created_at INTEGER NOT NULL, finished_at INTEGER,
    may_learn INTEGER NOT NULL DEFAULT 0, app_id TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS answers (
    scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE, key TEXT NOT NULL, answer TEXT NOT NULL,
    rule TEXT NOT NULL, certainty TEXT NOT NULL, language TEXT NOT NULL, is_serious INTEGER NOT NULL, given_at INTEGER NOT NULL,
    PRIMARY KEY (scan_id, key)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS missed (
    id TEXT PRIMARY KEY, scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
    text TEXT NOT NULL, place TEXT, created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS lessons (id TEXT PRIMARY KEY, chosen_at INTEGER NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS facts (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS users_by_email ON users (lower(email));
  CREATE INDEX IF NOT EXISTS scans_by_user ON scans (user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id);
  CREATE INDEX IF NOT EXISTS missed_by_scan ON missed (scan_id);
`;
// The same tables in the words of Postgres.
const TABLES_FOR_POSTGRES = TABLES.replaceAll(' UNIQUE COLLATE NOCASE', '').replaceAll(') STRICT', ')').replaceAll('INTEGER', 'BIGINT').replaceAll('BLOB', 'BYTEA');
const BRIEF = 'id, user_id AS "userId", name, kind, target, site, previous_id AS "previousId", status, error, summary, created_at AS "createdAt", finished_at AS "finishedAt", may_learn AS "mayLearn"';

// Holds for the app, in all reports about it.
const MAY_LEARN = 'UPDATE scans SET may_learn = ? WHERE app_id = (SELECT app_id FROM scans WHERE id = ?)';

// Brings a file from an earlier version up to date.
function update(db) {
  const hasColumn = db.prepare("SELECT 1 FROM pragma_table_info('scans') WHERE name = 'app_id'").get();
  const hasMarks = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'hidden'").get();
  if (hasColumn && !hasMarks) return;
  db.exec('BEGIN');
  if (!hasColumn) {
    db.exec(`ALTER TABLE scans ADD COLUMN may_learn INTEGER NOT NULL DEFAULT 0; ALTER TABLE scans ADD COLUMN app_id TEXT;
      UPDATE scans SET app_id = (SELECT s.id FROM scans s WHERE s.user_id = scans.user_id AND s.name = scans.name COLLATE NOCASE ORDER BY s.created_at, s.id LIMIT 1)`);
  }
  // "Not a problem" is now called "Fine in my app". It teaches nothing, so the rest can stay empty.
  if (hasMarks) {
    db.exec(`INSERT OR IGNORE INTO answers (scan_id, key, answer, rule, certainty, language, is_serious, given_at)
        SELECT scan_id, key, 'fine', substr(key || '#', 1, instr(key || '#', '#') - 1), '', '', 0, coalesce(finished_at, created_at) FROM hidden JOIN scans ON scans.id = scan_id;
      DROP TABLE hidden`);
  }
  db.exec('COMMIT');
}

// trialDays: after how many days the database is deleted by the company that keeps it.
export async function openDatabase({ dataDir, databaseUrl, databaseMb, databasePatience, moveFrom, trialDays }) {
  const store = databaseUrl
    ? await openPostgres(databaseUrl, TABLES_FOR_POSTGRES, { mostMb: databaseMb, patience: databasePatience, moveFrom }).catch((err) => {
      if (trialDays) err.message += `\nThis is a trial database, and those are deleted after ${trialDays} days. The README explains how to go on, under "Put it online".`;
      throw err;
    })
    : openFile(dataDir, TABLES, update);
  const { rows, run, together, room, close } = store;
  const row = async (sql, ...values) => (await rows(sql, ...values))[0];
  let keptUntil = null; // The last day on which everything is certainly there, or null when it stays
  if (trialDays) {
    await run("INSERT INTO facts (name, value) VALUES ('first start', ?) ON CONFLICT DO NOTHING", Date.now());
    keptUntil = (await row("SELECT value FROM facts WHERE name = 'first start'")).value + (trialDays - 1) * 86_400_000;
  }
  const readScan = (found) => found && { ...found, mayLearn: found.mayLearn === 1, summary: found.summary ? JSON.parse(found.summary) : null };

  return {
    keptUntil,
    // Says whether it worked. It does not when there already is an account with this address.
    addUser: async (u) => (await run('INSERT INTO users (id, email, password, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', u.id, u.email, u.password, Date.now())) === 1,
    userByEmail: (email) => row('SELECT id, email, password FROM users WHERE lower(email) = lower(?)', email),
    userById: (id) => row('SELECT id, email, password FROM users WHERE id = ?', id),
    // Whoever is signed in with the old password has to sign in again.
    setPassword: (id, password) => together([['UPDATE users SET password = ? WHERE id = ?', password, id], ['DELETE FROM sessions WHERE user_id = ?', id]]),
    removeUser: (id) => run('DELETE FROM users WHERE id = ?', id),
    async addSession(hash, userId, expiresAt) {
      await run('DELETE FROM sessions WHERE expires_at <= ?', Date.now());
      await run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', hash, userId, expiresAt);
    },
    userBySession: (hash) => row('SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?', hash, Date.now()),
    removeSession: (hash) => run('DELETE FROM sessions WHERE token_hash = ?', hash),
    addScan(s) {
      // Several reports can be about one app: it was checked again, or handed in under the same name.
      const [app, ...from] = s.previousId ? ['SELECT app_id FROM scans WHERE id = ?', s.previousId] : ['SELECT app_id FROM scans WHERE user_id = ? AND lower(name) = lower(?) ORDER BY created_at DESC LIMIT 1', s.userId, s.name];
      const steps = [[`INSERT INTO scans (id, user_id, name, kind, target, site, previous_id, app_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, coalesce((${app}), ?), 'waiting', ?)`,
        s.id, s.userId, s.name, s.kind, s.target ?? null, s.site ?? null, s.previousId ?? null, ...from, s.id, Date.now()]];
      // What someone said about a finding still holds in the next report about the same app.
      if (s.previousId) steps.push([`INSERT INTO answers (scan_id, key, answer, rule, certainty, language, is_serious, given_at) SELECT ?, key, answer, rule, certainty, language, is_serious, given_at FROM answers WHERE scan_id = ?`, s.id, s.previousId]);
      if (typeof s.mayLearn === 'boolean') steps.push([MAY_LEARN, Number(s.mayLearn), s.id]);
      return together(steps);
    },
    scan: async (id, userId) => readScan(await row(`SELECT ${BRIEF} FROM scans WHERE id = ? AND user_id = ?`, id, userId)),
    scans: async (userId) => (await rows(`SELECT ${BRIEF} FROM scans WHERE user_id = ? ORDER BY created_at DESC, id LIMIT 200`, userId)).map(readScan),
    scanIds: async (userId) => (await rows('SELECT id FROM scans WHERE user_id = ?', userId)).map((r) => r.id),
    countScans: async (userId) => (await row('SELECT count(*) AS n FROM scans WHERE user_id = ?', userId)).n,
    room, // How many bytes new reports can still take
    async report(id, userId) {
      const packed = (await row('SELECT report FROM scans WHERE id = ? AND user_id = ?', id, userId))?.report;
      return packed ? JSON.parse(gunzipSync(packed).toString('utf8')) : null;
    },
    lastLike: async (userId, kind, target) => (await row("SELECT id FROM scans WHERE user_id = ? AND kind = ? AND target = ? AND status = 'done' ORDER BY created_at DESC LIMIT 1", userId, kind, target))?.id ?? null,
    // { key of the finding: right, wrong or fine }
    answers: async (id) => Object.fromEntries((await rows("SELECT key, answer FROM answers WHERE scan_id = ? AND answer <> 'none' ORDER BY key", id)).map((r) => [r.key, r.answer])),
    // An answer that is taken back stays as "none", so that the same answer in an older report does not count either.
    setAnswer: (id, key, answer, kind) => run(`INSERT INTO answers (scan_id, key, answer, rule, certainty, language, is_serious, given_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (scan_id, key) DO UPDATE SET answer = excluded.answer, rule = excluded.rule, certainty = excluded.certainty, language = excluded.language, is_serious = excluded.is_serious, given_at = excluded.given_at`,
    id, key, answer ?? 'none', kind.rule, kind.certainty, kind.language, Number(kind.isSerious), Date.now()),
    setMayLearn: (id, mayLearn) => run(MAY_LEARN, Number(mayLearn), id),
    // Every answer that SENTINEL may learn from, the oldest first.
    evidence: () => rows(`SELECT app_id AS app, user_id AS person, key, answer, rule, certainty, language, is_serious AS "isSerious"
      FROM answers JOIN scans ON scans.id = scan_id WHERE may_learn = 1 ORDER BY given_at, scans.created_at`),
    unusedAnswers: async (userId) => (await row("SELECT count(DISTINCT app_id || ' ' || key) AS n FROM answers JOIN scans ON scans.id = scan_id WHERE user_id = ? AND may_learn = 0 AND answer IN ('right', 'wrong')", userId)).n,
    lessons: async () => (await rows('SELECT id FROM lessons ORDER BY id')).map((r) => r.id),
    setLesson: (id, isUsed) => (isUsed ? run('INSERT INTO lessons (id, chosen_at) VALUES (?, ?) ON CONFLICT DO NOTHING', id, Date.now()) : run('DELETE FROM lessons WHERE id = ?', id)),
    addMissed: (m) => run('INSERT INTO missed (id, scan_id, text, place, created_at) VALUES (?, ?, ?, ?, ?)', m.id, m.scanId, m.text, m.place, Date.now()),
    missed: () => rows('SELECT missed.id, user_id AS "userId", name AS app, text, place, missed.created_at AS "createdAt" FROM missed JOIN scans ON scans.id = scan_id WHERE may_learn = 1 ORDER BY missed.created_at DESC, missed.id LIMIT 500'),
    countMissed: async (userId) => (await row('SELECT count(*) AS n FROM missed JOIN scans ON scans.id = scan_id WHERE user_id = ?', userId)).n,
    removeMissed: (id) => run('DELETE FROM missed WHERE id = ?', id),
    setSummary: (id, summary) => run('UPDATE scans SET summary = ? WHERE id = ?', JSON.stringify(summary), id),
    setRunning: (id) => run("UPDATE scans SET status = 'running' WHERE id = ?", id),
    finish: (id, name, summary, report) => run("UPDATE scans SET status = 'done', error = NULL, name = ?, summary = ?, report = ?, finished_at = ? WHERE id = ?", name, JSON.stringify(summary), gzipSync(JSON.stringify(report)), Date.now(), id),
    fail: (id, error) => run("UPDATE scans SET status = 'failed', error = ?, finished_at = ? WHERE id = ?", error, Date.now(), id),
    failOpen: (error) => run("UPDATE scans SET status = 'failed', error = ?, finished_at = ? WHERE status IN ('waiting', 'running')", error, Date.now()),
    removeScan: (id, userId) => run('DELETE FROM scans WHERE id = ? AND user_id = ?', id, userId),
    close,
  };
}
