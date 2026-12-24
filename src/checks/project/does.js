// What a function of a JavaScript app does, together with the app's own functions that it calls:
// app.post('/orders', async (req, res) => res.json(await placeOrder(req.body))), where placeOrder() writes to the database.
import { createLocator } from '../js/calls.js';

const STEPS = 3;
const MOST = 60;

export function createDoes(project, facts) {
  const locate = createLocator(project, facts);

  function followed(path, call) {
    if (!call.module) return { path, info: facts.get(path)?.inside.get(call.at) };
    const to = locate(path, call.module, call.name);
    return to && { path: to.path, info: facts.get(to.path)?.exports[to.name] };
  }

  return function does(path, found) {
    const all = { ...found };
    const seen = new Set();
    let list = [[path, found]];
    for (let step = 0; step < STEPS && list.length; step++) {
      const next = [];
      for (const [from, info] of list) {
        for (const call of info.calls ?? []) {
          const to = followed(from, call);
          if (!to?.info?.line || seen.has(to.info) || seen.size > MOST) continue;
          seen.add(to.info);
          next.push([to.path, to.info]);
        }
      }
      for (const [, info] of next) {
        all.writes ||= info.writes;
        all.reads ||= info.reads;
        all.signed ||= info.hasSignature;
        all.once ||= info.once;
        // Words such as "token" can mean anything further on. Asking for the session, or answering 401, cannot.
        if (info.asks) for (const key of ['auth', 'owner', 'self']) all[key] = true;
        if (info.asks) all.role ||= info.role;
      }
      list = next;
    }
    all.byId ||= Boolean(found.takesId && (all.reads || all.writes));
    return all;
  };
}
