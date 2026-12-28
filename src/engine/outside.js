// Collects the code that a live site hands to every visitor: its pages, scripts and styles, and makes a project out of them that the checks for code can read.
// Many sites also hand out source maps. The original files are in them. Without one, packed scripts are made readable again.
import v8 from 'node:v8';
import { FOR_DEVELOPERS, parsePage } from '../checks/web/examine.js';
import { chunksIn } from './chunks.js';
import { notHandWritten } from './files.js';
import { isSameSite } from './net.js';
import { Project } from './project.js';
import { readable } from './readable/index.js';
import { linksIn } from './site.js';
import { packagesIn, sourcesIn } from './source-map.js';

const MOST_PAGES = 30;
const MOST_SCRIPTS = 160;
const MOST_STYLES = 25;
const MOST_TIME = 120_000;
const KEPT_REQUESTS = 160; // For the checks that come after this
const LARGEST = Math.min(20_000_000, v8.getHeapStatistics().heap_size_limit / 16); // A small server has little room.
const MOST_TEXT = LARGEST * 1.5;
// Files that hold nothing but the framework
const ONLY_LIBRARIES = /(?:^|[/._-])(?:framework|polyfills?|webpack-runtime|vendors?|runtime)[._~-][\w.~-]*\.js$|(?:^|\/)webpack-[\da-f]+\.js$/i;

const isPage = (text) => /^\s*(?:<!doctype html|<html|<head|<!--)/i.test(text);
const rowsOf = (text) => text.split('\n').length;
export const isPacked = (text) => text.length > 400 && text.length / rowsOf(text) > 200;

// A page like /shop/item?id=3 becomes shop/item-id-3.html, so that its links and scripts still fit.
function pathOf(url, isHtml) {
  const { pathname, search } = new URL(url);
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch { /* It stays as it is. */ }
  path = path.replace(/^\/+/, '').replace(/\/{2,}/g, '/');
  if (!isHtml) return path;
  if (!path || path.endsWith('/')) path += 'index.html';
  else if (!/\.html?$/i.test(path)) path += '.html';
  return search ? path.replace(/\.html?$/i, `${search.replace(/[^\w]+/g, '-').slice(0, 60)}.html`) : path;
}

// The scripts and styles that a page loads from its own site
export function filesOf(html, pageUrl) {
  const { elements } = parsePage(html);
  const given = elements.find((e) => e.tag === 'base' && e.attrs.href)?.attrs.href;
  const base = (given && URL.parse(given, pageUrl)) ?? new URL(pageUrl);
  const scripts = [];
  const styles = [];
  const add = (list, address) => {
    const url = address && !/^\s*data:/i.test(address) ? URL.parse(address.trim(), base) : null;
    if (!url || !/^https?:$/.test(url.protocol) || !isSameSite(url, new URL(pageUrl))) return;
    url.hash = '';
    list.push(url.href);
  };
  for (const { tag, attrs } of elements) {
    if (tag === 'script' && attrs.src) add(scripts, attrs.src);
    if (tag !== 'link' || !attrs.href) continue;
    if (/\bstylesheet\b/i.test(attrs.rel ?? '') || (/\bpreload\b/i.test(attrs.rel ?? '') && /^style$/i.test(attrs.as ?? ''))) add(styles, attrs.href);
    if (/\bmodulepreload\b/i.test(attrs.rel ?? '') || (/\bpreload\b/i.test(attrs.rel ?? '') && /^script$/i.test(attrs.as ?? ''))) add(scripts, attrs.href);
  }
  return { scripts: [...new Set([...scripts, ...chunksIn(html, pageUrl, base)])], styles: [...new Set(styles)] };
}

// Opens more pages, first those that the start page leads to, then what those lead to.
async function openPages(site) {
  for (let round = 0; round < 4 && site.pages.length < MOST_PAGES; round++) {
    const links = site.pages.flatMap((p) => (p.html ? linksIn(p.rendered ?? p.html, p.url) : []));
    const next = site.choose(links, MOST_PAGES);
    const before = site.pages.length;
    if (!next.length) return;
    await site.addPages(next);
    if (site.pages.length === before) return;
  }
}

