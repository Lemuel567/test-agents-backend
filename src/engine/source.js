// Turns a ZIP, a folder or a GitHub link into a Project. Entries are read into memory only, with firm limits.
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import yauzl from 'yauzl';
import { findCopied, versionsOf } from './copied.js';
import { assetKind, foldersToSkip, LOCK_FILES } from './files.js';
import { libraryInName } from './libraries.js';
import { Project } from './project.js';

export const LIMITS = {
  zipBytes: 100 * 1024 * 1024,
  entries: 250_000,
  textFiles: 15_000,
  fileBytes: 1_500_000,
  lockBytes: 25_000_000,
  totalBytes: 120_000_000,
  copies: 100,
  copyBytes: 10_000_000,
};

// A problem the person can do something about. Its message is shown to them as it is.
export class UserError extends Error {}

const MANY = new Intl.NumberFormat('en-US');

// isPhp: the invisible mark that some editors write in front of a text stays, because PHP sends it to the browser.
function decode(buffer, isPhp = false) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.toString('utf16le').slice(1);
  if (buffer.subarray(0, 8000).includes(0)) return null; // Binary.
  const text = buffer.toString('utf8');
  return isPhp ? text : text.replace(/^\uFEFF/, '');
}

function safePath(raw) {
  const p = raw.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (!p || p.length > 1000 || p.startsWith('/') || /^[a-z]:/i.test(p) || p.includes('\0') || p.split('/').includes('..')) return null;
  return p;
}

// Chooses what to read. `list` holds { path, size, read() }.
async function buildProject(list, { name, origin }) {
  const notes = [];
  const copied = await readCopied(list);
  const decide = foldersToSkip(list.map((e) => e.path), copied.folders);
  let wanted = list.filter((e) => !decide(e.path));
  const isCode = (e) => /\.(js|jsx|ts|tsx|mjs|cjs|vue|svelte|astro|py|php|rb|java|kt|go|rs|cs|swift|dart|html|css|c|cpp|scala)$/i.test(e.path);
  let skipKinds = ['tool', 'installed', 'copied', 'output'];
  if (!wanted.some(isCode) && list.some((e) => decide(e.path)?.kind === 'output' && isCode(e))) {
    // Only finished build files were sent, so look at those instead.
    skipKinds = ['tool', 'installed', 'copied'];
    wanted = list.filter((e) => !skipKinds.includes(decide(e.path)?.kind));
    notes.push('Only finished build files were found, not the source code. Many checks need the source code, so send that if you have it.');
  }

  const folders = new Map();
  for (const e of list) {
    const skip = decide(e.path);
    if (!skip || !skipKinds.includes(skip.kind)) continue;
    const known = folders.get(skip.dir) ?? { path: skip.dir, kind: skip.kind, files: 0 };
    known.files++;
    folders.set(skip.dir, known);
  }

  const texts = [];
  const assets = [];
  const tooBig = [];
  let total = 0;
  let stopped = false;
  for (const e of wanted) {
    if (/(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(e.path)) continue;
    const kind = assetKind(e.path);
    if (kind) {
      assets.push({ path: e.path, size: e.size, kind });
      continue;
    }
    if (e.size > (LOCK_FILES.test(e.path) ? LIMITS.lockBytes : LIMITS.fileBytes)) {
      tooBig.push(e.path);
      assets.push({ path: e.path, size: e.size, kind: 'large' });
      continue;
    }
    if (texts.length >= LIMITS.textFiles || total + e.size > LIMITS.totalBytes) {
      stopped = true;
      break;
    }
    const buffer = await e.read();
    total += buffer.length;
    const text = decode(buffer, /\.php$/i.test(e.path));
    if (text === null) assets.push({ path: e.path, size: e.size, kind: 'binary' });
    else texts.push({ path: e.path, text });
  }
  if (stopped) notes.push(`The app is very large. Only the first ${MANY.format(texts.length)} files were read.`);
  if (tooBig.length) notes.push(`${tooBig.length === 1 ? 'One file was' : `${MANY.format(tooBig.length)} files were`} too big to read: ${tooBig.slice(0, 3).join(', ')}${tooBig.length > 3 ? ' and others' : ''}.`);
  if (!texts.length) throw new UserError('No readable files were found. Check that you sent the folder with your code in it.');
  const copies = stopped ? [] : [...copied.texts, ...(await readCopies(list, decide))];
  if (copied.list.some((c) => c.product === 'WordPress')) notes.push('WordPress, its known themes and the plugins from its directory were written by others, so their code was not checked. SENTINEL does not look up known problems in plugins and themes. Update them on the dashboard of WordPress, and delete the ones you do not use.');
  return new Project({ name, origin, texts, assets, copies, copied: copied.list, copiedFiles: copied.files, skippedFolders: [...folders.values()].filter((f) => f.kind !== 'tool'), notes, incomplete: stopped });
}

// Libraries and systems for PHP that were put into the app by hand: which ones there are, what belongs to them and how old they are.
async function readCopied(list) {
  const byPath = new Map(list.map((e) => [e.path, e]));
  const open = async (path, limit = LIMITS.fileBytes) => (byPath.get(path)?.size <= limit ? decode(await byPath.get(path).read()) : null);
  const ownName = /"name"\s*:\s*"([^"\n]{1,100})"/.exec((await open('composer.json')) ?? '')?.[1];
  const { found, folders, files } = findCopied([...byPath.keys()], { ownName });
  // Composer writes down what it installed. Without its lock file, that list is the only one.
  const isListed = (path) => byPath.has(path.replace(/[^/]+\/composer\/installed\.json$/, 'composer.lock'));
  const lists = [...byPath.keys()].filter((p) => /(^|\/)vendor\/composer\/installed\.json$/.test(p) && !isListed(p));
  const byComposer = [...byPath.keys()].filter((p) => /(^|\/)vendor\/composer\/(?:installed\.(?:json|php)|autoload_real\.php)$/.test(p)).map((p) => p.replace(/composer\/[^/]+$/, ''));
  const { copied, texts } = await versionsOf(found.filter((f) => !byComposer.some((dir) => `${f.dir}/`.startsWith(dir))), open);
  for (const path of lists.slice(0, 5)) {
    const text = await open(path, LIMITS.lockBytes);
    if (text) texts.push({ path, text });
  }
  return { list: copied, texts, folders, files };
}

