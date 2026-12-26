// The parts of a Java project that are built on their own, each with a pom.xml or build.gradle, and which of them use which.
const BUILD = /^(?:(.*)\/)?(?:pom\.xml|build\.gradle(?:\.kts)?)$/;
const known = new WeakMap();

export function modulesOf(project) {
  if (!known.has(project)) known.set(project, read(project));
  return known.get(project);
}

function read(project) {
  const texts = new Map(); // Folder → text of its build file
  for (const f of project.all) {
    const m = BUILD.exec(f.path);
    if (m) texts.set(m[1] ?? '', `${texts.get(m[1] ?? '') ?? ''}\n${f.text}`);
  }
  const folders = [...texts.keys()].sort((a, b) => b.length - a.length);
  const nameOf = (folder) => folder.split('/').at(-1);
  const uses = (text, folder) => {
    const name = nameOf(folder).replace(/[.]/g, '\\.');
    return name && (new RegExp(`<artifactId>\\s*${name}\\s*</artifactId>`).test(text) || new RegExp(`project\\([^()\\n]{0,120}[:'"]${name}['"]`).test(text));
  };
  const reached = new Map();
  return {
    moduleOf: (path) => folders.find((d) => d === '' || path.startsWith(`${d}/`)) ?? '',
    // The module itself and all that it uses, or null when the project has only one.
    reachable(module) {
      if (folders.length < 2) return null;
      if (!reached.has(module)) {
        const out = new Set([module]);
        for (const one of out) for (const other of folders) if (!out.has(other) && uses((texts.get(one) ?? '').replace(/<(modules|parent)>[\s\S]*?<\/\1>/g, ''), other)) out.add(other);
        reached.set(module, out);
      }
      return reached.get(module);
    },
  };
}
