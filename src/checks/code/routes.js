// The addresses that Java, Kotlin, C#, Go, Ruby and PHP apps answer, and which checks stand in front of each.
import { describe } from './about.js';
import { joined } from './paths.js';
import { codeIgniterRoutes } from './routes-codeigniter.js';
import { routesByName } from './routes-by-name.js';
import { dotnetRoutes } from './routes-dotnet.js';
import { fileRoutes } from './routes-file.js';
import { goRoutes } from './routes-go.js';
import { javaRoutes } from './routes-java.js';
import { phpRoutes } from './routes-php.js';
import { railsRoutes } from './routes-ruby.js';
import { symfonyRoutes } from './routes-symfony.js';

export function routesOf(app, project) {
  const out = [];
  // before: functions that run in front of this one, such as set_article in Rails. more: what else is known about it.
  const add = (fn, { answersText, isBlock, before, more, ...route }) => {
    if (fn) fn.route ??= { answersText, isBlock };
    const handler = { ...(fn ? describe(app, fn, before) : { known: false }), ...more };
    const byGuard = (route.guards ?? []).some((g) => /#\w+|owner/i.test(g)); // @PreAuthorize("@orders.isOwner(#id)")
    out.push({ guards: [], central: false, reached: true, crash: false, isFollowed: true, ...route, of: fn, path: joined(route.path), handler: byGuard ? { ...handler, owner: true, self: true } : handler });
  };
  const langs = new Set(app.infos.map((i) => i.lang));
  if (langs.has('java') || langs.has('kotlin')) javaRoutes(app, project, add);
  if (langs.has('csharp') || project.files.some((f) => f.path.endsWith('.razor'))) dotnetRoutes(app, project, add);
  if (langs.has('go')) goRoutes(app, add);
  if (langs.has('ruby')) railsRoutes(app, project, add);
  fileRoutes(app, project, add);
  phpRoutes(project, add);
  symfonyRoutes(project, add);
  codeIgniterRoutes(project, add);
  routesByName(project, add);
  return out;
}