// Pages often load jQuery and the like from a folder such as "vendor". Of all that is in there, only those files are read, to see which version they are.
async function readCopies(list, decide) {
  // Tools for PHP, Go and Ruby keep their own packages in such a folder. Nothing in there is loaded by a page.
  const byTool = new Set(list.map((e) => /^(.*\/)?(?=(?:autoload\.php|modules\.txt)$)/.exec(e.path)?.[0].slice(0, -1)).filter(Boolean));
  const isOpen = (e) => {
    const skip = decide(e.path);
    return skip?.kind === 'installed' && /(^|\/)(vendor|bower_components|third[_-]?party|3rdparty)$/i.test(skip.dir) && !byTool.has(skip.dir) && !/\/(bundle|cache|gems|src|tests?|node_modules)\//i.test(e.path.slice(skip.dir.length));
  };
  const out = [];
  let total = 0;
  for (const e of list) {
    if (out.length >= LIMITS.copies) break;
    if (!libraryInName(e.path) || e.size > LIMITS.fileBytes || total + e.size > LIMITS.copyBytes || !isOpen(e)) continue;
    const buffer = await e.read();
    total += buffer.length;
    const text = decode(buffer);
    if (text) out.push({ path: e.path, text });
  }
  return out;
}

function openZip(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, autoClose: false, strictFileNames: false }, (err, zip) => (err ? reject(err) : resolve(zip)));
  });
}

function readEntry(zip, entry, limit) {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err) return reject(err);
      const chunks = [];
      let size = 0;
      stream.on('data', (c) => {
        size += c.length;
        if (size > limit) stream.destroy(new UserError('A file in the ZIP is larger than it claims to be, so it was not read.'));
        else chunks.push(c);
      });
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });
  });
}

