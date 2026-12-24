// Notes above classes and methods: @GetMapping("/orders"), [Authorize(Roles = "Admin")]
import { argumentsOf } from './trees.js';
import { plainOf } from './words.js';

/**
 * Azure Functions in Java and C#: run([HttpTrigger(AuthorizationLevel.Anonymous, "delete", Route = "orders/{id}")] HttpRequestData request).
 * → { methods, path, guards }, or null. Every other level asks for a key.
 */
export function functionTrigger(info, fn) {
  const note = fn.params.flatMap((p) => p.notes).find((n) => n.name === 'HttpTrigger');
  if (!note) return null;
  const args = noteArgs(note, info.lang);
  const textOf = (a) => info.text.slice(a.s, a.e);
  const quoted = (a) => /"([^"\n]*)"/.exec(textOf(a ?? { s: 0, e: 0 }))?.[1];
  const labelled = (name) => args.find((a) => a.label?.toLowerCase() === name);
  const level = labelled('authlevel') ?? args.find((a) => /AuthorizationLevel\./.test(textOf(a)));
  const own = quoted(labelled('route')) ?? fn.notes.filter((n) => /^Function(?:Name)?$/.test(n.name)).map((n) => noteText(n).replace(/^\w+\(['"]?|['"]?\)$/g, ''))[0] ?? fn.name;
  const verbs = args.flatMap((a) => (a === level || (a.label && a.label !== 'methods') ? [] : [...textOf(a).matchAll(/\b(get|post|put|patch|delete)\b/gi)].map((m) => m[1].toUpperCase())));
  return { methods: verbs.length ? [...new Set(verbs)] : ['ALL'], path: `/api/${own}`, guards: level && !/anonymous/i.test(textOf(level)) || !level && info.lang === 'java' ? ['key check'] : [] };
}

export const noteArgs = (note, lang) => argumentsOf(note.items, lang);
export const noteText = (note) => (note.items.length ? `${note.name}(${note.items.map((w) => (w.t === 'str' ? `'${plainOf(w)}'` : w.v)).join('')})` : note.name);
