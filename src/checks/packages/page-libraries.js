// Libraries that pages load by themselves: from a public file host, or from a copy inside the app. No package list names them.
import semver from 'semver';
import { beginsAsLibrary, HAS_ADDRESS, librariesInAddresses, librariesInFile, libraryInName, npmName } from '../../engine/libraries.js';
import { replaceParts, withoutComments } from '../text/reading.js';
import { otherLists } from './others.js';
import { json } from './basics.js';
import { npmPackages } from './read.js';

const TEMPLATES = /^(html|template|php|vue|svelte|astro)$/;
const PROGRAMS = /^(javascript|typescript|csharp|java|kotlin|python|ruby|go)$/;
// These copies come with WordPress, Django, Drupal or a tool that writes documents. They are replaced by updating that, and it may have closed the holes itself.
export const COMES_WITH = /(^|\/)(wp-(?:includes|admin|content\/plugins)|admin\/js\/vendor|core\/assets\/vendor|_static|javadocs?|apidocs?|htmlcov|coverage|jacoco)\//i;

// What is left out of a page: <!-- -->, {{-- --}}, <%-- --%> and {# #}
const COMMENTS = [[/<!--/g, /-->/g], [/\{\{--/g, /--\}\}/g], [/<%--/g, /--%>/g], [/\{#/g, /#\}/g]];
const blankOut = (text) => COMMENTS.reduce((out, [open, close]) => replaceParts(out, open, close, (m) => m.replace(/[^\n]/g, ' ')), text);

// A page can explain to its readers how to load something: &lt;script src="..."&gt;
const isOnlyShown = (text, index) => /&lt;[^<]*$/.test(text.slice(Math.max(0, index - 150), index));

const known = new WeakMap();
// { packages, unknown }. packages: to be looked up on npm, with `use`: "link", "copy", "part" (of a larger file) or "list". unknown: files of libraries that do not say their version.
export function pageLibraries(project) {
  if (!known.has(project)) known.set(project, findLibraries(project));
  return known.get(project);
}

function findLibraries(project) {
  const packages = [];
  const unknown = [];
  const add = (found, file, index, more) => {
    const version = found.version ?? semver.minVersion(found.range)?.version;
    if (version) packages.push({ ecosystem: 'npm', name: found.name, version, range: found.range, exact: !found.range, isGuess: Boolean(found.isGuess), dev: false, direct: true, via: found.name, file: file.path, line: file.lineAt(index), ...more });
  };

  for (const file of project.files) {
    if (file.isTest || file.isExample || !(TEMPLATES.test(file.lang) || PROGRAMS.test(file.lang)) || !HAS_ADDRESS.test(file.text)) continue;
    const isPage = TEMPLATES.test(file.lang);
    const text = isPage ? blankOut(file.text) : withoutComments(file.text, file.lang);
    for (const found of librariesInAddresses(text)) if (!isPage || !isOnlyShown(text, found.index)) add(found, file, found.index, { use: 'link' });
  }

  const listed = npmPackages(project);
  const isListed = (name, version) => listed.some((p) => p.name === name && (!version || p.version === version));
  const byHand = new Set(project.files);
  for (const file of [...project.all, ...project.copies]) {
    if (!/\.m?js$/i.test(file.path) || file.isTest || file.isExample || COMES_WITH.test(file.path)) continue;
    const all = librariesInFile(file.path, file.text, { isCopy: !byHand.has(file) });
    const named = libraryInName(file.path);
    const use = named || (all.length === 1 && beginsAsLibrary(file.text)) ? 'copy' : 'part';
    // Tools put packages from the list into one large script. Those are looked up already.
    for (const found of all) if (!isListed(found.name, named ? found.version : null)) add(found, file, found.index, { use });
    if (!all.length && named && !byHand.has(file) && !isListed(named.name)) unknown.push(file.path);
  }

  const isCopied = (name) => packages.some((p) => (p.use === 'copy' || p.use === 'part') && p.name === name);
  for (const file of project.files) {
    if (file.isTest || file.isExample) continue;
    for (const { name, wanted } of file.name === 'bower.json' ? fromBower(file) : file.name === 'libman.json' ? fromLibman(file) : []) {
      if (typeof wanted !== 'string' || !semver.validRange(wanted) || /^\s*(\*|x|)\s*$/.test(wanted) || (!semver.valid(wanted) && isCopied(name))) continue;
      add({ name, ...(semver.valid(wanted) ? { version: semver.clean(wanted) } : { range: wanted }) }, file, 0, { use: 'list', line: file.lines.findIndex((l) => l.includes(wanted)) + 1 });
    }
  }
  // WebJars wrap the same libraries for Java: org.webjars:jquery 3.4.1-1
  for (const p of otherLists(project).packages) {
    const name = p.ecosystem === 'Maven' && /^org\.webjars(?:\.bower)?:/.test(p.name) ? npmName(p.name.slice(p.name.indexOf(':') + 1)) : null;
    const version = /^\d+\.\d+\.\d+/.exec(p.version ?? '')?.[0];
    if (name && version) packages.push({ ...p, ecosystem: 'npm', name, version, exact: true, direct: true, via: name, use: 'list' });
  }
  return { packages, unknown };
}

function fromBower(file) {
  return Object.entries(json(file)?.dependencies ?? {}).map(([name, wanted]) => ({ name: npmName(name), wanted })).filter((x) => x.name);
}

function fromLibman(file) {
  const all = json(file);
  return [all?.libraries].flat().flatMap((l) => {
    const m = /^((?:@[\w.-]+\/)?[\w.-]+)@([\w.-]+)$/.exec(l?.library ?? '');
    const isFromNpm = /^(unpkg|jsdelivr)$/.test(l?.provider ?? all.defaultProvider ?? '');
    const name = m && (npmName(m[1]) ?? (isFromNpm ? m[1].toLowerCase() : null));
    return name ? [{ name, wanted: m[2] }] : [];
  });
}
