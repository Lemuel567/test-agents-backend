// React Router and Remix: "export const middleware = [requireLogin]" in a layout runs before every page below it.
// A check in the loader of a layout is no protection, because the loaders of the layout and the page run side by side.
import { callsIn, withoutComments } from '../text/reading.js';
import { GUARD_NAME } from './gates.js';

const ENDINGS = ['tsx', 'ts', 'jsx', 'js'];
const STOPS = /\bredirect\w*\(|\b40[13]\b|\bthrow\b|Unauthori[sz]ed|Forbidden/;

// The files that stand around a page, from the outside to the inside.
function around(project, path) {
  const [, top, inside] = /^((?:.*\/)?app\/)(.+)\.\w+$/.exec(path) ?? [];
  if (!inside) return [];
  const names = [`${top}root`];
  const parts = inside.split('/');
  for (let i = 1; i < parts.length; i++) {
    const folder = `${top}${parts.slice(0, i).join('/')}`;
    names.push(`${folder}/_layout`, `${folder}/layout`, folder); // routes/admin/_layout.tsx, or routes/admin.tsx next to the folder
  }
  // routes/admin.orders.$id.tsx stands in routes/admin.tsx and routes/admin.orders.tsx.
  const words = parts.at(-1).split('.');
  for (let i = 1; i < words.length; i++) {
    const name = `${top}${[...parts.slice(0, -1), words.slice(0, i).join('.')].join('/')}`;
    names.push(name, `${name}/route`);
  }
  const files = names.flatMap((name) => ENDINGS.map((end) => project.byPath.get(`${name}.${end}`))).filter(Boolean);
  // layout('./layouts/admin.tsx', [route('orders/:id', './routes/orders.tsx')]) in app/routes.ts
  const map = ENDINGS.map((end) => project.byPath.get(`${top}routes.${end}`)).find(Boolean);
  if (map) {
    for (const call of callsIn(withoutComments(map.text, map.lang), /^(?:layout|route)$/)) {
      const file = call.args.map((a) => /^\s*['"`](?:\.\/)?([\w$./()+-]+\.[jt]sx?)['"`]\s*$/.exec(a)?.[1]).find(Boolean);
      const isAround = file && call.args.some((a) => /^\s*\[/.test(a) && a.includes(path.slice(top.length)));
      if (isAround && project.byPath.has(`${top}${file}`)) files.push(project.byPath.get(`${top}${file}`));
    }
  }
  return files;
}

// The names of the login checks that run before a page.
export function checksBefore(project, facts, path) {
  const found = new Set();
  for (const file of new Set([...around(project, path), project.byPath.get(path)])) {
    for (const step of facts.get(file?.path)?.runsFirst ?? []) {
      const from = step.module ? project.resolveImport(file.path, step.module)?.path : file.path;
      const info = step.info ?? facts.get(from)?.exports[step.name];
      if (!info?.line) {
        if (GUARD_NAME.test(step.label)) found.add(step.label);
        continue;
      }
      const code = /^[\s\S]{0,3000}?\n\}/.exec(project.byPath.get(from)?.text.slice(info.at) ?? '')?.[0] ?? '';
      if (info.passes || !STOPS.test(code)) continue;
      const asksOthers = (info.helpers ?? []).some((h) => facts.get(h.module ? project.resolveImport(from, h.module)?.path : from)?.exports[h.name]?.auth);
      if (info.auth || info.role || asksOthers) found.add(GUARD_NAME.test(step.label) ? step.label : info.role ? 'role check' : 'login check');
    }
  }
  return [...found];
}
