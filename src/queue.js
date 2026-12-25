// Runs the checks one after another, a few at a time, each in its own process.
import { fork } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFile } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lessonsInUse, study } from './engine/learn.js';
import { judge } from './engine/report.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// SENTINEL's own program, without the settings and the data that may lie next to it.
const PROGRAM = [path.join(ROOT, 'src', '*'), path.join(ROOT, 'node_modules', '*'), path.join(ROOT, 'package.json')];
// Newer versions of Node close the network too, unless they are told otherwise.
const ALLOW_NET = process.allowedNodeEnvironmentFlags.has('--allow-net') ? ['--allow-net'] : [];
// The worker reads code from strangers, so it gets none of the server's other settings.
const PASS_ON = /^(PATH|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|TEMP|TMP|TMPDIR|SYSTEMROOT|PROGRAMFILES(\(X86\))?|LANG|SENTINEL_\w+|PLAYWRIGHT_BROWSERS_PATH|(HTTPS?|NO|ALL)_PROXY|NODE_USE_ENV_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_(FILE|DIR))$/i;

export function createQueue({ db, config, workerFile = new URL('./worker.js', import.meta.url) }) {
  const uploads = config.uploadDir;
  mkdirSync(uploads, { recursive: true, mode: 0o700 });
  // Left over from an earlier run.
  for (const name of readdirSync(uploads)) rmSync(path.join(uploads, name), { force: true });
  db.failOpen('The server was restarted during this check. Please start it again.');

  const waiting = [];
  const running = new Map();
  const leaving = new Set();
  let isClosed = false;

  const next = () => {
    while (!isClosed && running.size < config.maxRunning) {
      // One check per person at a time, so that nobody can fill the queue for everyone else.
      const busy = new Set([...running.values()].map((r) => r.entry.userId));
      const i = waiting.findIndex((e) => !busy.has(e.userId));
      if (i < 0) return;
      start(waiting.splice(i, 1)[0]);
    }
  };

  // The worker stops by itself when the line to it is cut, and closes its browser first. A stuck one is stopped from here.
  function letGo(child) {
    if (!child.connected) return;
    leaving.add(child);
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000).unref();
    child.once('exit', () => {
      clearTimeout(timer);
      leaving.delete(child);
    });
    child.disconnect();
  }

  function start(entry) {
    const run = { entry, child: null, check: null, percent: 0, step: 'Starting', isDone: false };
    const skip = []; // Checks that got stuck on this app or crashed, as { id, why }
    const chosen = db.lessons();
    const lessons = chosen.length ? lessonsInUse(study(db.evidence()), chosen) : [];
    let silence = null;
    running.set(entry.id, run);
    db.setRunning(entry.id);
    // The upload is gone before the result is there. Windows keeps a file that is still being read until the check has stopped.
    const removeUpload = () => {
      if (!entry.job.zip) return;
      try {
        rmSync(entry.job.zip, { force: true });
      } catch {
        run.child.once('exit', () => rm(entry.job.zip, { force: true }).catch((err) => console.error('An upload could not be deleted:', err)));
      }
    };
    const finish = (write) => {
      if (run.isDone) return;
      run.isDone = true;
      clearTimeout(timer);
      clearTimeout(silence);
      removeUpload();
      try {
        write();
      } catch (err) {
        console.error('A result could not be saved:', err);
        try {
          db.fail(entry.id, 'The report could not be saved on this server. Please try again later.');
        } catch {
          // The next start of the server closes this check.
        }
      }
      letGo(run.child);
      running.delete(entry.id);
      next();
    };
    const timer = setTimeout(() => finish(() => db.fail(entry.id, `This check took longer than ${config.maxMinutes} minutes and was stopped. Try sending only the part you want checked.`)), config.maxMinutes * 60_000);
    run.stop = () => finish(() => {});

    // One check that gets stuck or crashes should not cost the whole report: everything starts again without it.
    const goOnWithout = (why) => {
      if (run.isDone || !run.check || skip.length >= 3) return false;
      console.error(`The check "${run.check}" was left out. ${why}`);
      skip.push({ id: run.check, why });
      const old = run.child;
      launch();
      old.kill('SIGKILL');
      return true;
    };
    const listen = () => {
      clearTimeout(silence);
      silence = setTimeout(() => goOnWithout('It took too long on this app and was stopped, so what it looks for was not checked.'), config.maxSilence * 1000).unref();
    };
    function launch() {
      const flags = [`--max-old-space-size=${config.checkMemory}`, '--disable-warning=ExperimentalWarning'];
      // Locked in, a check can read the program and this upload. It cannot read the accounts, write files or start other programs.
      if (config.lockChecks) flags.push('--permission', ...ALLOW_NET, ...[...PROGRAM, fileURLToPath(workerFile), entry.job.zip].filter(Boolean).map((file) => `--allow-fs-read=${file}`));
      const child = fork(workerFile, [], {
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'], serialization: 'advanced', execArgv: flags,
        env: Object.fromEntries(Object.entries(process.env).filter(([name]) => PASS_ON.test(name))),
      });
      // When the memory runs out, Linux should end this check and not the server.
      if (process.platform === 'linux' && child.pid) writeFile(`/proc/${child.pid}/oom_score_adj`, '1000', () => {});
      Object.assign(run, { child, check: null });
      const isOver = () => run.isDone || run.child !== child;
      listen();
      child.on('message', (message) => {
        if (isOver()) return;
        listen();
        if (message.type === 'progress') Object.assign(run, { percent: Math.max(run.percent, message.percent), step: message.step, check: message.check ?? null });
        else if (message.type === 'done') finish(() => db.finish(entry.id, message.report.app.name, summaryOf(judge(message.report, db.answers(entry.id))), message.report));
        else if (message.type === 'failed') finish(() => db.fail(entry.id, message.error));
      });
      child.on('error', (err) => {
        if (isOver()) return;
        console.error('A check could not be started:', err);
        finish(() => db.fail(entry.id, 'The check could not be started. Please try again.'));
      });
      child.on('exit', (code, signal) => {
        const isOutOfMemory = code === 134 || signal === 'SIGABRT' || signal === 'SIGKILL';
        if (isOver() || goOnWithout(`${isOutOfMemory ? 'It needed more memory for this app than this server gives a check' : 'It crashed on this app'}, so what it looks for was not checked.`)) return;
        finish(() => db.fail(entry.id, 'The check stopped because the app is too large for this server. Try sending a smaller part of it.'));
      });
      child.send({ job: entry.job, options: { allowLocal: config.allowLocalSites, skip, lessons, maxZip: config.maxUpload } }, (err) => err && child.emit('error', err));
    }
    launch();
  }

  return {
    uploads,
    // entry: { id, userId, job }
    add(entry) {
      waiting.push(entry);
      next();
    },
    waiting: () => waiting.length,
    openFor: (userId) => waiting.filter((e) => e.userId === userId).length + [...running.values()].filter((r) => r.entry.userId === userId).length,
    progressOf(id) {
      const run = running.get(id);
      if (run) return { percent: run.percent, step: run.step };
      const place = waiting.findIndex((e) => e.id === id);
      return place < 0 ? null : { percent: 0, step: place ? `Waiting. ${place} ${place === 1 ? 'check is' : 'checks are'} ahead of this one` : 'Waiting to start' };
    },
    stop(id) {
      const i = waiting.findIndex((e) => e.id === id);
      if (i >= 0) {
        const [entry] = waiting.splice(i, 1);
        if (entry.job.zip) rmSync(entry.job.zip, { force: true });
      }
      running.get(id)?.stop();
    },
    close() {
      isClosed = true;
      for (const run of running.values()) run.stop();
      for (const child of leaving) child.kill('SIGKILL');
    },
  };
}

// The part of a report that the list of reports shows.
export function summaryOf(report) {
  return { verdict: report.verdict, counts: report.counts, fields: report.fields.map(({ id, score, total }) => ({ id, score, total })), files: report.app.files, site: report.app.site?.url ?? null };
}
