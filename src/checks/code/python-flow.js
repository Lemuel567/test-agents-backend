// Python with the engine that follows input in the other languages. text/python-app.js knows which function of the app a name means.
import { until } from '../../engine/time.js';
import { createApp, follow, passOn } from './follow.js';
import { createForms } from './python-forms.js';
import { watchRandom } from './random.js';
import { readCode } from './read.js';
import { checkSinks } from './sinks.js';

const ROUNDS = 25; // A value that goes through more functions than this is lost sight of.
const LIMIT_MS = 60_000;
const NONE = new Set();
// Of these, only the worse one is told when both are found in the same line.
const WORSE = new Map([['sql-string-building', 'sql-injection'], ['command-string-building', 'command-injection'], ['code-from-text', 'code-from-input'], ['html-from-variable', 'xss-from-input']]);

// pythonApp: what createPythonApp() returned. Reports what input reaches in each file.
export function followPython(project, pythonApp, guard, report) {
  const flows = new Map(); // Path → the same file, read for the engine
  const flowOf = new Map(); // Function of python-app.js → the same function there
  for (const [path, own] of pythonApp.files) {
    const info = guard.run(path, () => readCode(own.file, 'python'));
    if (!info) continue;
    info.own = own;
    flows.set(path, info);
    const byLine = new Map(info.functions.map((f) => [f.line, f]));
    for (const fn of own.functions) {
      const flow = byLine.get(fn.line);
      if (flow?.name !== fn.name) continue;
      flow.own = fn;
      flow.route = fn.route;
      flow.entries = new Map([...fn.entry].map(([name, input]) => [name, { ...input, safeFor: NONE }]));
      flowOf.set(fn, flow);
    }
    info.outside = { name: '', params: [], owner: null, start: -1, end: own.lines.length }; // Code outside functions
  }

  const app = createApp([...flows.values()], project, find);
  app.usesMongo = /\b(?:pymongo|flask_pymongo|motor|mongoengine)\b/.test(project.codeText);
  app.constantIn = constantIn;
  app.formAt = createForms(pythonApp);

  // The function of the app that is called at step n of a value
  function find(v, n, around) {
    const step = n === 0 ? v : v.steps[n - 1];
    if (!step.args || v.kind !== 'name') return [];
    const { own: info } = around.info;
    const fn = around.own ?? around.info.outside;
    const steps = v.steps.slice(0, n);
    const names = [v.name, ...steps.map((x) => x.name)];
    const calls = [v, ...steps].slice(0, -1).flatMap((x, k) => (n > 0 && (x.args || x.index) ? [k] : []));
    let found = [];
    if (!calls.length) found = pythonApp.resolveAll(info, fn, names.join('.'));
    else if (calls.length === 1 && calls[0] === n - 1) { // Reader(request).read("c"), super().read("c")
      const before = names.slice(0, -1).join('.');
      for (const name of before === 'super' ? fn.owner?.bases ?? [] : [before]) {
        const cls = found.length ? null : pythonApp.classNamed(info, name);
        found = cls ? [pythonApp.methodOf(cls.info, cls.cls, step.name)].filter(Boolean) : found;
      }
    }
    if (!found.length && calls.length) found = pythonApp.resolveAll(info, fn, `?.${step.name}`); // Only when no other function in the app has this name
    return found.map((x) => flowOf.get(x.fn)).filter((flow) => flow && flow !== around);
  }

  // settings.TABLE, or TABLE from another file
  function constantIn(info, name) {
    info.others ??= new Map();
    if (!info.others.has(name)) {
      const field = constantFrom(info.own, name.split('.'), 0);
      info.others.set(name, field && { ...field, isElsewhere: true });
    }
    return info.others.get(name);
  }
  function constantFrom(own, parts, depth) {
    for (let n = parts.length; n > 0 && depth < 5; n--) {
      const target = own.imports.get(parts.slice(0, n).join('.'));
      if (!target) continue;
      const rest = [target.name, ...parts.slice(n)].filter(Boolean);
      const there = flows.get(target.path);
      return rest.length === 1 ? there?.constants?.get(rest[0]) ?? (there && constantFrom(there.own, rest, depth + 1)) : null;
    }
    for (const path of parts.length === 1 && depth < 5 ? own.stars : []) {
      const found = flows.get(path)?.constants?.get(parts[0]);
      if (found) return found;
    }
    return null;
  }

  // --- What goes where ---
  const partsOf = (info) => [...info.functions, ...(info.rest ? [info.rest] : [])];
  const end = until(LIMIT_MS);
  let waiting = new Set(app.infos.flatMap(partsOf));
  for (let round = 0; round < ROUNDS && waiting.size && Date.now() < end; round++) {
    const next = new Set();
    for (const fn of waiting) {
      if (Date.now() > end) break;
      guard.run(fn.info.file.path, () => follow(app, fn, (s, env) => {
        for (const changed of passOn(app, s, env)) next.add(changed);
      }));
      for (const inner of fn.info.functions) if (inner.inner && inner.from > fn.from && inner.to <= fn.to && round > 0) next.add(inner); // It may know more now.
    }
    waiting = next;
  }

  const isWhole = Date.now() < end;
  const lastEnd = until(LIMIT_MS);
  for (const info of app.infos) {
    const found = new Map(); // Rule and line → what to report
    const opens = new Set(); // Functions that open a file whose path is not checked
    let now = null;
    const hit = (rule, line, certainty, note, secrets) => {
      if (rule === 'path-traversal') opens.add(now);
      const key = `${rule}|${line}`;
      if (!found.has(key)) found.set(key, { rule, file: info.file.path, line, certainty, note, secrets });
    };
    for (const fn of partsOf(info)) {
      if (Date.now() > lastEnd) return false;
      now = fn;
      guard.run(info.file.path, () => {
        const watch = watchRandom(app, fn, hit);
        follow(app, fn, (s, env) => {
          checkSinks(s, env, hit);
          watch?.(s, env);
        });
        if (fn.asked && !opens.has(fn)) hit('path-traversal', fn.asked.line, 'potential', fn.asked.note);
      });
    }
    for (const h of found.values()) if (!found.has(`${WORSE.get(h.rule)}|${h.line}`)) report(h);
    for (const s of info.statements) s.seq = s.parts = undefined; // They need a lot of memory.
  }
  return isWhole;
}
