// Which Python file loads which other file of the app: path → Map(target → line).
// Only imports at the start of a line count. One inside a function or an "if" is often there to break a circle.
const STANDARD = new Set(['abc', 'array', 'ast', 'asyncio', 'base64', 'calendar', 'cmd', 'code', 'collections', 'copy', 'csv', 'datetime', 'email', 'enum', 'errno', 'functools', 'glob', 'hashlib', 'html', 'http', 'io', 'json', 'logging', 'math', 'numbers', 'operator', 'os', 'parser', 'pathlib', 'platform', 'profile', 'queue', 'random', 're', 'secrets', 'select', 'signal', 'site', 'socket', 'ssl', 'statistics', 'string', 'struct', 'sys', 'tempfile', 'test', 'threading', 'time', 'token', 'types', 'typing', 'uuid', 'warnings', 'xml', 'zipfile']);

export function pythonLinks(project) {
  const files = project.files.filter((f) => f.lang === 'python' && !f.isTest);
  const known = new Set(files.map((f) => f.path));
  const at = (dir, parts) => {
    const base = [dir, ...parts].filter(Boolean).join('/');
    return [`${base}.py`, `${base}/__init__.py`].find((p) => known.has(p)) ?? null;
  };
  // "a.b" is looked up from the folder of the file upwards, which is where Python finds it when the app is started from there.
  const find = (from, parts) => {
    for (let dir = from; ; dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '') {
      const found = at(dir, parts);
      if (found && !(parts.length === 1 && STANDARD.has(parts[0]))) return found;
      if (!dir) return null;
    }
  };

  const edges = new Map();
  for (const file of files) {
    const links = new Map();
    edges.set(file.path, links);
    const add = (target, index) => {
      if (target && target !== file.path && !links.has(target)) links.set(target, file.lineAt(index));
    };
    for (const m of file.text.matchAll(/^import[ \t]+([\w., \t]+)/gm)) for (const name of m[1].split(',')) add(find(file.dir, name.trim().split(/\s+as\s+/)[0].split('.')), m.index);
    for (const m of file.text.matchAll(/^from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(?:\(([^)]*)\)|([^\n#]+))/gm)) {
      const parts = m[2] ? m[2].split('.') : [];
      const names = (m[3] ?? m[4]).replace(/#.*$/gm, '').split(',').map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean);
      let dir = file.dir;
      for (let up = 1; up < m[1].length; up++) dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
      const look = m[1] ? (p) => at(dir, p) : (p) => find(file.dir, p);
      for (const name of names) add(look([...parts, name]) ?? (parts.length || m[1] ? look(parts) : null), m.index);
    }
  }
  return edges;
}
