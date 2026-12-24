// Packages whose licence asks for something in return: the source code of the app, or money.
import { sideOf } from '../js/side.js';
import { isPhoneApp } from '../phone/index.js';
import { json, pythonPackages } from './read.js';
import { otherLists } from './others.js';
import { plain } from './words.js';

// Lists of packages do not always name the licence. These are well known.
const KNOWN = [
  ['npm', /^(?:highcharts|highcharts-react-official|handsontable)$/, 'free for non-commercial use only'],
  ['PyPI', /^(?:ultralytics|pymupdf|borb)$/, 'AGPL-3.0'],
  ['PyPI', /^pyqt[56]$/, 'GPL-3.0'],
  ['Maven', /^com\.itextpdf:/, 'AGPL-3.0'],
  ['NuGet', /^(?:itext7?|itextsharp|itext\.\w+)$/i, 'AGPL-3.0'],
];

const FREE = /\b(?:MIT|Expat|X11|ISC|Zlib|Unlicense|CC0|WTFPL|BlueOak|Boost|BSL|MPL|Mozilla|EPL|Eclipse|CDDL|Artistic|PSF|Python|PostgreSQL|Public Domain|OFL|Ruby|MS-PL|UPL|NCSA|HPND|W3C|AFL)\b|\bApache|\b0?BSD|\bL-?GPL|\bLesser\b/i;
function kindOf(part) {
  // The LGPL, and exceptions such as "with Classpath exception", are there so that any app can use the package.
  if (/\bL-?GPL|\bLesser\b|exception|linking/i.test(part)) return 'free';
  if (/\bA-?GPL|Affero|\bSSPL|Server Side Public/i.test(part)) return 'network';
  if (/\bfor commercial\b/i.test(part)) return 'free';
  if (/non-?\s?commercial|\bBY-NC\b/i.test(part)) return 'paid';
  if (/\bGPL|\bGeneral Public Licen[cs]e/i.test(part)) return 'copy';
  if (/^\W*(?:LicenseRef-)?(?:\w+[ -]){0,2}commercial(?:[ -]licen[cs]e)?\W*$/i.test(part)) return 'paid';
  return FREE.test(part) ? 'free' : null;
}

