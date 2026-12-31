import { createWriteStream } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express from 'express';
import { AI_CHECK } from '../ai/answers.js';
import { createRateLimit, isOwner, newId } from '../auth.js';
import { ANSWERS, kindOf } from '../engine/learn.js';
import { maskSecrets } from '../engine/mask.js';
import { inTodaysWords, judge } from '../engine/report.js';
import { addressKind, explain, parseAddress } from '../engine/net.js';
import { parseGithubLink } from '../engine/source.js';
import { HttpError } from '../http-error.js';
import { summaryOf } from '../queue.js';
import { toMarkdown } from '../report/markdown.js';
import { mayUseAi } from './ai.js';

const MOST_OPEN = 3;
const MOST_MISSED = 200;

export function scanRoutes({ config, db, queue }) {
  const router = express.Router();
  const perHour = createRateLimit({ max: 60, minutes: 60 });
  const withAiToday = createRateLimit({ max: config.ai?.perDay ?? 0, minutes: 24 * 60 });
  const arriving = new Set(); // Checks on their way into the queue, as { userId }. They count as well, or many uploads at once could fill the disk.

  // Only ever returns scans of the person who asks. Someone else's scan looks like one that does not exist.
  const ownScan = async (req) => {
    const scan = await db.scan(req.params.id, req.user.id);
    if (!scan) throw new HttpError(404, 'This report does not exist, or it belongs to another account.');
    return scan;
  };
  const brief = ({ userId, summary, ...scan }) => ({ ...scan, ...inTodaysWords(summary), progress: /^(waiting|running)$/.test(scan.status) ? queue.progressOf(scan.id) : null });

  function checkSite(value) {
    if (!value) return null;
    const url = parseAddress(value);
    if (!url) throw new HttpError(400, 'That does not look like a website address. Example: https://example.com');
    const name = url.hostname.replace(/^\[|\]$/g, '');
    if (!config.allowLocalSites && (name === 'localhost' || (net.isIP(name) && addressKind(name) !== 'public'))) throw new HttpError(400, explain({ code: 'PRIVATE_ADDRESS' }));
    return url.href;
  }

  // What every new check needs, however the app is handed in. "work" then has to bring it into the queue.
  async function enter(req, { mayTest, previousId, withAi }, work) {
    const place = { userId: req.user.id };
    if (mayTest !== true) throw new HttpError(400, 'Please confirm that this app is yours or that you have permission to check it.');
    if (queue.openFor(req.user.id) + [...arriving].filter((p) => p.userId === req.user.id).length >= MOST_OPEN) throw new HttpError(429, `You already have ${MOST_OPEN} checks waiting or running. Wait until one is finished.`);
    if (withAi && !mayUseAi(config, req.user)) throw new HttpError(403, 'You cannot use an AI model on this server.');
    if (withAi && !isOwner(config, req.user) && withAiToday.isOver(req.user.id)) throw new HttpError(429, `An AI model has read ${config.ai.perDay} of your apps today, and more is not possible. Hand this one in without it, or try again tomorrow.`);
    if (perHour.isOver(req.user.id)) throw new HttpError(429, 'You started a lot of checks in the last hour. Take a short break and try again.');
    // It counts from here on, before anything is awaited. So many requests at once do not slip through.
    arriving.add(place);
    try {
      if (previousId && (await db.scan(String(previousId), req.user.id))?.status !== 'done') throw new HttpError(400, 'The earlier report to compare with does not exist.');
      if ((await db.countScans(req.user.id)) >= config.maxReports) throw new HttpError(409, `You have ${config.maxReports} reports, and an account cannot keep more on this server. Delete some that you no longer need.`);
      if (queue.waiting() + arriving.size > config.maxWaiting) throw new HttpError(503, 'A lot of people are checking apps at the moment. Try again in a few minutes.');
      if ((await db.room()) < config.minRoom) throw new HttpError(507, 'This server is full, so it cannot make new reports at the moment. Please try again later.');
      await work((entry) => {
        arriving.delete(place);
        queue.add(entry);
      });
    } finally {
      arriving.delete(place);
    }
  }

  async function start(req, { withAi, ...scan }, job, addToQueue) {
    perHour.add(req.user.id);
    if (withAi) withAiToday.add(req.user.id);
    const previousId = scan.previousId ?? (scan.target ? await db.lastLike(req.user.id, scan.kind, scan.target) : null);
    const previous = previousId ? await db.report(previousId, req.user.id) : null;
    // When an app is checked again, the box shows the earlier choice. So an empty one then takes the permission back.
    const mayLearn = scan.mayLearn || scan.previousId ? scan.mayLearn : null;
    await db.addScan({ ...scan, previousId, userId: req.user.id, mayLearn });
    // Only what the comparison needs is handed over. An AI model gets its earlier findings back, to look at them again.
    const brief = ({ id, key, check, title, severity, field, total, why, fix, places }) => ({ id, key, check, title, severity, field, total, ...(withAi && check === AI_CHECK && { why, fix, places: places.map(({ file, url }) => ({ file, url })) }) });
    addToQueue({ id: scan.id, userId: req.user.id, withAi, isOwner: isOwner(config, req.user), job: { ...job, previous: previous && { verdict: previous.verdict, findings: previous.findings.map(brief) } } });
  }
  const answerWith = async (req, res, id) => res.status(201).json({ scan: brief(await db.scan(id, req.user.id)) });

  router.get('/', async (req, res) => res.json({ scans: (await db.scans(req.user.id)).map(brief) }));

  router.post('/', express.json({ limit: '10kb' }), async (req, res) => {
    const { github, site, mayTest, mayLearn, withAi, previousId } = req.body ?? {};
    const address = checkSite(site);
    const repo = github ? parseGithubLink(github) : null;
    if (github && !repo) throw new HttpError(400, 'That does not look like a GitHub link. Example: https://github.com/owner/project');
    if (!repo && !address) throw new HttpError(400, 'Add a GitHub link or a website address.');
    const id = newId();
    const name = repo ? repo.repo : new URL(address).host;
    const target = repo ? `https://github.com/${repo.owner}/${repo.repo}${repo.ref ? `/tree/${repo.ref}` : ''}` : address;
    await enter(req, { mayTest, previousId, withAi: withAi === true }, (addToQueue) => start(req, { id, name, kind: repo ? 'github' : 'site', target, site: repo ? address : null, previousId, mayLearn: mayLearn === true, withAi: withAi === true }, { ...(repo && { github: repo }), site: address, name }, addToQueue));
    await answerWith(req, res, id);
  });

  router.post('/upload', async (req, res) => {
    const { name: given = '', site, mayTest, mayLearn, withAi, previousId } = req.query;
    const address = checkSite(site);
    const id = newId();
    const zip = path.join(queue.uploads, `${id}.zip`);
    const name = String(given).replace(/\.zip$/i, '').replace(/[^\p{L}\p{N} ._()-]+/gu, ' ').trim().slice(0, 80) || 'Your app';
    await enter(req, { mayTest: mayTest === '1', previousId, withAi: withAi === '1' }, async (addToQueue) => {
      try {
        await receive(req, zip, config.maxUpload);
        await start(req, { id, name, kind: 'zip', site: address, previousId, mayLearn: mayLearn === '1', withAi: withAi === '1' }, { zip, site: address, name }, addToQueue);
      } catch (err) {
        await rm(zip, { force: true });
        res.set('Connection', 'close');
        throw err;
      }
    });
    await answerWith(req, res, id);
  });

  router.get('/:id', async (req, res) => res.json({ scan: brief(await ownScan(req)) }));

  const reportOf = async (req) => {
    const { id } = await ownScan(req);
    const report = await db.report(id, req.user.id);
    if (!report) throw new HttpError(404, 'There is no report yet.');
    return judge(report, await db.answers(id));
  };
  router.get('/:id/report', async (req, res) => res.json({ report: await reportOf(req) }));
  router.get('/:id/report.md', async (req, res) => {
    const report = await reportOf(req);
    res.attachment(`${report.app.name.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'app'}-report.md`).type('text/markdown').send(toMarkdown(report));
  });

  // What someone says about a finding: right, wrong, or fine in this app. Null takes an answer back.
  router.put('/:id/answers', express.json({ limit: '2kb' }), async (req, res) => {
    const { key, answer = null } = req.body ?? {};
    const report = await reportOf(req);
    const finding = report.findings.find((f) => f.key === key);
    if (!finding) throw new HttpError(400, 'This finding is not in the report.');
    if (answer !== null && !ANSWERS.includes(answer)) throw new HttpError(400, `An answer is one of these: ${ANSWERS.join(', ')}.`);
    await db.setAnswer(req.params.id, key, answer, kindOf(finding));
    const judged = judge(report, await db.answers(req.params.id));
    await db.setSummary(req.params.id, summaryOf(judged));
    const { fields, counts, verdict, together, hidden, answers } = judged;
    res.json({ fields, counts, verdict, together, hidden, answers });
  });

  // Whether SENTINEL may learn from the answers about this app. It holds for all reports about it.
  router.put('/:id/learning', express.json({ limit: '2kb' }), async (req, res) => {
    const { mayLearn } = req.body ?? {};
    const { id } = await ownScan(req);
    if (typeof mayLearn !== 'boolean') throw new HttpError(400, 'Say yes or no.');
    await db.setMayLearn(id, mayLearn);
    res.json({ scan: brief(await db.scan(id, req.user.id)) });
  });

  // A flaw that SENTINEL should have found. It goes on the list for new rules.
  router.post('/:id/missed', express.json({ limit: '10kb' }), async (req, res) => {
    const { mayLearn, id } = await ownScan(req);
    const read = (value, most) => (typeof value === 'string' ? maskSecrets(value.trim().slice(0, most)) : '');
    const [text, place] = [read(req.body?.text, 1000), read(req.body?.place, 300)];
    if (!mayLearn) throw new HttpError(403, 'First allow SENTINEL to learn from this app.');
    if (text.length < 10) throw new HttpError(400, 'Describe the flaw in a few words, so that a rule can be made from it.');
    if ((await db.countMissed(req.user.id)) >= MOST_MISSED) throw new HttpError(429, 'You have a lot of notes on the list already. Remove some of them first.');
    await db.addMissed({ id: newId(), scanId: id, text, place: place || null });
    res.status(201).json({ ok: true });
  });

  router.delete('/:id', async (req, res) => {
    const { id } = await ownScan(req);
    queue.stop(id);
    await db.removeScan(id, req.user.id);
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
