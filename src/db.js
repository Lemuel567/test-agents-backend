// Accounts, sessions and scans in one SQLite file.
import { chmodSync, mkdirSync } from 'node:fs';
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
    status TEXT NOT NULL, error TEXT, summary TEXT, report BLOB, created_at INTEGER NOT NULL, finished_at INTEGER
  ) STRICT;
  CREATE TABLE IF NOT EXISTS hidden (
    scan_id TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE, key TEXT NOT NULL, PRIMARY KEY (scan_id, key)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS scans_by_user ON scans (user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id);
`;
const BRIEF = 'id, user_id AS userId, name, kind, target, site, previous_id AS previousId, status, error, summary, created_at AS createdAt, finished_at AS finishedAt';

export function openDatabase(dataDir) {
  if (dataDir !== ':memory:') mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = dataDir === ':memory:' ? dataDir : path.join(dataDir, 'sentinel.sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(TABLES);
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
    addScan: q("INSERT INTO scans (id, user_id, name, kind, target, site, previous_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?)"),
    scan: q(`SELECT ${BRIEF} FROM scans WHERE id = ? AND user_id = ?`),
    scans: q(`SELECT ${BRIEF} FROM scans WHERE user_id = ? ORDER BY created_at DESC, id LIMIT 200`),
    report: q('SELECT report FROM scans WHERE id = ? AND user_id = ?'),
    lastLike: q("SELECT id FROM scans WHERE user_id = ? AND kind = ? AND target = ? AND status = 'done' ORDER BY created_at DESC LIMIT 1"),
    setStatus: q('UPDATE scans SET status = ? WHERE id = ?'),
    finish: q("UPDATE scans SET status = 'done', name = ?, summary = ?, report = ?, finished_at = ? WHERE id = ?"),
    fail: q("UPDATE scans SET status = 'failed', error = ?, finished_at = ? WHERE id = ?"),
    failOpen: q("UPDATE scans SET status = 'failed', error = ?, finished_at = ? WHERE status IN ('waiting', 'running')"),
    setSummary: q('UPDATE scans SET summary = ? WHERE id = ?'),
    hidden: q('SELECT key FROM hidden WHERE scan_id = ? ORDER BY key'),
    hide: q('INSERT OR IGNORE INTO hidden (scan_id, key) VALUES (?, ?)'),
    unhide: q('DELETE FROM hidden WHERE scan_id = ? AND key = ?'),
    copyHidden: q('INSERT OR IGNORE INTO hidden (scan_id, key) SELECT ?, key FROM hidden WHERE scan_id = ?'),
    removeScan: q('DELETE FROM scans WHERE id = ? AND user_id = ?'),
    scanIds: q('SELECT id FROM scans WHERE user_id = ?'),
  };
  const readScan = (row) => row && { ...row, summary: row.summary ? JSON.parse(row.summary) : null };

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
      sql.addScan.run(s.id, s.userId, s.name, s.kind, s.target ?? null, s.site ?? null, s.previousId ?? null, Date.now());
      // What was marked as "not a problem" stays marked in the next report about the same app.
      if (s.previousId) sql.copyHidden.run(s.id, s.previousId);
    },
    scan: (id, userId) => readScan(sql.scan.get(id, userId)),
    scans: (userId) => sql.scans.all(userId).map(readScan),
    scanIds: (userId) => sql.scanIds.all(userId).map((r) => r.id),
    report: (id, userId) => {
      const packed = sql.report.get(id, userId)?.report;
      return packed ? JSON.parse(gunzipSync(packed).toString('utf8')) : null;
    },
    lastLike: (userId, kind, target) => sql.lastLike.get(userId, kind, target)?.id ?? null,
    hidden: (id) => sql.hidden.all(id).map((r) => r.key),
    setHidden: (id, key, isHidden) => (isHidden ? sql.hide : sql.unhide).run(id, key),
    setSummary: (id, summary) => sql.setSummary.run(JSON.stringify(summary), id),
    setRunning: (id) => sql.setStatus.run('running', id),
    finish: (id, name, summary, report) => sql.finish.run(name, JSON.stringify(summary), gzipSync(JSON.stringify(report)), Date.now(), id),
    fail: (id, error) => sql.fail.run(error, Date.now(), id),
    failOpen: (error) => sql.failOpen.run(error, Date.now()),
    removeScan: (id, userId) => sql.removeScan.run(id, userId).changes > 0,
    close: () => db.close(),
  };
}
