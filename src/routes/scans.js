import { createWriteStream } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express from 'express';
import { createRateLimit, newId } from '../auth.js';
import { judge } from '../engine/report.js';
import { addressKind, explain, parseAddress } from '../engine/net.js';
import { parseGithubLink } from '../engine/source.js';
import { HttpError } from '../http-error.js';
import { summaryOf } from '../queue.js';
import { toMarkdown } from '../report/markdown.js';

const MOST_OPEN = 3;

export function scanRoutes({ config, db, queue }) {
  const router = express.Router();
  const perHour = createRateLimit({ max: 60, minutes: 60 });

  // Only ever returns scans of the person who asks. Someone else's scan looks like one that does not exist.
  const ownScan = (req) => {
    const scan = db.scan(req.params.id, req.user.id);
    if (!scan) throw new HttpError(404, 'This report does not exist, or it belongs to another account.');
    return scan;
  };
  const brief = ({ userId, summary, ...scan }) => ({ ...scan, ...summary, progress: /^(waiting|running)$/.test(scan.status) ? queue.progressOf(scan.id) : null });

  function checkSite(value) {
    if (!value) return null;
    const url = parseAddress(value);
    if (!url) throw new HttpError(400, 'That does not look like a website address. Example: https://example.com');
    const name = url.hostname.replace(/^\[|\]$/g, '');
    if (!config.allowLocalSites && (name === 'localhost' || (net.isIP(name) && addressKind(name) !== 'public'))) throw new HttpError(400, explain({ code: 'PRIVATE_ADDRESS' }));
    return url.href;
  }

  // What every new check needs, however the app is handed in.
  function checkStart(req, { mayTest, previousId }) {
    if (mayTest !== true) throw new HttpError(400, 'Please confirm that this app is yours or that you have permission to check it.');
    if (queue.openFor(req.user.id) >= MOST_OPEN) throw new HttpError(429, `You already have ${MOST_OPEN} checks waiting or running. Wait until one is finished.`);
    if (perHour.isOver(req.user.id)) throw new HttpError(429, 'You started a lot of checks in the last hour. Take a short break and try again.');
    if (previousId && db.scan(String(previousId), req.user.id)?.status !== 'done') throw new HttpError(400, 'The earlier report to compare with does not exist.');
  }

  function start(req, scan, job) {
    perHour.add(req.user.id);
    const previousId = scan.previousId ?? (scan.target ? db.lastLike(req.user.id, scan.kind, scan.target) : null);
    const previous = previousId ? db.report(previousId, req.user.id) : null;
    db.addScan({ ...scan, previousId, userId: req.user.id });
    // Only what the comparison needs is handed over.
    queue.add({ id: scan.id, userId: req.user.id, job: { ...job, previous: previous && { verdict: previous.verdict, findings: previous.findings.map(({ id, key, check, title, severity, field, total }) => ({ id, key, check, title, severity, field, total })) } } });
    return brief(db.scan(scan.id, req.user.id));
  }

  router.get('/', (req, res) => res.json({ scans: db.scans(req.user.id).map(brief) }));

  router.post('/', express.json({ limit: '10kb' }), (req, res) => {
    const { github, site, mayTest, previousId } = req.body ?? {};
    const address = checkSite(site);
    const repo = github ? parseGithubLink(github) : null;
    if (github && !repo) throw new HttpError(400, 'That does not look like a GitHub link. Example: https://github.com/owner/project');
    if (!repo && !address) throw new HttpError(400, 'Add a GitHub link or a website address.');
    checkStart(req, { mayTest, previousId });
    const id = newId();
    const name = repo ? repo.repo : new URL(address).host;
    const target = repo ? `https://github.com/${repo.owner}/${repo.repo}${repo.ref ? `/tree/${repo.ref}` : ''}` : address;
    res.status(201).json({ scan: start(req, { id, name, kind: repo ? 'github' : 'site', target, site: repo ? address : null, previousId }, { ...(repo && { github: repo }), site: address, name }) });
  });

  router.post('/upload', async (req, res) => {
    const { name: given = '', site, mayTest, previousId } = req.query;
    const address = checkSite(site);
    checkStart(req, { mayTest: mayTest === '1', previousId });
    const id = newId();
    const zip = path.join(queue.uploads, `${id}.zip`);
    try {
      await receive(req, zip, config.maxUpload);
    } catch (err) {
      await rm(zip, { force: true });
      res.set('Connection', 'close');
      throw err;
    }
    const name = String(given).replace(/\.zip$/i, '').replace(/[^\p{L}\p{N} ._()-]+/gu, ' ').trim().slice(0, 80) || 'Your app';
    try {
      res.status(201).json({ scan: start(req, { id, name, kind: 'zip', site: address, previousId }, { zip, site: address, name }) });
    } catch (err) {
      await rm(zip, { force: true });
      throw err;
    }
  });

  router.get('/:id', (req, res) => res.json({ scan: brief(ownScan(req)) }));

  const reportOf = (req) => {
    const { id } = ownScan(req);
    const report = db.report(id, req.user.id);
    if (!report) throw new HttpError(404, 'There is no report yet.');
    return judge(report, db.hidden(id));
  };
  router.get('/:id/report', (req, res) => res.json({ report: reportOf(req) }));
  router.get('/:id/report.md', (req, res) => {
    const report = reportOf(req);
    res.attachment(`${report.app.name.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'app'}-report.md`).type('text/markdown').send(toMarkdown(report));
  });

  // Marks a finding as "not a problem", or takes that back.
  router.put('/:id/hidden', express.json({ limit: '2kb' }), (req, res) => {
    const { key, hidden } = req.body ?? {};
    const report = reportOf(req);
    if (typeof hidden !== 'boolean' || !report.findings.some((f) => f.key === key)) throw new HttpError(400, 'This finding is not in the report.');
    db.setHidden(req.params.id, key, hidden);
    const { findings, ...rest } = judge(report, db.hidden(req.params.id));
    db.setSummary(req.params.id, summaryOf({ ...rest, findings }));
    res.json({ fields: rest.fields, counts: rest.counts, verdict: rest.verdict, together: rest.together, hidden: rest.hidden });
  });

  router.delete('/:id', (req, res) => {
    const { id } = ownScan(req);
    queue.stop(id);
    db.removeScan(id, req.user.id);
    res.status(204).end();
  });
  return router;
}

// Writes the upload to a private file and stops as soon as it is too large.
async function receive(req, file, most) {
  const tooLarge = () => new HttpError(413, `The ZIP is larger than ${Math.round(most / 1024 / 1024)} MB. Leave out folders such as node_modules and try again.`);
  if (Number(req.headers['content-length']) > most) throw tooLarge();
  let size = 0;
  const limit = new Transform({
    transform(chunk, encoding, done) {
      size += chunk.length;
      if (size > most) done(tooLarge());
      else done(null, chunk);
    },
  });
  try {
    await pipeline(req, limit, createWriteStream(file, { flags: 'wx', mode: 0o600 }));
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'The upload was interrupted. Please try again.');
  }
  const handle = await open(file);
  const { buffer } = await handle.read(Buffer.alloc(4), 0, 4, 0);
  await handle.close();
  if (buffer.readUInt16BE(0) !== 0x504b) throw new HttpError(400, 'This is not a ZIP file. Put your project folder in a ZIP and send that.');
}
