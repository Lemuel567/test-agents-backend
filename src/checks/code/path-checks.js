// What a function finds out about a path before it opens the file, or before it hands the path on.
import { checkFor } from './names.js';
import { noteText } from './notes.js';
import { codeOf, holds } from './text.js';
import { isNumberType } from './trees.js';

const INSIDE = String.raw`(?:[^()]|\((?:[^()]|\([^()]*\))*\))*`; // What stands between the brackets of a call
const NAME = /^[\w@]+(?:\??\.\w+(?:\(\))?)*$/;
const LOOKS_UP = /([\w@.()]+?)\??\s*\.(?:contains|Contains|include\?|indexOf|IndexOf)\s*\(\s*["']\.\.[\\/]*["']/g; // path.Contains("..")
const LOOKS_UP_IN_GO = /\bstrings\.Contains\(\s*([\w.]+)\s*,\s*["`]\.\.[\\/]*["`]/g;
const CALL = new RegExp(String.raw`(?<![\w.]new )\b([A-Za-z_]\w*[?!]?)\s*\((${INSIDE})\)`, 'g');
// var row = await orderRepository.findByName(name)
const ROW = new RegExp(String.raw`\b(\w+)\s*(?:,\s*\w+\s*)?:?=\s*(?:await\s+)?[\w.()]*?\b\w*(?:[dD]ao|DAO|[rR]epo(?:sitory)?|[mM]apper|[sS]tore|[cC]ontext|[dD]b|entityManager|em|[uU]nitOfWork)(?:\(\))?(?:\.\w+)*?\.\w*(?:[fF]ind|[gG]et|[lL]oad|[sS]elect|[qQ]uery|[fF]irst|[sS]ingle)\w*(?:<\w+>)?\((${INSIDE})\)([^;\n]*)`, 'g');
const CHECKS = /valid|check|verif|ensure|assert|safe|within|inside|allowed|guard/i;

// Whether a function of the app says if a path is right: GetFullPath(Path.Combine(root, name)).StartsWith(root)
function looksAtPaths(app, fn, depth = 0) {
  if (fn.looksAtPaths !== undefined) return fn.looksAtPaths;
  fn.looksAtPaths = false; // Also stops functions that call each other.
  if (!CHECKS.test(fn.name) && !/^(?:Task<|ValueTask<)?(?:bool|boolean|Boolean)\b/.test(fn.type ?? '') && !/\?$/.test(fn.name)) return false;
  return (fn.looksAtPaths = holds(fn, checkFor('file', fn.info.lang)) || (depth < 2 && callsIn(codeOf(fn)).some((c) => own(app, fn, c.name).some((f) => f !== fn && looksAtPaths(app, f, depth + 1)))));
}
const callsIn = (text) => [...text.matchAll(CALL)].flatMap(([, name, args]) => [{ name, args }, ...(args.includes('(') ? callsIn(args) : [])]);
const own = (app, fn, name) => (app.byName.get(name) ?? []).filter((f) => f.info.lang === fn.info.lang);
const partsOf = (args) => args.replace(new RegExp(String.raw`\(${INSIDE}\)`, 'g'), (m) => (m === '()' ? m : '(…)')).split(',').map((a) => a.trim());

// The names whose path a function looks at: "path", "file.FileName"
function checkedPaths(app, fn) {
  if (fn.checkedPaths) return fn.checkedPaths;
  const names = new Set();
  fn.checkedPaths = names;
  const text = codeOf(fn);
  const keep = (name) => { if (NAME.test(name)) names.add(name.replace(/\?/g, '')); };
  if (text.includes('..')) for (const re of [LOOKS_UP, LOOKS_UP_IN_GO]) for (const m of text.matchAll(re)) keep(m[1].replace(/^.*?(?=\b[\w@.]+$)/, ''));
  for (const c of callsIn(text)) {
    const list = own(app, fn, c.name).filter((f) => f !== fn);
    if (list.length && list.every((f) => looksAtPaths(app, f))) partsOf(c.args).forEach(keep);
  }
  for (const name of [...names]) if (/^\w+$/.test(name)) for (const m of text.matchAll(new RegExp(String.raw`\b${name}\s*=\s*([\w@.]+(?:\(\))?)\s*;`, 'g'))) keep(m[1]); // var name = file.FileName;
  // A name that is the key of a row in the own database: if there is no such row, the function stops.
  for (const [, row, args, rest] of text.matchAll(ROW)) {
    const stops = new RegExp(String.raw`\bif\s*\(?[^{};]*?(?:\b${row}\s*[!=]=\s*(?:null|nil)|\bnull\s*==\s*${row}\b|\b${row}\s+is\s+null|!\s*${row}\b|\berr\s*!=\s*nil)[^{};]*?\)?\s*\{?\s*(?:throw|return)\b`);
    if (/orElseThrow|\?\?\s*throw/.test(rest) || stops.test(text)) partsOf(args).forEach(keep);
  }
  return names;
}

const NAME_OF_UPLOAD = /^(?:FileName|getOriginalFilename|getSubmittedFileName|originalFilename|Filename|original_filename)$/;

/** Whether this function has looked at the path in a value: name, file.FileName, or the file whose name it has looked at */
export function hasLookedAt(app, fn, v) {
  const names = checkedPaths(app, fn);
  if (!names.size) return false;
  const full = [v.name, ...v.steps.map((s) => s.name)].join('.');
  for (const name of names) {
    const plain = name.replace(/\(\)/g, '');
    if (full === plain || full.startsWith(`${plain}.`) || (plain.startsWith(`${full}.`) && NAME_OF_UPLOAD.test(plain.slice(full.length + 1)))) return true;
  }
  return false;
}

// Only letters, numbers and hyphens: [a-z0-9-]+, \d+, logo|background
function isPlain(pattern) {
  const sets = pattern.match(/\[[^\]]*\]/g) ?? [];
  const rest = pattern.replace(/\[[^\]]*\]/g, '').replace(/\{[\d,]+\}/g, '').replace(/\\+[wd-]/g, '');
  return sets.every((s) => /^[\w-]*$/.test(s.slice(1, -1).replace(/\\+[wd-]/g, ''))) && /^[\w()|+*?-]*$/.test(rest);
}

/** A place in an address that only takes plain names: @Path("{id: [a-z0-9-]+}"), [HttpGet("{id:guid}")] */
export function isPlainPlace(fn, p) {
  if (isNumberType(p.type)) return false;
  const label = p.notes.map(noteText).map((t) => /\(['"]?([\w-]+)['"]?\)$/.exec(t)?.[1]).find(Boolean) ?? p.name;
  const place = new RegExp(String.raw`\{\*{0,2}${label.replace(/\W/g, '\\$&')}\s*:\s*((?:[^{}]|\{[\d,]+\})+)\}`);
  for (const note of [...fn.notes, ...(fn.cls?.notes ?? [])]) {
    const found = place.exec(noteText(note))?.[1].trim();
    if (found) return fn.info.lang === 'csharp' ? /^(?:int|long|guid|alpha|bool|datetime|decimal|double|float)\b/.test(found) || isPlain(/^regex\(\^?(.+?)\$?\)$/.exec(found)?.[1] ?? '.') : isPlain(found.replace(/^\^|\$$/g, ''));
  }
  return false;
}
