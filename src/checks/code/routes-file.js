// Play and Revel keep their addresses in a file of their own, conf/routes:
// DELETE  /orders/:id   controllers.OrderController.delete(id: Long)
import { noteText } from './notes.js';
import { joined } from './paths.js';

const LINE = /^[ \t]*(GET|POST|PUT|PATCH|DELETE|\*)[ \t]+(\/\S*)[ \t]+@?([\w.]+)\.(\w+)/;
const GUARD = /^(?:Authenticated|Security|With|Restrict|SubjectPresent|Dynamic|Pattern|\w*(?:Auth|Secured|Login)\w*)$/;

export function fileRoutes(app, project, add) {
  const code = app.infos.map((i) => (i.lang === 'go' || i.lang === 'java' ? i.text : '')).join('\n');
  // revel.InterceptMethod(App.CheckUser, revel.BEFORE), and a filter in front of the whole Play app
  const isCentral = /\brevel\.Intercept(?:Method|Func)\(/.test(code) || /extends\s+(?:Essential)?(?:Http)?Filters?\b/.test(code);
  for (const file of project.files) {
    if (!/(?:^|\/)conf\/(?:routes|[\w.-]+\.routes)$/.test(file.path)) continue;
    file.text.split('\n').forEach((line, i) => {
      const m = LINE.exec(line);
      const name = m?.[3].split('.').at(-1);
      if (!m || /^(?:Assets|Static|ExternalAssets)$/.test(name)) return;
      const cls = (app.classes.get(name) ?? [])[0] ?? null;
      const fn = [...(cls?.methods ?? []), ...(app.byName.get(m[4]) ?? []).filter((f) => f.owner === name)].find((f) => f.name === m[4]) ?? null;
      const guards = [...(cls?.notes ?? []), ...(fn?.notes ?? [])].filter((n) => GUARD.test(n.name.split('.').at(-1))).map(noteText);
      add(fn, { method: m[1] === '*' ? 'ALL' : m[1], path: joined(m[2]), file: file.path, line: i + 1, guards, central: isCentral });
    });
  }
}
