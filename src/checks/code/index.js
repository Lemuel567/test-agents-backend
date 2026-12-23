// Java, Kotlin, C#, Go and Ruby: reads them as functions, and follows what visitors send.
import { createApp, follow, passOn } from './follow.js';
import { FLOW_LANGS, readCode } from './read.js';
import { routesOf } from './routes.js';
import { checkSinks } from './sinks.js';

const ROUNDS = 8;
const LIMIT_MS = 60_000;

export { FLOW_LANGS };

const known = new WeakMap(); // Project → its code, read once for all checks

export function readApp(project) {
  if (!known.has(project)) {
    const app = createApp(project.files.filter((f) => FLOW_LANGS.includes(f.lang) && !f.isTest).map((f) => readCode(f)), project);
    app.routes = routesOf(app, project);
    known.set(project, app);
  }
  return known.get(project);
}

export function checkFlow(app, report) {
  const all = app.infos.flatMap((info) => [...info.functions.filter((fn) => !fn.inner), ...(info.blocks ?? []), ...(info.rest ? [info.rest] : [])]);
  const until = Date.now() + LIMIT_MS;
  let waiting = new Set(all);
  for (let round = 0; round < ROUNDS && waiting.size && Date.now() < until; round++) {
    const next = new Set();
    for (const fn of waiting) follow(app, fn, (s, env) => { for (const changed of passOn(app, s, env)) next.add(changed); });
    waiting = next;
  }
  const seen = new Set();
  for (const fn of all) {
    if (Date.now() > until + LIMIT_MS) break;
    const hit = (rule, line, certainty, note, secrets) => {
      const key = `${rule}|${fn.info.file.path}|${line}`;
      if (seen.has(key)) return;
      seen.add(key);
      report({ rule, file: fn.info.file.path, line, certainty, note, secrets });
    };
    follow(app, fn, (s, env) => checkSinks(s, env, hit));
  }
  return seen;
}