// Returns { project, scripts, styles, sources, maps, forDevelopers, isCut }, or null when the address shows no page.
// sources: how many original files came out of source maps. maps: the addresses of those
// progress: gets a number from 0 to 1. usesMaps: false reads the packed scripts although their original files are known, to compare the two.
export async function readOutside(site, { progress = async () => {}, signal, usesMaps = true } = {}) {
  if (!site.start?.html) return null;
  const end = Date.now() + MOST_TIME;
  await openPages(site);
  await progress(0.3);

  const texts = new Map(); // path → { path, text, … }, for the project
  const scripts = new Map(); // address → what became of it
  const queue = [];
  const styles = new Set();
  const maps = [];
  const forDevelopers = []; // Scripts that come from a server for developers
  const packages = new Map();
  let size = 0;
  let isCut = false;
  const want = (url) => {
    if (scripts.has(url) || scripts.size >= MOST_SCRIPTS) return void (isCut ||= !scripts.has(url));
    scripts.set(url, null);
    queue.push(url);
  };
  const load = async (url) => {
    signal?.throwIfAborted();
    if (site.visitor.left <= KEPT_REQUESTS || Date.now() > end || size > MOST_TEXT) {
      isCut = true;
      return null;
    }
    try {
      const answer = await site.visitor.visit(url, { maxBytes: LARGEST, largest: LARGEST, timeout: 30_000, isFile: true, headers: { accept: '*/*' } });
      if (answer.status !== 200 || answer.leadsTo || answer.cut || !answer.body.length) return null;
      const text = answer.body.toString('utf8');
      if (isPage(text)) return null; // Many sites show their start page for everything that is missing.
      size += text.length;
      return { text, answer };
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      return null;
    }
  };
  const put = (entry) => {
    const known = texts.get(entry.path);
    if (!known || (known.isBuilt && !entry.isBuilt) || (known.isSource && entry.isSource && entry.text.length > known.text.length)) texts.set(entry.path, entry);
  };

  for (const page of site.pages) {
    if (!page.html) continue;
    put({ path: pathOf(page.url, true), text: page.html, url: page.url, isLive: true });
    const files = filesOf(page.html, page.url);
    files.scripts.forEach(want);
    for (const s of files.styles) if (styles.size < MOST_STYLES) styles.add(s);
  }

  // One after the other, because each script can name more of them.
  for (let done = 0; queue.length; done++) {
    const url = queue.shift();
    if (ONLY_LIBRARIES.test(new URL(url).pathname)) {
      const got = /webpack|runtime/i.test(url) ? await load(url) : null; // It names the other scripts.
      if (got) chunksIn(got.text, url, new URL(site.url)).forEach(want);
      continue;
    }
    const got = await load(url);
    if (!got) continue;
    const { text, answer } = got;
    if (FOR_DEVELOPERS.test(text)) forDevelopers.push(url);
    chunksIn(text, url, new URL(site.url)).forEach(want);
    const named = /[#@]\s*sourceMappingURL=(\S+)\s*(?:\*\/)?\s*$/.exec(text.slice(-1_000_000))?.[1] ?? answer.headers.sourcemap ?? answer.headers['x-sourcemap'];
    const found = named && usesMaps ? await readMap(named, url, site, load) : null;
    for (const s of found ?? []) put({ ...s, isSource: true });
    if (found?.length && !/^data:/i.test(named)) maps.push(URL.parse(named, url).href);
    for (const [name, version] of packagesIn(found?.names ?? [])) if (!packages.get(name)) packages.set(name, version);
    scripts.set(url, addScript(url, text, { put, found, packages }));
    await progress(0.3 + 0.6 * (done / (done + queue.length + 1)));
  }
  for (const url of styles) {
    const got = await load(url);
    if (got) put({ path: pathOf(url), text: isPacked(got.text) ? got.text.replace(/\}/g, '}\n') : got.text, url, isMade: true });
  }

  const project = new Project({ name: site.host, origin: 'site', texts: [...texts.values()], incomplete: true, packages: packages.size ? Object.fromEntries(packages) : null });
  return { project, scripts: [...scripts.values()].filter(Boolean).length, styles: styles.size, sources: [...texts.values()].filter((t) => t.isSource).length, maps, forDevelopers, isCut };
}

async function readMap(named, scriptUrl, site, load) {
  const url = URL.parse(named, scriptUrl);
  if (!url) return null;
  if (url.protocol === 'data:') {
    const [head, body = ''] = named.split(/,(.*)/s);
    return sourcesIn(/;base64/i.test(head) ? Buffer.from(body, 'base64').toString('utf8') : decodeURIComponent(body));
  }
  if (!/^https?:$/.test(url.protocol) || !isSameSite(url, new URL(site.url))) return null;
  const got = await load(url.href);
  return got ? sourcesIn(got.text) : null;
}

// What a script gives: 'original' when the files it was made from are known, 'own' when people wrote it like this, 'built' when a tool packed it, 'library' for the work of others
// found: what its source map lists, if it has one
function addScript(url, text, { put, found, packages }) {
  const path = pathOf(url);
  const code = text.replace(/\n?\/\/[#@]\s*sourceMappingURL=.*$/m, '');
  if (!isPacked(code) && !notHandWritten(path, code)) {
    if (!found?.length) put({ path, text: code, url });
    return found?.length ? 'original' : 'own';
  }
  // Keys that were put in while the app was built are only here, so the packed script is kept for that search.
  put({ path: `${path}#packed`, text: code.replace(/([;{}])(?=\S)/g, '$1\n'), url, isPacked: true });
  if (found) return found.length ? 'original' : 'library';
  const made = readable(code);
  if (!made) return 'library';
  put({ path, text: made.text, url, isBuilt: true });
  if (/\.jsx(?:s|DEV)?\)?\(|\bcreateElement\)?\(/.test(code) && !packages.has('react')) packages.set('react', '*');
  return 'built';
}
