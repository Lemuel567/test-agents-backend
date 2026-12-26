// Laravel says in other files which checks stand in front of an address: where the file with the addresses is loaded
// (app/Providers/RouteServiceProvider.php), and in groups of checks such as "api" (app/Http/Kernel.php, bootstrap/app.php).
import { closing, withoutComments } from '../text/reading.js';

const NAME = /(\\?[A-Za-z][\w\\]*)::class|['"]([\w.:,-]{1,120})['"]/g;
const namesIn = (text) => [...text.matchAll(NAME)].map((m) => m[1] ?? m[2]);
const plainFiles = (project, pattern) => project.files.filter((f) => pattern.test(f.path) && !f.isTest).map((f) => withoutComments(f.text, 'php'));

/** Name of a group → the names of its checks */
export function checkGroups(project) {
  const out = new Map();
  const add = (name, text) => /^\s*remove\s*:/.test(text) || out.set(name, [...(out.get(name) ?? []), ...namesIn(text)]);
  for (const text of plainFiles(project, /(^|\/)(?:Kernel|app)\.php$/)) {
    const m = /\$middlewareGroups\s*=\s*\[/.exec(text);
    if (m) {
      const from = m.index + m[0].length;
      for (const [, name, list] of text.slice(from, closing(text, from - 1)).matchAll(/['"]([\w.-]{1,60})['"]\s*=>\s*\[([^\]]*)\]/g)) add(name, list);
    }
    if (!/withMiddleware\(/.test(text)) continue;
    for (const [, name, list] of text.matchAll(/->\s*(api|web)\(([^;]{0,2000}?)\)\s*(?:;|->)/g)) add(name, list);
    for (const [, name, list] of text.matchAll(/->\s*(?:appendToGroup|prependToGroup|group)\(\s*['"]([\w.-]{1,60})['"]\s*,([^;]{0,2000}?)\)\s*(?:;|->)/g)) add(name, list);
  }
  return out;
}

/** The names of the checks that stand where a file such as routes/api.php is loaded */
export function checksWhereLoaded(project) {
  const texts = plainFiles(project, /ServiceProvider\.php$|(^|\/)bootstrap\/app\.php$/);
  return (path) => {
    const name = /(?:^|\/)(routes\/[\w/.-]+\.php)$/.exec(path)?.[1];
    if (!name) return [];
    const out = [];
    let isLoaded = false;
    for (const text of texts) {
      for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
        const from = text.lastIndexOf('Route::', at);
        const part = from >= 0 && at - from < 4000 ? text.slice(from, at) : '';
        if (part) isLoaded = true;
        for (const m of part.matchAll(/['"]middleware['"]\s*=>\s*(\[[^\]]*\]|['"][^'"\n]*['"])|(?:->|::)middleware\(\s*([^()]*)\)/g)) out.push(...namesIn(m[1] ?? m[2]));
      }
    }
    return isLoaded ? out : name === 'routes/web.php' ? ['web'] : name === 'routes/api.php' ? ['api'] : [];
  };
}

// Turns away everybody who is not logged in. Asking whether the account of somebody who is logged in is still active is something else.
const NEEDS_LOGIN = new RegExp([
  String.raw`!\s*\(?\s*(?:\\?Auth::(?:guard\([^()]*\)->)?(?:check|user|id)\(\)|auth\([^()]*\)->(?:check|user|id)\(\)|\$request->user\([^()]*\))(?!\s*\??->)`,
  String.raw`(?:\\?Auth::(?:guard\([^()]*\)->)?|auth\([^()]*\)->)guest\(\)`,
  String.raw`->\s*authenticate\(`,
  String.raw`(?:->|::)user\([^()]*\)\s*={2,3}\s*null|is_null\(\s*[^()]*(?:->|::)user\(`,
].join('|'));
export const needsLogin = (code) => NEEDS_LOGIN.test(code);
export const ASKS_PERMISSION = /\b\w*[pP]ermission\w*\s*\(|->can(?:not)?\(|\bGate::|->authorize\(|\bis_?[aA]dmin|[hH]as_?[rR]ole|->role\b|\b(?:Permission|Role)s?::\w/;
