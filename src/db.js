// Accounts, sessions, scans and what people said about the findings, in one SQLite file.
import { chmodSync, mkdirSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync, gzipSync } from 'node:zlib';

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
  CREATE INDEX IF NOT EXISTS scans_by_user ON scans (user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id);
  CREATE INDEX IF NOT EXISTS missed_by_scan ON missed (scan_id);
`;
const BRIEF = 'id, user_id AS userId, name, kind, target, site, previous_id AS previousId, status, error, summary, created_at AS createdAt, finished_at AS finishedAt, may_learn AS mayLearn';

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

export function openDatabase(dataDir) {
  if (dataDir !== ':memory:') mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = dataDir === ':memory:' ? dataDir : path.join(dataDir, 'sentinel.sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(TABLES);
  update(db);
  if (file !== ':memory:') chmodSync(file, 0o600);

  const q = (sql) => db.prepare(sql);
  const sql = {
    addUser: q('INSERT INTO users (id, email, password, created_at) VALUES (?, ?, ?, ?)'),
    userByEmail: q('SELECT id, email, password FROM users WHERE email = ?'),
    userById: q('SELECT id, email, password FROM users WHERE id = ?'),
    removeUser: q('DELETE FROM users WHERE id = ?'),
    addSession: q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
    userBySession: q('SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?'),
    removeSession: q('DELETE FROM sessions WHERE token_hash = ?'),
    removeOldSessions: q('DELETE FROM sessions WHERE expires_at <= ?'),
    addScan: q("INSERT INTO scans (id, user_id, name, kind, target, site, previous_id, app_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)"),
    appOf: q('SELECT app_id AS app FROM scans WHERE id = ?'),
    appNamed: q('SELECT app_id AS app FROM scans WHERE user_id = ? AND name = ? COLLATE NOCASE ORDER BY created_at DESC LIMIT 1'),
    setMayLearn: q('UPDATE scans SET may_learn = ? WHERE app_id = (SELECT app_id FROM scans WHERE id = ?)'),
    scan: q(`SELECT ${BRIEF} FROM scans WHERE id = ? AND user_id = ?`),
    scans: q(`SELECT ${BRIEF} FROM scans WHERE user_id = ? ORDER BY created_at DESC, id LIMIT 200`),
    report: q('SELECT report FROM scans WHERE id = ? AND user_id = ?'),
    lastLike: q("SELECT id FROM scans WHERE user_id = ? AND kind = ? AND target = ? AND status = 'done' ORDER BY created_at DESC LIMIT 1"),
    setStatus: q('UPDATE scans SET status = ? WHERE id = ?'),
    finish: q("UPDATE scans SET status = 'done', name = ?, summary = ?, report = ?, finished_at = ? WHERE id = ?"),
    fail: q("UPDATE scans SET status = 'failed', error = ?, finished_at = ? WHERE id = ?"),
    failOpen: q("UPDATE scans SET status = 'failed', error = ?, finished_at = ? WHERE status IN ('waiting', 'running')"),
    setSummary: q('UPDATE scans SET summary = ? WHERE id = ?'),
    answers: q("SELECT key, answer FROM answers WHERE scan_id = ? AND answer <> 'none' ORDER BY key"),
    setAnswer: q(`INSERT INTO answers (scan_id, key, answer, rule, certainty, language, is_serious, given_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (scan_id, key) DO UPDATE SET answer = excluded.answer, rule = excluded.rule, certainty = excluded.certainty, language = excluded.language, is_serious = excluded.is_serious, given_at = excluded.given_at`),
    copyAnswers: q('INSERT INTO answers (scan_id, key, answer, rule, certainty, language, is_serious, given_at) SELECT ?, key, answer, rule, certainty, language, is_serious, given_at FROM answers WHERE scan_id = ?'),
    evidence: q(`SELECT app_id AS app, user_id AS person, key, answer, rule, certainty, language, is_serious AS isSerious
      FROM answers JOIN scans ON scans.id = scan_id WHERE may_learn = 1 ORDER BY given_at, scans.created_at`),
    unused: q("SELECT count(DISTINCT app_id || ' ' || key) AS n FROM answers JOIN scans ON scans.id = scan_id WHERE user_id = ? AND may_learn = 0 AND answer IN ('right', 'wrong')"),
    lessons: q('SELECT id FROM lessons ORDER BY id'),
    addLesson: q('INSERT OR IGNORE INTO lessons (id, chosen_at) VALUES (?, ?)'),
    removeLesson: q('DELETE FROM lessons WHERE id = ?'),
    addMissed: q('INSERT INTO missed (id, scan_id, text, place, created_at) VALUES (?, ?, ?, ?, ?)'),
    missed: q('SELECT missed.id, user_id AS userId, name AS app, text, place, missed.created_at AS createdAt FROM missed JOIN scans ON scans.id = scan_id WHERE may_learn = 1 ORDER BY missed.created_at DESC, missed.id LIMIT 500'),
    missedIn: q('SELECT count(*) AS n FROM missed JOIN scans ON scans.id = scan_id WHERE user_id = ?'),
    removeMissed: q('DELETE FROM missed WHERE id = ?'),
    removeScan: q('DELETE FROM scans WHERE id = ? AND user_id = ?'),
    scanIds: q('SELECT id FROM scans WHERE user_id = ?'),
    countScans: q('SELECT count(*) AS n FROM scans WHERE user_id = ?'),
    emptyPages: q('PRAGMA freelist_count'),
  };
  const pageSize = q('PRAGMA page_size').get().page_size;
  const readScan = (row) => row && { ...row, mayLearn: row.mayLearn === 1, summary: row.summary ? JSON.parse(row.summary) : null };

  return {
    addUser: (u) => sql.addUser.run(u.id, u.email, u.password, Date.now()),
    userByEmail: (email) => sql.userByEmail.get(email),
    userById: (id) => sql.userById.get(id),
    removeUser: (id) => sql.removeUser.run(id),
    addSession: (hash, userId, expiresAt) => {
      sql.removeOldSessions.run(Date.now());
      sql.addSession.run(hash, userId, expiresAt);
    },
    userBySession: (hash) => sql.userBySession.get(hash, Date.now()),
    removeSession: (hash) => sql.removeSession.run(hash),
    addScan: (s) => {
      // Several reports can be about one app: it was checked again, or handed in under the same name.
      const app = (s.previousId ? sql.appOf.get(s.previousId) : sql.appNamed.get(s.userId, s.name))?.app ?? s.id;
      sql.addScan.run(s.id, s.userId, s.name, s.kind, s.target ?? null, s.site ?? null, s.previousId ?? null, app, Date.now());
      // What someone said about a finding still holds in the next report about the same app.
      if (s.previousId) sql.copyAnswers.run(s.id, s.previousId);
    },
    scan: (id, userId) => readScan(sql.scan.get(id, userId)),
    scans: (userId) => sql.scans.all(userId).map(readScan),
    scanIds: (userId) => sql.scanIds.all(userId).map((r) => r.id),
    countScans: (userId) => sql.countScans.get(userId).n,
    // How many bytes new reports can still take: free space on the disk, and what deleted reports left empty in the file.
    room: () => {
      if (file === ':memory:') return Infinity;
      const { blocks, bavail, bsize } = statfsSync(dataDir);
      return blocks ? bavail * bsize + sql.emptyPages.get().freelist_count * pageSize : Infinity;
    },
    report: (id, userId) => {
      const packed = sql.report.get(id, userId)?.report;
      return packed ? JSON.parse(gunzipSync(packed).toString('utf8')) : null;
    },
    lastLike: (userId, kind, target) => sql.lastLike.get(userId, kind, target)?.id ?? null,
    // { key of the finding: right, wrong or fine }
    answers: (id) => Object.fromEntries(sql.answers.all(id).map((r) => [r.key, r.answer])),
    // An answer that is taken back stays as "none", so that the same answer in an older report does not count either.
    setAnswer: (id, key, answer, kind) => sql.setAnswer.run(id, key, answer ?? 'none', kind.rule, kind.certainty, kind.language, Number(kind.isSerious), Date.now()),
    // Holds for the app, in all reports about it.
    setMayLearn: (id, mayLearn) => sql.setMayLearn.run(Number(mayLearn), id),
    // Every answer that SENTINEL may learn from, the oldest first.
    evidence: () => sql.evidence.all(),
    unusedAnswers: (userId) => sql.unused.get(userId).n,
    lessons: () => sql.lessons.all().map((r) => r.id),
    setLesson: (id, isUsed) => (isUsed ? sql.addLesson.run(id, Date.now()) : sql.removeLesson.run(id)),
    addMissed: (m) => sql.addMissed.run(m.id, m.scanId, m.text, m.place, Date.now()),
    missed: () => sql.missed.all(),
    countMissed: (userId) => sql.missedIn.get(userId).n,
    removeMissed: (id) => sql.removeMissed.run(id),
    setSummary: (id, summary) => sql.setSummary.run(JSON.stringify(summary), id),
    setRunning: (id) => sql.setStatus.run('running', id),
    finish: (id, name, summary, report) => sql.finish.run(name, JSON.stringify(summary), gzipSync(JSON.stringify(report)), Date.now(), id),
    fail: (id, error) => sql.fail.run(error, Date.now(), id),
    failOpen: (error) => sql.failOpen.run(error, Date.now()),
    removeScan: (id, userId) => sql.removeScan.run(id, userId).changes > 0,
    close: () => db.close(),
  };
}