function listEntries(zip) {
  return new Promise((resolve, reject) => {
    const entries = [];
    if (zip.entryCount > LIMITS.entries) return reject(new UserError(`The ZIP holds more than ${MANY.format(LIMITS.entries)} files. Leave out installed packages, such as node_modules.`));
    zip.on('entry', (entry) => {
      const isLink = ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000;
      const p = safePath(entry.fileName);
      if (p && !p.endsWith('/') && !isLink) {
        if (entry.generalPurposeBitFlag & 1) return reject(new UserError('The ZIP is protected with a password. Send one without a password.'));
        entries.push({ path: p, size: entry.uncompressedSize, read: () => readEntry(zip, entry, entry.uncompressedSize) });
      }
      zip.readEntry();
    });
    zip.on('end', () => resolve(entries));
    zip.on('error', reject);
    zip.readEntry();
  });
}

function stripCommonFolder(entries) {
  const real = entries.filter((e) => !e.path.startsWith('__MACOSX/'));
  const first = real[0]?.path.split('/')[0];
  if (!first || !real.every((e) => e.path.startsWith(`${first}/`))) return { entries: real, folder: null };
  return { entries: real.map((e) => ({ ...e, path: e.path.slice(first.length + 1) })), folder: first };
}

export async function projectFromZip(buffer, { name, origin = 'zip' } = {}) {
  let zip;
  try {
    zip = await openZip(buffer);
    const { entries, folder } = stripCommonFolder(await listEntries(zip));
    return await buildProject(entries, { name: name || folder || 'Your app', origin });
  } catch (err) {
    if (err instanceof UserError) throw err;
    throw new UserError('This ZIP file could not be opened. It may be damaged. Create it again and retry.');
  } finally {
    zip?.close();
  }
}

export async function projectFromFolder(dir, { name } = {}) {
  const entries = [];
  const walk = async (current, prefix) => {
    for (const item of await readdir(current, { withFileTypes: true })) {
      if (item.isSymbolicLink()) continue;
      const rel = prefix ? `${prefix}/${item.name}` : item.name;
      const full = path.join(current, item.name);
      if (item.isDirectory()) {
        if (item.name !== '.git') await walk(full, rel);
      } else if (item.isFile()) {
        entries.push({ path: rel, size: (await stat(full)).size, read: () => readFile(full) });
      }
      if (entries.length > LIMITS.entries) throw new UserError('The folder holds too many files.');
    }
  };
  await walk(dir, '');
  return buildProject(entries, { name: name || path.basename(path.resolve(dir)), origin: 'folder' });
}

// Accepts the forms people paste: a repository page, a branch page, a clone address or owner/name.
export function parseGithubLink(input) {
  const text = String(input ?? '').trim();
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/tree\/([^?#]+))?\/?(?:[?#].*)?$/.exec(text);
  if (!m || /^\.+$/.test(m[2])) return null;
  let ref;
  try {
    ref = m[3] ? decodeURIComponent(m[3]).replace(/\/$/, '') : null;
  } catch {
    return null;
  }
  if (ref && (!/^[\w./@+-]{1,200}$/.test(ref) || ref.includes('..'))) return null;
  return { owner: m[1], repo: m[2], ref };
}

export async function projectFromGithub({ owner, repo, ref }, { signal, maxZip = LIMITS.zipBytes } = {}) {
  const address = `https://codeload.github.com/${owner}/${repo}/zip/${ref ? ref.split('/').map(encodeURIComponent).join('/') : 'HEAD'}`;
  let response;
  try {
    response = await fetch(address, { signal: AbortSignal.any([AbortSignal.timeout(120_000), ...(signal ? [signal] : [])]), headers: { 'user-agent': 'sentinel-checker' }, redirect: 'error' });
  } catch {
    throw new UserError('GitHub could not be reached. Check the internet connection and try again.');
  }
  if (response.status === 404) throw new UserError('GitHub has no public code at this link. The project may be private or empty, or the link may have a typo. For a private project, upload a ZIP instead.');
  if (!response.ok) throw new UserError(`GitHub did not hand over the code (answer ${response.status}). Try again in a few minutes, or upload a ZIP.`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxZip) throw new UserError(`This project is larger than ${Math.round(maxZip / 1024 / 1024)} MB. Upload a ZIP with only your own code.`);
    chunks.push(chunk);
  }
  return projectFromZip(Buffer.concat(chunks), { name: repo, origin: 'github' });
}
