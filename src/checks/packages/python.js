// Which Python packages an app uses, and in which version.
import { json, keepBest, lineOf, reach } from './basics.js';
import { isPythonTool } from './tools.js';

const pyName = (n) => n.toLowerCase().replace(/[-_.]+/g, '-');
// Lists that only the makers of an app need: requirements-dev.txt, or a group called "test".
const FOR_MAKERS = /(?:^|[-_.])(?:dev|develop|development|tests?|testing|lint|linting|typing|types|docs?|ci|qa|local|format)(?=[-_.]|$)/i;
const EXACT = /^([A-Za-z][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:===?\s*([\w.!+-]+))?/;

// The names in a pyproject.toml: { name, version, line, dev }. A version of null means that none or a range was written.
function fromProject(f) {
  const out = [];
  let section = '';
  let list = '';
  f.lines.forEach((l, i) => {
    const head = /^\[{1,2}([^[\]]+)\]/.exec(l);
    if (head) {
      section = head[1].trim();
      list = '';
      return;
    }
    const poetry = /^tool\.poetry\.(?:group\.([\w-]+)\.)?((?:dev-)?dependencies)$/.exec(section);
    if (poetry) {
      const m = /^([A-Za-z][\w.-]*)\s*=\s*(?:["'](?:==)?(\d[\w.!+-]*)["'])?/.exec(l);
      if (m && m[1] !== 'python') out.push({ name: pyName(m[1]), version: m[2] ?? null, line: i + 1, dev: poetry[2] !== 'dependencies' || FOR_MAKERS.test(poetry[1] ?? '') });
      return;
    }
    const start = /^([\w-]+)\s*=\s*\[/.exec(l);
    if (start) list = start[1];
    const isMain = section === 'project' && list === 'dependencies';
    const isExtra = section === 'project.optional-dependencies' && list;
    const isDev = /^(?:dependency-groups|build-system|tool\.pdm\.dev-dependencies|tool\.hatch\.envs\..+)$/.test(section) || (section === 'tool.uv' && list === 'dev-dependencies');
    if (!isMain && !isExtra && !(isDev && list)) return;
    for (const [text] of l.slice(start?.[0].length ?? 0).matchAll(/"[^"]*"|'[^']*'/g)) {
      const m = EXACT.exec(text.slice(1, -1).trim());
      if (m) out.push({ name: pyName(m[1]), version: m[2] ?? null, line: i + 1, dev: isDev || (Boolean(isExtra) && FOR_MAKERS.test(list)) });
    }
    if (/\]\s*(?:#.*)?$/.test(l)) list = '';
  });
  return out;
}

// The packages of a poetry.lock, uv.lock or pdm.lock, and which of them need each other
function fromLock(f) {
  const packages = [];
  const parents = new Map();
  for (const m of f.text.matchAll(/^\[\[package\]\]\s*\nname = "([^"]+)"\s*\nversion = "([^"]+)"([\s\S]*?)(?=^\[\[package\]\]|$(?![\s\S]))/gm)) {
    const [name, about] = [pyName(m[1]), m[3]];
    const inline = /^dependencies = \[([\s\S]*?)^\]/m.exec(about)?.[1] ?? /^dependencies = \[([^\n]*)\]/m.exec(about)?.[1] ?? '';
    const table = /^\[package\.dependencies\]\n([\s\S]*?)(?=^\[|$(?![\s\S]))/m.exec(about)?.[1] ?? '';
    const needs = [...[...inline.matchAll(/(?:\{ name = "|^[ \t]*"|, ")([A-Za-z][\w.-]*)/gm)], ...[...table.matchAll(/^"?([A-Za-z][\w.-]*)"?\s*=/gm)]].map((n) => pyName(n[1]));
    for (const child of needs) (parents.get(child) ?? parents.set(child, new Set()).get(child)).add(name);
    if (/source = \{ (virtual|editable|directory|git)/.test(about.slice(0, 200))) continue;
    const groups = /^groups = \[([^\]]*)\]/m.exec(about)?.[1];
    packages.push({ name, version: m[2], line: f.lineAt(m.index), dev: groups ? !/"(?:main|default)"/.test(groups) : /^category = "dev"/m.test(about) });
  }
  return { packages, parents };
}

// { name, version, exact, direct, dev, file, line }. A version of null means that none was written.
// `dev` is true for packages that the running app does without.
export const pythonPackages = (project) => project.ask('python-packages', () => findPython(project)).map((p) => ({ ...p }));

function findPython(project) {
  const out = new Map();
  const add = (p) => keepBest(out, `${p.name}@${p.version}`, { exact: true, ...p, dev: p.dev || isPythonTool(p.name, project) });
  const locks = project.all.filter((f) => /(^|\/)(poetry\.lock|uv\.lock|pdm\.lock)$/.test(f.path) && !f.isTest);
  const named = [];
  for (const f of project.files) {
    if (f.name !== 'pyproject.toml' || f.isTest) continue;
    const found = fromProject(f);
    named.push(...found);
    if (!locks.length) for (const p of found) if (p.version) add({ ...p, direct: true, file: f.path });
  }
  const direct = new Set(named.map((p) => p.name));
  for (const f of locks) {
    const { packages, parents } = fromLock(f);
    const needed = reach(named.filter((p) => !p.dev && !isPythonTool(p.name, project)).map((p) => p.name), parents);
    const any = reach(direct, parents);
    for (const p of packages) add({ ...p, dev: p.dev || (!needed.has(p.name) && any.has(p.name)), direct: direct.has(p.name), file: f.path });
  }
  for (const f of project.all) {
    if (f.name === 'Pipfile.lock') {
      const lock = json(f);
      for (const [part, dev] of [[lock.default, false], [lock.develop, true]]) {
        for (const [name, p] of Object.entries(part ?? {})) if (/^==/.test(p?.version ?? '')) add({ name: pyName(name), version: p.version.slice(2), direct: true, dev, file: f.path, line: lineOf(f, `"${name}"`) });
      }
    }
    if (!/(^|\/)(requirements[\w.-]*|constraints)\.(txt|in)$|(^|\/)requirements\/[\w.-]+\.txt$/i.test(f.path) || f.isTest) continue;
    const dev = FOR_MAKERS.test(f.name) || /(^|\/)docs?\/[^/]+$/i.test(f.path);
    f.lines.forEach((l, i) => {
      const m = /^\s*([A-Za-z][\w.-]*)(?:\[[^\]]*\])?\s*(?:(===?|>=|<=|~=|>|<|!=)\s*([\w.*!+-]+))?/.exec(l.replace(/\s+#.*$/, ''));
      if (!m || /^\s*(-|#|https?:|git\+)/.test(l) || / @ /.test(l)) return;
      const version = /^===?$/.test(m[2] ?? '') && !/\*/.test(m[3]) ? m[3] : null;
      const range = !version && m[2] ? /[\w.*!+<>=~, -]*/.exec(l.slice(l.indexOf(m[2])))[0].trim() : null;
      add({ name: pyName(m[1]), version, range, loose: !m[2], direct: true, dev, file: f.path, line: i + 1 });
    });
  }
  return [...out.values()];
}
