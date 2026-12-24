// Package lists of Java, Kotlin and Android apps. A version can come from a variable, from another file or from Spring Boot.
import { replaceParts, withoutComments } from '../text/reading.js';

const blank = (part) => part.replace(/[^\n]/g, ' ');
const cached = (make) => {
  const known = new WeakMap();
  return (project) => known.get(project) ?? known.set(project, make(project)).get(project);
};
const isKotlinOrGradle = (f) => /\.gradle(\.kts)?$/.test(f.path) || /(^|\/)(buildSrc|build-logic)\/.*\.(kts?|java)$/.test(f.path);

// Settings by folder. `at(dir)` finds the nearest one: in the folder itself, in those above it, then anywhere.
class Settings {
  #folders = new Map();
  #any = new Map();

  add(dir, name, value) {
    const here = this.#folders.get(dir) ?? this.#folders.set(dir, new Map()).get(dir);
    if (!here.has(name)) here.set(name, value);
    if (!this.#any.has(name)) this.#any.set(name, value);
  }

  at(dir, { anywhere = true } = {}) {
    return { get: (name) => {
      for (let d = dir; ; d = d.slice(0, Math.max(0, d.lastIndexOf('/')))) {
        const value = this.#folders.get(d)?.get(name);
        if (value !== undefined) return value;
        if (!d) return anywhere ? this.#any.get(name) : undefined;
      }
    } };
  }
}

// ${name} and $name, also when one stands for another.
function filled(text, values) {
  let out = text;
  for (let i = 0; i < 4 && /\$/.test(out ?? ''); i++) out = out.replace(/\$\{([^{}]+)\}|\$(\w+)/g, (all, a, b) => valueOf(a ?? b, values) ?? all);
  return out;
}
const valueOf = (name, values) => {
  const key = name.trim().replace(/\[["']([\w.-]+)["']\]/g, '.$1').replace(/^(?:rootProject\.|project\.)?(?:ext\.|extra\.)?/, '');
  return values.get(key) ?? values.get(key.slice(key.lastIndexOf('.') + 1));
};

// ---- Maven ----

const pomText = cached((project) => {
  const poms = project.all.filter((f) => f.name === 'pom.xml' && !f.isTest && !f.isExample);
  return new Map(poms.map((f) => [f, replaceParts(f.text, /<!--/g, /-->/g, blank)]));
});

const pomSettings = cached((project) => {
  const settings = new Settings();
  for (const [file, text] of pomText(project)) {
    for (const part of text.split('<properties>').slice(1)) for (const m of part.split('</properties>')[0].matchAll(/<([\w.-]+)>([^<>]{1,200})<\/\1>/g)) settings.add(file.dir, m[1], m[2].trim());
  }
  return settings;
});

const tagIn = (part, tag) => new RegExp(`<${tag}>([^<]+)</${tag}>`).exec(part)?.[1].trim();

function pomPackages(file, project) {
  const text = pomText(project).get(file);
  if (!text) return [];
  const values = pomSettings(project).at(file.dir);
  const out = [];
  let inPlugin = false; // Plugins only run while the app is built.
  for (const m of text.matchAll(/<(?:dependency|(\/?)plugin)>/g)) {
    if (m[1] !== undefined) {
      inPlugin = !m[1];
      continue;
    }
    // Packages to leave out also have a name, so they are cut away.
    const part = text.slice(m.index, m.index + 4000).split('</dependency>')[0].replace(/<exclusions>[\s\S]*?(?:<\/exclusions>|$)/, '');
    const [group, artifact, version] = [tagIn(part, 'groupId'), tagIn(part, 'artifactId'), tagIn(part, 'version')];
    if (!group || !artifact || /\$\{(?:project|pom)\./.test(group) || /\$\{(?:(?:project|pom|parent)\.|(?:revision|version)\})/.test(version ?? '')) continue; // A part of the app itself
    out.push({
      name: `${filled(group, values)}:${filled(artifact, values)}`, version: version && filled(version, values), isList: tagIn(part, 'type') === 'pom',
      dev: inPlugin || tagIn(part, 'scope') === 'test', line: file.lineAt(m.index),
    });
  }
  return out;
}

export function mavenList(file, project) {
  return { packages: pomPackages(file, project).filter((p) => !p.isList) };
}

// ---- Gradle ----

const gradleText = cached((project) => new Map(project.all.filter((f) => isKotlinOrGradle(f) && !f.isTest && !f.isExample).map((f) => [f, withoutComments(f.text, 'java')])));

const gradleSettings = cached((project) => {
  const settings = new Settings();
  for (const [file, text] of gradleText(project)) {
    const add = (name, value) => settings.add(file.dir, name, value);
    for (const m of text.matchAll(/(?<![\w.])([\w.]{1,80})["']?\]?[ \t]*=[ \t]*["']([^"'\n]{1,80})["']/g)) add(m[1].replace(/^(?:rootProject\.|project\.)?(?:ext\.|extra\.)?/, ''), m[2]);
    for (const m of text.matchAll(/\bval[ \t]+(\w+)[ \t]+by[ \t]+extra[ \t]*\([ \t]*["']([^"'\n]{1,80})["']/g)) add(m[1], m[2]);
    for (const m of text.matchAll(/\bset[ \t]*\([ \t]*["']([\w.-]{1,80})["'][ \t]*,[ \t]*["']([^"'\n]{1,80})["']/g)) add(m[1], m[2]);
  }
  for (const f of project.all) if (f.name === 'gradle.properties') for (const m of f.text.matchAll(/^[ \t]*([\w.-]+)[ \t]*[=:][ \t]*(\S+)[ \t]*$/gm)) settings.add(f.dir, m[1], m[2]);
  return settings;
});

const USES = /implementation|api$|compile|runtime|classpath|processor|^kapt|^ksp|developmentOnly|desugaring|^add$/i;
const ONLY_TOOLS = /test|classpath|processor|^kapt|^ksp|desugaring|debug|benchmark|baselineProfile|lint|detekt/i;

function gradlePackages(file, project) {
  const text = gradleText(project).get(file);
  if (!text) return [];
  const values = gradleSettings(project).at(file.dir);
  const out = [];
  const add = (use, name, version, index, isList = false) => {
    if (USES.test(use)) out.push({ name, version: version && filled(version, values), isList, dev: ONLY_TOOLS.test(use), line: file.lineAt(index) });
  };
  // implementation "group:name:version", also with the version in a variable behind it
  for (const m of text.matchAll(/\b(\w+)["']?[ \t]*(?:\(\s*)?(?:\[\s*)?(?:(platform|enforcedPlatform)[ \t]*\(\s*)?["']([\w.-]+:[\w.-]+)(?::((?:\$\{[^{}"\n]{1,80}\}|\$(?!\{)|[^"'\n@:$]){0,80}))?(?:[@:][^"'\n]{1,40})?["'](?:[ \t]*\+[ \t]*([\w.]+))?/g)) {
    add(m[1], m[3], m[5] ? `\${${m[5]}}` : m[4], m.index, Boolean(m[2]));
    // More packages can follow after a comma.
    const next = /\s*,\s*["']([\w.-]+:[\w.-]+)(?::((?:\$\{[^{}"\n]{1,80}\}|\$(?!\{)|[^"'\n@:$]){0,80}))?(?:[@:][^"'\n]{1,40})?["']/y;
    next.lastIndex = m.index + m[0].length;
    for (let n = next.exec(text); n; n = next.exec(text)) add(m[1], n[1], n[2], n.index + n[0].search(/["']/));
  }
  // implementation group: 'group', name: 'name', version: 'version'
  for (const m of text.matchAll(/\b(\w+)[ \t]*(?:\(\s*)?group[ \t]*[:=][ \t]*["']([\w.-]+)["'][ \t]*,\s*name[ \t]*[:=][ \t]*["']([\w.-]+)["'](?:[ \t]*,\s*version[ \t]*[:=][ \t]*(?:["']([^"'\n]{1,80})["']|([\w.]+)))?/g)) {
    add(m[1], `${m[2]}:${m[3]}`, m[5] ? `\${${m[5]}}` : m[4], m.index);
  }
  return out;
}

const dotted = (name) => name.replace(/[-_]/g, '.');

// gradle/libs.versions.toml: names for packages, which the build files then use as "libs.name".
const catalogs = cached((project) => new Map(project.all.filter((f) => /\.versions\.toml$/.test(f.path)).map((file) => {
  const versions = new Map();
  const bundles = new Map();
  const libraries = [];
  const plugins = [];
  let part = '';
  let open = '';
  const versionIn = (code) => /\bversion\s*=\s*"([^"]+)"/.exec(code)?.[1] ?? versions.get(/\bversion(?:\.ref\s*=\s*|\s*=\s*\{\s*ref\s*=\s*)"([^"]+)"/.exec(code)?.[1]) ?? /\bversion\s*=\s*\{[^}]*\b(?:strictly|require|prefer)\s*=\s*"([^"]+)"/.exec(code)?.[1];
  file.lines.forEach((l, i) => {
    const code = `${open}${l.replace(/^\s*#.*$/, '')}`;
    const head = /^\s*\[(\w+)\]\s*$/.exec(code);
    if (head) return void ([part, open] = [head[1], '']);
    if (/=\s*[[{]/.test(code) && !/[\]}]\s*(?:#.*)?$/.test(code) && code.length < 4000) return void (open = `${code} `);
    open = '';
    const [, name, value] = /^\s*["']?([\w.-]+)["']?\s*=\s*(\S.*)$/.exec(code) ?? [];
    if (!name) return;
    if (part === 'versions') versions.set(name, /^"([^"]+)"/.exec(value)?.[1] ?? /\b(?:strictly|require|prefer)\s*=\s*"([^"]+)"/.exec(value)?.[1]);
    if (part === 'bundles') bundles.set(name, [...value.matchAll(/"([\w.-]+)"/g)].map((m) => m[1]));
    if (part === 'plugins') plugins.push({ id: /\bid\s*=\s*"([^"]+)"/.exec(value)?.[1] ?? /^"([^":]+):/.exec(value)?.[1], version: versionIn(value) ?? /^"[^":]+:([^"]+)"/.exec(value)?.[1], line: i + 1 });
    if (part === 'libraries') {
      const [, whole, version] = /^"([\w.-]+:[\w.-]+)(?::([^"]+))?"/.exec(value) ?? [];
      const group = /\bgroup\s*=\s*"([^"]+)"/.exec(value)?.[1];
      const module = whole ?? /\bmodule\s*=\s*"([^"]+)"/.exec(value)?.[1] ?? (group && `${group}:${/\bname\s*=\s*"([^"]+)"/.exec(value)?.[1]}`);
      if (module) libraries.push({ alias: name, name: module, version: version ?? versionIn(value), line: i + 1 });
    }
  });
  return [file, { bundles, libraries, plugins }];
})));

function catalogPackages(file, project) {
  const list = catalogs(project).get(file);
  const prefix = file.name.split('.')[0];
  const uses = new Map(); // From "okhttp.core" to the ways in which it is used
  const quoted = new Set();
  const note = (key, use) => (uses.get(key) ?? uses.set(key, new Set()).get(key)).add(use);
  for (const [f, text] of gradleText(project)) {
    const named = new Set();
    for (const m of text.matchAll(/\b(\w+)["']?(?:[ \t]*[(,]\s*|[ \t]+)(?:(?:platform|enforcedPlatform)[ \t]*\(\s*)?(\w+)\.([\w.]+)/g)) {
      if (m[2] !== prefix) continue;
      named.add(m.index + m[0].length);
      note(m[3].replace(/\.get\w*$/, ''), m[1]);
    }
    // A use in any other form counts as a use in the app.
    for (const m of text.matchAll(/(?<![\w.])(\w+)\.([\w.]+)/g)) if (m[1] === prefix && !named.has(m.index + m[0].length)) note(m[2].replace(/\.get\w*$/, ''), 'app');
    if (/(^|\/)(buildSrc|build-logic)\//.test(f.path) || /findLibrary/.test(text)) for (const m of text.matchAll(/["']([\w.-]+)["']/g)) quoted.add(dotted(m[1]));
  }
  for (const [name, members] of list.bundles) for (const use of uses.get(`bundles.${dotted(name)}`) ?? []) for (const m of members) note(dotted(m), use);
  return list.libraries.flatMap((p) => {
    const how = [...uses.get(dotted(p.alias)) ?? [], ...(quoted.has(dotted(p.alias)) ? ['implementation'] : [])];
    return how.length ? [{ ...p, dev: how.every((u) => ONLY_TOOLS.test(u)) }] : []; // A package that nothing uses is not in the app.
  });
}

export function gradleLists(file, project) {
  return { packages: (/\.toml$/.test(file.path) ? catalogPackages(file, project) : gradlePackages(file, project)).filter((p) => !p.isList) };
}

export function gradleLock(file) {
  return { packages: [...file.text.matchAll(/^([\w.-]+:[\w.-]+):([^=\s:]+)=(.*)$/gm)].map((m) => ({ name: m[1], version: m[2], dev: m[3].split(',').every((c) => ONLY_TOOLS.test(c.replace(/(?:runtime|compile)Classpath$/i, ''))), line: file.lineAt(m.index) })) };
}

// ---- Spring Boot ----

// Every app made with Spring Boot: { version, file, line, dir, own }. `own` holds the versions that the app decides itself.
export function springBootOf(project) {
  const out = [];
  const add = (file, version, line, own) => {
    const dir = file.dir.replace(/(^|\/)(gradle|buildSrc|build-logic)(\/.*)?$/, '');
    if (/^\d[\w.-]*$/.test(version ?? '') && !out.some((b) => b.dir === dir)) out.push({ version, file: file.path, line, dir, own });
  };
  for (const [file, text] of pomText(project)) {
    const values = pomSettings(project).at(file.dir);
    const own = pomSettings(project).at(file.dir, { anywhere: false });
    const at = text.indexOf('<parent>');
    const parent = at < 0 ? '' : text.slice(at, at + 1500).split('</parent>')[0];
    if (tagIn(parent, 'artifactId') === 'spring-boot-starter-parent') add(file, filled(tagIn(parent, 'version'), values), file.lineAt(text.indexOf('<version>', at)), own);
    const list = pomPackages(file, project).find((p) => p.name === 'org.springframework.boot:spring-boot-dependencies');
    if (list) add(file, list.version, list.line, own);
  }
  for (const [file, text] of gradleText(project)) {
    const values = gradleSettings(project).at(file.dir);
    const m = /\bid[ \t]*(?:\([ \t]*)?["']org\.springframework\.boot["'][ \t]*(?:\)[ \t]*)?version[ \t]*(?:\([ \t]*)?["']?([^"'\s)]+)/.exec(text) ?? /org\.springframework\.boot:spring-boot-(?:gradle-plugin|dependencies):([^"'\s@]+)/.exec(text);
    if (m) add(file, filled(/^[A-Za-z]/.test(m[1]) ? `\${${m[1]}}` : m[1], values), file.lineAt(m.index), gradleSettings(project).at(file.dir, { anywhere: false }));
  }
  for (const [file, { plugins }] of catalogs(project)) {
    const p = plugins.find((x) => x.id === 'org.springframework.boot');
    if (p) add(file, p.version, p.line, gradleSettings(project).at(file.dir.replace(/\/?gradle$/, ''), { anywhere: false }));
  }
  return out.sort((a, b) => b.dir.length - a.dir.length); // An app inside another one comes first.
}
