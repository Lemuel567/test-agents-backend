// Java, Kotlin, C#, Go and Ruby: reads them as functions, and follows what visitors send.
import { until } from '../../engine/time.js';
import { createGuard } from '../guard.js';
import { keepHandOver } from '../hand-over.js';
import { named } from '../text/reading.js';
import { checkAnswers } from './answers.js';
import { checkBusiness } from './business.js';
import { createApp, follow, handOver, passOn } from './follow.js';
import { checkHabits, checkMoneyTypes, checkShared } from './habits.js';
import { checkComparisons, checkUnreachable } from './logic.js';
import { checkPasswords } from './passwords.js';
import { watchRandom } from './random.js';
import { FLOW_LANGS, readCode } from './read.js';
import { routesOf } from './routes.js';
import { codeOfPage, isServerPage } from './server-pages.js';
import { checkShape, checkUnused } from './shape.js';
import { checkSinks } from './sinks.js';
import { codeOf } from './text.js';

const ROUNDS = 25; // A value that goes through more functions than this is lost sight of.
const LIMIT_MS = 60_000;
const PER_FUNCTION = [checkShape, checkPasswords, checkAnswers, checkHabits, checkBusiness, checkUnreachable, checkComparisons];
const PER_FILE = [checkUnused, checkShared, checkMoneyTypes];

export { FLOW_LANGS };

const known = new WeakMap(); // Project → its code, read once for all checks

export function readApp(project) {
  if (!known.has(project)) {
    const files = project.files.filter((f) => !f.isTest);
    const pages = files.filter(isServerPage).map((f) => codeOfPage(f, project)).filter(Boolean);
    const guard = createGuard();
    const app = createApp([...files.filter((f) => FLOW_LANGS.includes(f.lang)), ...pages].map((f) => guard.run(f.path, () => readCode(f))).filter(Boolean), project);
    app.guard = guard;
    app.routes = routesOf(app, project);
    app.serverLangs = new Set(app.routes.map((r) => project.byPath.get(r.file)?.lang)); // Languages in which the app answers visitors
    known.set(project, app);
  }
  return known.get(project);
}

const partsOf = (info) => [...info.functions.filter((fn) => !fn.inner), ...(info.blocks ?? []), ...(info.rest ? [info.rest] : [])];

// Returns what was reported where, and whether there was time for all of it.
export function checkFlow(app, report) {
  const all = app.infos.flatMap(partsOf);
  const end = until(LIMIT_MS);
  let waiting = new Set(all);
  for (let round = 0; round < ROUNDS && waiting.size && Date.now() < end; round++) {
    const next = new Set();
    for (const fn of waiting) {
      if (Date.now() > end) break;
      app.guard.run(fn.info.file.path, () => follow(app, fn, (s, env) => {
        for (const changed of passOn(app, s, env)) next.add(changed);
        if (!fn.info.file.isPage) handOver(app, s, env);
      }));
    }
    waiting = next;
  }
  const isWhole = Date.now() < end;
  // The same values can be shown by a template in another language: Thymeleaf, Razor.
  for (const h of app.handed) {
    const { fn } = h;
    const names = [...codeOf(fn).matchAll(/["']([\w./-]{2,80})["']/g)].map((m) => m[1]).filter((x) => x !== h.name);
    keepHandOver(app.project, { views: [...names, fn.name], name: h.name, from: named(h.input, ''), file: h.file, line: h.line });
  }
  const lastEnd = until(LIMIT_MS);
  const seen = new Set();
  const hitIn = (info) => (rule, line, certainty, note, secrets, path = info.file.path) => {
    const key = `${rule}|${path}|${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    report({ rule, file: path, line, certainty, note, secrets });
  };
  for (const info of app.infos) {
    const hit = hitIn(info);
    for (const fn of partsOf(info)) {
      if (Date.now() > lastEnd) return { seen, isWhole: false };
      app.guard.run(info.file.path, () => {
        const watch = watchRandom(app, fn, hit);
        follow(app, fn, (s, env) => {
          checkSinks(s, env, hit);
          watch?.(s, env);
        });
        for (const check of PER_FUNCTION) check(app, fn, hit);
      });
    }
    app.guard.run(info.file.path, () => { for (const check of PER_FILE) check(app, info, hit); });
  }
  // The values of all statements need a lot of memory. The later checks only look at some of them, and read those again.
  for (const info of app.infos) for (const s of info.statements) s.seq = s.parts = undefined;
  return { seen, isWhole };
}
