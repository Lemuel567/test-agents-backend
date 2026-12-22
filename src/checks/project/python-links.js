// Which Python file loads which other file of the app.
import { importsIn } from '../text/python-code.js';

const STANDARD = new Set(['abc', 'array', 'ast', 'asyncio', 'base64', 'calendar', 'cmd', 'code', 'collections', 'copy', 'csv', 'datetime', 'email', 'enum', 'errno', 'functools', 'glob', 'hashlib', 'html', 'http', 'io', 'json', 'logging', 'math', 'numbers', 'operator', 'os', 'parser', 'pathlib', 'platform', 'profile', 'queue', 'random', 're', 'secrets', 'select', 'signal', 'site', 'socket', 'ssl', 'statistics', 'string', 'struct', 'sys', 'tempfile', 'test', 'threading', 'time', 'token', 'types', 'typing', 'uuid', 'warnings', 'xml', 'zipfile']);
const above = (dir) => (dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '');

// Finds what "from module import name" means: { path, name }. The name is null when it is a file itself.
export function pythonFinder(project) {
  const known = new Set(project.files.filter((f) => f.lang === 'python' && !f.isTest).map((f) => f.path));
  const at = (dir, parts) => {
    const base = [dir, ...parts].filter(Boolean).join('/');
    return [`${base}.py`, `${base}/__init__.py`].find((p) => known.has(p)) ?? null;
  };
  // "a.b" is looked up from the folder of the file upwards, which is where Python finds it when the app is started from there.
  const upwards = (from, parts) => {
    for (let dir = from; ; dir = above(dir)) {
      const found = at(dir, parts);
      if (found && !(parts.length === 1 && STANDARD.has(parts[0]))) return found;
      if (!dir) return null;
    }
  };
  return (file, module, name = null) => {
    const dots = /^\.*/.exec(module)[0].length;
    const parts = module.slice(dots).split('.').filter(Boolean);
    let dir = file.dir;
    for (let up = 1; up < dots; up++) dir = above(dir);
    const look = dots ? (p) => at(dir, p) : (p) => upwards(file.dir, p);
    const own = name ? look([...parts, name]) : null;
    if (own) return { path: own, name: null };
    const path = parts.length || dots ? look(parts) : null;
    return path ? { path, name } : null;
  };
}

// path → Map(target → line). Only imports at the start of a line count. One inside a function or an "if" is often there
// to break a circle, and so is one below the code: Flask apps end their __init__.py with "from app import routes".
export function pythonLinks(project) {
  const find = pythonFinder(project);
  const edges = new Map();
  for (const file of project.files) {
    if (file.lang !== 'python' || file.isTest) continue;
    const links = new Map();
    edges.set(file.path, links);
    const code = [...file.text.matchAll(/^(?:def|class|async def)\s|^[\w.]+(?:\s*:\s*[\w.[\]]+)?\s*=(?!=)|^[\w.]+\(/gm)].map((m) => m.index);
    const lateFrom = (file.name === '__init__.py' ? code[0] : code.at(-1)) ?? Infinity;
    for (const i of importsIn(file.text)) {
      if (i.indent || i.index > lateFrom) continue;
      const target = find(file, i.module, i.name);
      if (target && target.path !== file.path && !links.has(target.path)) links.set(target.path, file.lineAt(i.index));
    }
  }
  return edges;
}
