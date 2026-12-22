// SQLite persistence for jobs and findings.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,              -- queued | running | done | error
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  engagement_json TEXT NOT NULL,     -- validated scope / authorization / limits
  modules_json TEXT NOT NULL,        -- which analyzers were selected
  progress_json TEXT,                -- per-analyzer status
  summary_json TEXT,                 -- counts by severity, risk rating
  error TEXT
);

CREATE TABLE IF NOT EXISTS findings (
  pk INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL,
  finding_id TEXT NOT NULL,
  severity TEXT NOT NULL,
  confidence TEXT NOT NULL,
  analyzer TEXT NOT NULL,
  finding_json TEXT NOT NULL,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_findings_job ON findings(job_id);
`);

export function createJob({ id, engagement, modules }) {
  db.prepare(
    `INSERT INTO jobs (id, status, created_at, engagement_json, modules_json, progress_json)
     VALUES (?, 'queued', ?, ?, ?, ?)`,
  ).run(id, new Date().toISOString(), JSON.stringify(engagement), JSON.stringify(modules), JSON.stringify({}));
  return getJob(id);
}

export function setJobStatus(id, status, extra = {}) {
  const cols = ['status = ?'];
  const vals = [status];
  if (status === 'running' && !extra.skipStarted) {
    cols.push('started_at = ?');
    vals.push(new Date().toISOString());
  }
  if (status === 'done' || status === 'error') {
    cols.push('finished_at = ?');
    vals.push(new Date().toISOString());
  }
  if (extra.error !== undefined) {
    cols.push('error = ?');
    vals.push(extra.error);
  }
  if (extra.summary !== undefined) {
    cols.push('summary_json = ?');
    vals.push(JSON.stringify(extra.summary));
  }
  vals.push(id);
  db.prepare(`UPDATE jobs SET ${cols.join(', ')} WHERE id = ?`).run(...vals);
}

export function setProgress(id, progress) {
  db.prepare('UPDATE jobs SET progress_json = ? WHERE id = ?').run(JSON.stringify(progress), id);
}

export function addFinding(jobId, finding) {
  db.prepare(
    `INSERT INTO findings (job_id, finding_id, severity, confidence, analyzer, finding_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(jobId, finding.id, finding.severity, finding.confidence, finding.analyzer, JSON.stringify(finding));
}

function rowToJob(row) {
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    engagement: JSON.parse(row.engagement_json),
    modules: JSON.parse(row.modules_json),
    progress: row.progress_json ? JSON.parse(row.progress_json) : {},
    summary: row.summary_json ? JSON.parse(row.summary_json) : null,
    error: row.error || null,
  };
}

export function getJob(id) {
  return rowToJob(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id));
}

export function listJobs(limit = 50) {
  return db
    .prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?')
    .all(limit)
    .map(rowToJob);
}

export function getFindings(jobId) {
  return db
    .prepare('SELECT finding_json FROM findings WHERE job_id = ? ORDER BY pk ASC')
    .all(jobId)
    .map((r) => JSON.parse(r.finding_json));
}