const OR = /\s+OR\s+|\s+or\s+(?!later|\(?at your|any|newer|higher|greater|above)|\s+and\s+|[,/;|]/;
const textOf = (l) => (typeof l === 'string' ? l : typeof l?.type === 'string' ? l.type : typeof l?.name === 'string' ? l.name : '');

// Reads what a registry or a lock file says: a text, { type }, or a list to choose from.
// Gives { kind, name }: "network" and "copy" want the source code of the app, "paid" wants money. Null when nothing special is asked.
export function readLicence(licence) {
  const texts = [licence].flat().map((l) => textOf(l).trim().split('\n')[0].slice(0, 160)).filter(Boolean);
  const found = texts.flatMap((text) => text.split(OR).map((choice) => {
    const kinds = choice.split(/\s+AND\s+/).map(kindOf);
    return { kind: ['paid', 'network', 'copy', 'free'].find((k) => kinds.includes(k)), text };
  }));
  if (found.some((f) => f.kind === 'free')) return null; // Whoever uses the package may pick this one.
  const best = ['copy', 'network', 'paid'].map((k) => found.find((f) => f.kind === k)).find(Boolean);
  return best ? { kind: best.kind, name: plain(best.text.replace(/^License :: (?:OSI Approved :: )?/, ''), 70) } : null;
}

// What PyPI says: a new field, a free text, and older labels.
export const pythonLicence = (info) => info?.license_expression || [info?.license, ...(info?.classifiers ?? []).filter((c) => /^License ::/.test(c))].filter(Boolean);

// An app that is open under such a licence itself already gives what they ask for.
const isOpen = (project) => project.ask('own-licence', () => {
  const lists = project.files.filter((f) => /^(?:package|composer)\.json$/.test(f.name) && !f.isTest);
  if (lists.some((f) => /^(?:copy|network)$/.test(readLicence(json(f).license)?.kind))) return true;
  if (project.files.some((f) => f.name === 'pyproject.toml' && /^[ \t]*license[^\n]*GPL|License :: OSI Approved :: GNU (?:Affero )?General/im.test(f.text) && !/^[ \t]*license[^\n]*LGPL/im.test(f.text))) return true;
  return project.all.some((f) => /^(?:licen[cs]e|copying)(?:[.-][\w-]+)?$/i.test(f.name) && f.dir.split('/').length < 3 && /^\s*(?:#+ )?GNU (?:AFFERO )?GENERAL PUBLIC LICENSE/i.test(f.text));
});

const IMPORT = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*)['"]((?:@[\w.-]+\/)?[\w.-]+)(?:\/[^'"\n]*)?['"]/g;
// The npm packages that the code uses, and those among them that are sent to visitors.
const imported = (project) => project.ask('imported-packages', () => {
  const all = new Set();
  const inPages = new Set();
  for (const f of project.files) {
    if (!/^(?:javascript|typescript|vue|svelte|astro|html)$/.test(f.lang) || f.isTest) continue;
    const names = [...f.text.matchAll(IMPORT)].map((m) => m[1]);
    const isInPage = names.length > 0 && sideOf(f, project) === 'browser';
    for (const name of names) {
      all.add(name);
      if (isInPage) inPages.add(name);
    }
  }
  return { all, inPages };
});
const hasWindow = (project) => project.ask('python-window', () => project.files.some((f) => f.lang === 'python' && !f.isTest && /^[ \t]*(?:from|import)[ \t]+(?:PyQt\d|PySide\d|[Tt]kinter|customtkinter|wx|kivy)\b/m.test(f.text)));

// The GPL only matters for code that leaves the server: in a page, on a phone, or in a program for a computer.
function isHandedOut(project, ecosystem, p) {
  if (p.isInPage || isPhoneApp(project)) return true;
  if (ecosystem === 'npm') return project.hasPackage('electron', '@tauri-apps/api', '@capacitor/core', 'nw') || imported(project).inPages.has(p.via ?? p.name);
  return ecosystem === 'PyPI' && hasWindow(project);
}

// A program that only starts the app, such as pm2, is no part of it.
const isPartOfApp = (project, ecosystem, p) => ecosystem !== 'npm' || p.isInPage || imported(project).all.has(p.via ?? p.name);

const GNU = { title: 'Questions and answers about these licences', url: 'https://www.gnu.org/licenses/gpl-faq.en.html' };
const TEXTS = {
  network: (name, licence) => ({
    title: `The licence of "${name}" can ask you to publish your own code`, severity: 'medium',
    why: `Its licence is ${licence}. Whoever runs an app with it for others, also as a website, has to offer them the source code of the app under the same licence.`,
    fix: 'Use another package, buy a commercial licence if its authors sell one, or publish your app under the same licence. If you earn money with the app, ask a lawyer first.',
    links: [{ title: 'What is special about the AGPL', url: 'https://www.gnu.org/licenses/why-affero-gpl.en.html' }, GNU],
  }),
  copy: (name, licence) => ({
    title: `The licence of "${name}" can ask you to publish your own code`, severity: 'low',
    why: `Its licence is ${licence}. Whoever gives an app with it to others has to offer the source code of the app under the same licence. Code that runs in the browser, on a phone or on somebody's computer is given to others.`,
    fix: 'Use another package, buy a commercial licence if its authors sell one, or publish your app under the same licence. If you earn money with the app, ask a lawyer first.',
    links: [GNU],
  }),
  paid: (name, licence) => ({
    title: `"${name}" is not free for every use`, severity: 'low',
    why: `Its licence says: ${licence}. For an app that earns money, or that a company uses, you often have to buy one.`,
    fix: 'Read on its website what is free. Then buy a licence or use a free package if you need to.',
  }),
};

// p: { name, version, dev, via, file, line }. licence: as it was found, or nothing.
export function licenceHit(project, ecosystem, p, licence) {
  if (p.dev) return null;
  const found = readLicence(KNOWN.find(([e, name]) => e === ecosystem && name.test(p.name))?.[2] ?? licence);
  if (!found || !isPartOfApp(project, ecosystem, p) || (found.kind !== 'paid' && isOpen(project)) || (found.kind === 'copy' && !isHandedOut(project, ecosystem, p))) return null;
  const name = plain(p.name, 80);
  return { rule: 'strict-licence', group: p.name, file: p.file, line: p.line, certainty: 'potential', note: `${name}${p.version ? ` ${p.version}` : ''}${p.via && p.via !== p.name ? `, which comes with ${plain(p.via, 80)}` : ''}`, ...TEXTS[found.kind](name, found.name) };
}

// What the lists of the app already tell, without asking anybody.
export function reportListedLicences(project, npm, report) {
  const all = [...npm.map((p) => ['npm', p]), ...pythonPackages(project).map((p) => ['PyPI', p]), ...otherLists(project).packages.map((p) => [p.ecosystem, p])];
  for (const [ecosystem, p] of all) {
    const hit = licenceHit(project, ecosystem, p, p.licence);
    if (hit) report(hit);
  }
}
