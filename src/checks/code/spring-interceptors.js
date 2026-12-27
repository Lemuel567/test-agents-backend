// Spring's checks in front of addresses that say themselves which ones they are for:
// registry.addInterceptor(new LoginInterceptor()).addPathPatterns("/admin/**").excludePathPatterns("/admin/login")
import { AUTH } from './about.js';
import { pathsIn } from './paths.js';
import { each, valuesOf } from './trees.js';

const STOPS = /\breturn\s+false\b|\bthrow\s+(?:new\s+)?\w|\breturn@\w+\s+false\b/;

/**
 * toPattern(path): turns "/admin/**" into a pattern.
 * → [{ asksLogin, paths, except, isUnsure: some of its addresses cannot be read }] for the files that isOwn(path) picks
 */
export function interceptorsIn(app, project, toPattern, isOwn) {
  const out = [];
  for (const info of app.infos) {
    if (!/^(java|kotlin)$/.test(info.lang) || !info.text.includes('addInterceptor(') || !isOwn(info.file.path)) continue;
    for (const s of info.statements) {
      each(valuesOf(s, info), (v) => {
        const steps = v.kind === 'name' && v.args ? [v, ...v.steps] : v.steps;
        const first = steps.findIndex((step) => step.name === 'addInterceptor' && step.args);
        if (first < 0) return;
        const cls = classOf(app, info, steps[first].args[0]);
        const gate = { asksLogin: Boolean(cls) && asksLogin(cls), paths: [], except: [], isUnsure: !cls };
        for (const step of steps.slice(first + 1)) {
          const list = step.name === 'addPathPatterns' ? gate.paths : step.name === 'excludePathPatterns' ? gate.except : null;
          if (!list) continue;
          for (const arg of step.args ?? []) {
            const paths = pathsIn(app, arg);
            if (paths.length) list.push(...paths.map((p) => toPattern(p.startsWith('/') ? p : `/${p}`)));
            else gate.isUnsure = true;
          }
        }
        out.push(gate);
      });
    }
  }
  return out;
}

export const isCovered = (gate, path) => (!gate.paths.length || gate.paths.some((p) => p.test(path))) && !gate.except.some((p) => p.test(path));

const asksLogin = (cls) => {
  const code = cls.methods.map((m) => m.info.text.slice(m.head.start, m.info.statements[m.to - 1]?.end ?? m.head.end)).join('\n');
  return AUTH.test(code) && STOPS.test(code);
};

// The class behind "new LoginInterceptor()", "loginInterceptor" (a field with this type) or "loginInterceptor()" (a method that makes one)
function classOf(app, info, arg) {
  const v = arg?.find((x) => x.op === undefined);
  const name = v?.steps?.at(-1)?.name ?? v?.name;
  if (!name) return null;
  const find = (type) => (app.classes.get(type.split('.').at(-1)) ?? []).find((c) => /java|kotlin/.test(c.info.lang)) ?? null;
  const type = new RegExp(`\\b([A-Z]\\w*)(?:<[^<>]*>)?\\s+${name}\\s*(?:[;=,)]|\\(\\s*\\)\\s*\\{)|\\b${name}\\s*:\\s*([A-Z]\\w*)`).exec(info.text);
  return find(name) ?? (type ? find(type[1] ?? type[2]) : null) ?? find(name[0].toUpperCase() + name.slice(1));
}
