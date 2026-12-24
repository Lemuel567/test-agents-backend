// What the readers of package lists have in common.
import { looseJson } from '../../engine/resolve.js';

export const json = (file) => looseJson(file.text) ?? {};
export const lineOf = (file, text) => Math.max(1, file.lines.findIndex((l) => l.includes(text)) + 1);

// Finds the line of a package in its lock file without searching the whole text for each one.
export function lineFinder(file, pattern) {
  let index = null;
  return (key) => {
    if (!index) {
      index = new Map();
      file.lines.forEach((l, i) => {
        const m = pattern.exec(l);
        if (m && !index.has(m[1])) index.set(m[1], i + 1);
      });
    }
    return index.get(key) ?? 1;
  };
}

// Keeps one entry for each package and version. When several apps in one project have it, the one that tells most stays:
// from an app that needs it to run, and from a list that names it.
export function keepBest(out, key, item) {
  const rank = (p) => (p.dev ? 0 : 2) + (p.direct ? 1 : 0);
  const known = out.get(key);
  if (!known || rank(item) > rank(known)) out.set(key, item);
}

// Which of the listed packages leads to each package, nearest first. parents: Map(id → Set(ids that need it)).
// stops(id): true for packages that are left out, together with what only they bring in.
export function reach(ids, parents, stops = () => false) {
  const children = new Map();
  for (const [child, from] of parents) for (const p of from) (children.get(p) ?? children.set(p, []).get(p)).push(child);
  const via = new Map();
  let queue = [...ids].map((n) => [n, n]);
  while (queue.length) {
    const next = [];
    for (const [id, top] of queue) {
      if (via.has(id) || stops(id)) continue;
      via.set(id, top);
      for (const c of children.get(id) ?? []) if (!via.has(c)) next.push([c, top]);
    }
    queue = next;
  }
  return via;
}
