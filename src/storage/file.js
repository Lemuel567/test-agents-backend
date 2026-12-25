// Keeps everything in one SQLite file: on someone's own computer, or on a server with a disk that lasts.
import { chmodSync, mkdirSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openFile(dataDir, tables, update) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, 'sentinel.sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(tables);
  update(db);
  chmodSync(file, 0o600);

  const prepared = new Map();
  const q = (sql) => {
    if (!prepared.has(sql)) prepared.set(sql, db.prepare(sql));
    return prepared.get(sql);
  };
  const pageSize = q('PRAGMA page_size').get().page_size;
  return {
    rows: async (sql, ...values) => q(sql).all(...values),
    run: async (sql, ...values) => Number(q(sql).run(...values).changes),
    // Nothing is awaited in here, so nobody else's changes end up in between.
    async together(steps) {
      db.exec('BEGIN');
      try {
        for (const [sql, ...values] of steps) q(sql).run(...values);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    // Free space on the disk, and what deleted reports left empty in the file.
    async room() {
      const { blocks, bavail, bsize } = statfsSync(dataDir);
      return blocks ? bavail * bsize + q('PRAGMA freelist_count').get().freelist_count * pageSize : Infinity;
    },
    close: async () => db.close(),
  };
}
