// What is wrong with a link that asks for an address by its name: no address has the name, or a value is missing.
import { named, text } from './python-about.js';
import { brief } from './reading.js';

/** The names of the values in an address: /notes/<int:note_id> → note_id */
export const needsOf = (path) => [...(path ?? '').matchAll(/<(?:[\w.]+(?:\((?:[^()]|\([^()]*\))*\))?:)?(\w+)>/g)].map((m) => m[1]);
const LEFT_OUT = {
  title: 'A link leaves out a value that its address needs',
  why: 'The server works out the address from the name and the values. When one is missing, it stops, and the whole page shows an error, not only the link.',
  fix: 'Hand the value over with the name.', example: 'url_for("show_note", note_id=note.id)\n\n{% url "show_note" note.id %}',
};

/** What is wrong with a link in Flask: { note, sure, more } or null. args: what url_for() gets. */
export function wrongFlaskLink({ names, isOpen, blueprints }, args, project) {
  const name = text(args[0]);
  if (!name || !names.size || /(?:^|\.)static$/.test(name)) return null;
  const found = name.startsWith('.') ? [...names].filter(([n]) => n.endsWith(name)).flatMap(([, x]) => x) : names.get(name);
  if (found?.length) {
    if (args.some((a) => /^\*/.test(a)) || found.some((f) => !f.path || f.more) || project.ask('fills in addresses', (code) => /url_defaults|url_value_preprocessor/.test(code))) return null;
    const missing = found.map((f) => needsOf(f.path).find((n) => named(args, n) === null));
    return missing.every(Boolean) ? { sure: true, note: `"${name}" needs "${missing[0]}", because its address is ${brief(found[0].path, 50)}`, more: LEFT_OUT } : null;
  }
  const last = name.split('.').at(-1);
  const near = [...names.keys()].filter((n) => n.split('.').at(-1) === last);
  const owner = name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : null;
  if (near.length) return { sure: !owner || blueprints.has(owner), note: `No address has the name "${name}". It is called "${near[0]}"${near[0].includes('.') ? `, because it belongs to the blueprint "${near[0].slice(0, near[0].lastIndexOf('.'))}"` : ''}` };
  if (isOpen || (owner && !blueprints.has(owner))) return null;
  const alike = closest(name, names.keys());
  return { sure: true, note: `No address has the name "${name}"${alike ? `. There is one with the name "${alike}"` : ''}` };
}

/** What is wrong with a link in Django. given: { count, keys } of the values, or null when they cannot be told. */
export function wrongDjangoLink({ names, spaces, folders, outside, hasRouter, isOpen, lists }, name, given) {
  if (!names.size || /[./]/.test(name)) return null;
  const found = names.get(name);
  if (found) {
    if (!given || !found.length || found.some((f) => f.isRegex || f.more || f.pattern === null || isInAddress(lists, f.info.path))) return null;
    const fits = found.some((f) => {
      const needs = needsOf(f.pattern);
      return given.keys.length ? given.keys.length === needs.length && given.keys.every((k) => needs.includes(k)) : given.count === needs.length;
    });
    if (fits) return null;
    const [f] = found;
    const needs = needsOf(f.pattern);
    return { sure: true, more: LEFT_OUT, note: `The address of "${name}" is "${brief(f.pattern, 50)}". ${needs.length ? `It needs ${needs.map((n) => `"${n}"`).join(' and ')}` : 'It takes no value'}, but the link gives ${given.keys.length ? given.keys.map((n) => `"${n}"`).join(' and ') : given.count || 'none'}` };
  }
  if (hasRouter && /-\w+$/.test(name)) return null;
  const at = name.lastIndexOf(':');
  const space = at < 0 ? null : name.slice(0, at);
  const near = [...names.keys()].filter((n) => n.split(':').at(-1) === name.slice(at + 1));
  if (space !== null && !spaces.has(space)) {
    const own = folders.get(space);
    if (own && !own.space && near.length) return { sure: true, note: `No address has the name "${name}". ${own.info.path} has no app_name, so it is called "${near[0]}"` };
    return outside || isOpen || !near.length ? null : { sure: false, note: `No address has the name "${name}". It is called "${near[0]}"` };
  }
  if (space === 'admin' || (space === null && outside && !near.length) || isOpen) return null;
  const alike = near[0] ?? closest(name, names.keys());
  return { sure: !(outside && space === null), note: `No address has the name "${name}"${alike ? `. ${near.length ? 'It is called' : 'There is one with the name'} "${alike}"` : ''}` };
}
// path("<int:shop>/", include("notes.urls")): every address in it needs one more value.
export const isInAddress = (lists, path, seen = []) => !seen.includes(path) && [...lists.values()].some((by) => by.includes.some((i) => i.to === path && (/[<(]/.test(i.pattern ?? '<') || isInAddress(lists, by.info.path, [...seen, path]))));

// A name that differs in one or two letters, or holds the other one
export function closest(name, names) {
  const flat = (x) => x.toLowerCase().replace(/[^a-z\d]/g, '');
  const own = flat(name);
  let best = null;
  for (const n of names) {
    const other = flat(n);
    const far = own === other ? 0 : own.length > 3 && Math.abs(own.length - other.length) < 3 ? distance(own, other) : 9;
    if (far <= (own.length > 6 ? 2 : 1) && far < (best?.far ?? 9)) best = { n, far };
  }
  return best?.n ?? null;
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let k = 1; k <= b.length; k++) next[k] = Math.min(row[k] + 1, next[k - 1] + 1, row[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
