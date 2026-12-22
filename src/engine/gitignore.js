// Works out whether git would ignore a path, from the .gitignore files in the project.
function toRegExp(pattern) {
  let body = pattern;
  const anchored = body.replace(/\/$/, '').includes('/');
  if (body.startsWith('/')) body = body.slice(1);
  const folderOnly = body.endsWith('/');
  if (folderOnly) body = body.slice(0, -1);
  let re = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '*') {
      if (body[i + 1] === '*') {
        i += body[i + 2] === '/' ? 2 : 1;
        re += body[i] === '/' ? '(?:.*/)?' : '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '[') {
      const end = body.indexOf(']', i + 2);
      if (end === -1) re += '\\[';
      else {
        re += `[${body.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`;
        i = end;
      }
    } else re += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  try {
    return new RegExp(`^${anchored ? '' : '(?:.*/)?'}${re}${folderOnly ? '/' : '(?:/|$)'}`);
  } catch {
    return null; // A pattern git itself would not understand.
  }
}

export function createIgnore(gitignoreFiles) {
  const rules = [];
  const byDepth = [...gitignoreFiles].sort((a, b) => a.path.length - b.path.length);
  for (const file of byDepth) {
    const base = file.path.slice(0, -'.gitignore'.length);
    for (const raw of file.text.split(/\r?\n/)) {
      const line = raw.trimEnd();
      if (!line || line.startsWith('#')) continue;
      const negated = line.startsWith('!');
      const re = toRegExp(negated ? line.slice(1) : line);
      if (re) rules.push({ base, negated, re });
    }
  }
  return (path) => {
    let ignored = false;
    for (const { base, negated, re } of rules) {
      if (path.startsWith(base) && re.test(path.slice(base.length))) ignored = !negated;
    }
    return ignored;
  };
}
