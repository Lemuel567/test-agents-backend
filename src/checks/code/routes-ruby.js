// The addresses of Rails (config/routes.rb) and Sinatra apps, and the checks in front of them.
import { ABOUT_LOGIN, hasOtherJob } from '../login-names.js';
import { blockFunction, GUARD, joined, pathsIn } from './paths.js';
import { valuesOf } from './trees.js';
import { plainOf } from './words.js';

const ACTIONS = [['index', 'GET', ''], ['new', 'GET', '/new'], ['create', 'POST', ''], ['show', 'GET', '/:id'], ['edit', 'GET', '/:id/edit'], ['update', 'PATCH', '/:id'], ['destroy', 'DELETE', '/:id']];
const VERB = /^(get|post|put|patch|delete|match)$/;
// unless current_user … redirect_to login_path, head :unauthorized
const TURNS_AWAY = /\b401\b|unauthorized|head\s+:forbidden|(?:unless\s+\(?\s*|!\s*)(?:current_user|Current\.(?:user|session)|session\[|logged_in|signed_in|user_signed_in)|current_user\.(?:nil|blank)\?|redirect_to\s*\(?\s*(?:login|new_session|sign_in)/;
// head :forbidden unless Current.user.can_edit?(@note): this one looks at the record, not only at the login.
const ABOUT_THIS = /\bcan_?\w*\?\s*\(?[^\n]*@\w|@\w+\.(?:user|owner|author|creator)\b/;
const LOOKS_UP = /^(?:set|load|find|get|fetch|correct|check|ensure|require|authorize|verify|assign)_/; // before_action :set_article
const OFTEN = /verify_authenticity|set_locale|logg(?:er|ing)|(?:^|_)logs?(?:$|_(?!in\b|on\b|out\b))|cors|format|json|layout|time_?zone|configure|protect_from|exception/i;

const word = (seq) => {
  const v = seq?.find((x) => x.op === undefined);
  return v?.kind === 'sym' ? v.name : v?.kind === 'text' ? plainOf(v.word) : null;
};
const words = (seq) => {
  const v = seq?.find((x) => x.op === undefined);
  if (v?.kind === 'group') return v.args.flatMap(words);
  if (v?.kind === 'text' && v.word.words) return plainOf(v.word).split(/\s+/).filter(Boolean);
  const one = word(seq);
  return one === null ? [] : [one];
};
const blockOf = (s) => s.items.findLast((w) => w.t === 'block');
const labelled = (args, name) => args.find((a) => a.label === name);
const camel = (name) => name.split('_').map((x) => x[0]?.toUpperCase() + x.slice(1)).join('');
const singular = (name) => name.replace(/ies$/, 'y').replace(/(ss|us)$/, '$1').replace(/([^s])s$/, '$1');

// Some checks only find out who someone is, and let everyone through: def authenticate_user; @user = User.find_by(…); end
const STOPS = /\b(?:redirect\w*|render\w*|head|raise|throw|halt|super|warden|yield|deny\w*|den(?:y|ied)\w*|unauthori[sz]ed\w*|forbid\w*|forbidden|not_authenticated|request_http_\w+|\w*(?:require|ensure|authenticat|authori[sz]|verif|protect|check)\w*)\b|\w!(?!=)/;
function neverStops(n) {
  const code = n.text.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""').replace(/#[^{\n][^\n]*/g, '').replace(/^\s*(?:private\s+)?def\s+[^\n]*/, '');
  return code.trim() !== '' && !STOPS.test(code);
}

export function railsRoutes(app, project, add) {
  const known = new Map(); // Class → the parts it takes in
  const infos = app.infos.filter((i) => i.lang === 'ruby');
  for (const info of infos) if (/(^|\/)config\/routes(\.rb$|\/)/.test(info.file.path)) for (const s of info.statements) if (/(^|\s)routes\.draw\b|\.routes\.(?:draw|append)/.test(info.text.slice(s.start, s.end)) || (/config\/routes\//.test(info.file.path) && !s.inside)) {
    const block = s.items.findLast((w) => w.t === 'block');
    if (block) walk(info, block, { path: '', module: '', guards: [], controller: null });
    else if (!s.inside) line(info, s, { path: '', module: '', guards: [], controller: null });
  }
  for (const info of infos) if (/sinatra|Sinatra::|Grape::API/.test(info.text)) sinatra(app, info, add);

  function walk(info, block, ctx) {
    for (let i = block.from; i < block.to; i++) if (info.statements[i].inside === block) line(info, info.statements[i], ctx);
  }

  function line(info, s, ctx) {
    const v = valuesOf(s, info).find((x) => x.op === undefined && x.kind === 'name');
    if (!v) return;
    const args = v.args ?? [];
    const block = s.items.findLast((w) => w.t === 'block');
    const first = args.filter((a) => !a.label).flatMap(words);
    const inner = (more) => block && walk(info, block, { ...ctx, ...more });
    const place = { file: info.file.path, line: s.line };
    const module = labelled(args, 'module') ? joinModule(ctx.module, word(labelled(args, 'module'))) : ctx.module;
    if (v.name === 'namespace') inner({ path: joined(ctx.path, word(labelled(args, 'path')) ?? first[0]), module: joinModule(ctx.module, word(labelled(args, 'module')) ?? first[0]), resource: null });
    else if (v.name === 'scope') inner({ path: joined(ctx.path, word(labelled(args, 'path')) ?? first[0] ?? ''), module, resource: null });
    else if (/^(authenticate|authenticated)$/.test(v.name)) inner({ guards: [...ctx.guards, 'authenticate'] });
    else if (v.name === 'constraints') inner({ guards: /admin|auth|session|warden/i.test(info.text.slice(v.s, block?.s ?? v.e)) ? [...ctx.guards, 'login check'] : ctx.guards });
    else if (v.name === 'member') inner({ path: joined(ctx.path.replace(/\/:\w+_id$/, ''), ctx.isSingle ? '' : ':id'), onMember: true });
    else if (v.name === 'collection') inner({ path: ctx.path.replace(/\/:\w+_id$/, ''), onMember: true });
    else if (v.name === 'resources' || v.name === 'resource') {
      const isSingle = v.name === 'resource';
      for (const name of first) {
        const only = labelled(args, 'only') ? words(labelled(args, 'only')) : null;
        const except = words(labelled(args, 'except'));
        const controller = word(labelled(args, 'controller')) ?? (isSingle ? `${name}s` : name);
        const path = joined(ctx.path, word(labelled(args, 'path')) ?? name);
        for (const [action, method, end] of ACTIONS) {
          if ((only && !only.includes(action)) || except.includes(action) || (isSingle && action === 'index')) continue;
          send(module, controller, action, { method, path: joined(path, isSingle ? end.replace('/:id', '') : end), ...place, guards: ctx.guards }, isSingle ? name : null, !only);
        }
        inner({ path: isSingle ? path : joined(path, `:${singular(name)}_id`), module, resource: controller, isSingle, onMember: false });
      }
    } else if (VERB.test(v.name) && args.length) {
      const pair = args.find((a) => a.label && /#/.test(word(a) ?? '') && !/^(to|as|via|on|controller|action|defaults|constraints)$/.test(a.label)); // get "x" => "users#show"
      const to = word(labelled(args, 'to')) ?? (pair ? word(pair) : null);
      const via = words(labelled(args, 'via')).map((x) => x.toUpperCase());
      const methods = v.name === 'match' ? (via.includes('ALL') || !via.length ? ['ALL'] : via) : [v.name.toUpperCase()];
      const onMember = word(labelled(args, 'on')) === 'member';
      const base = onMember ? joined(ctx.path.replace(/\/:\w+_id$/, ''), ':id') : word(labelled(args, 'on')) === 'collection' ? ctx.path.replace(/\/:\w+_id$/, '') : ctx.path;
      for (const path of pair ? [pair.label] : first) {
        const parts = path.replace(/^\/|\(.{0,200}\)$/g, '').split('/');
        const [controller, action] = to?.includes('#') ? to.split('#') : [word(labelled(args, 'controller')) ?? ctx.resource ?? parts.slice(0, -1).join('/'), to ?? word(labelled(args, 'action')) ?? parts.at(-1)];
        for (const method of methods) send(module, controller, action, { method, path: joined(base, path.replace(/\(\.?:format\)/, '')), ...place, guards: ctx.guards });
      }
    } else if (v.name === 'root') {
      const to = word(labelled(args, 'to')) ?? first[0];
      if (to?.includes('#')) send(module, ...to.split('#'), { method: 'GET', path: joined(ctx.path, '/'), ...place, guards: ctx.guards });
    } else if (block && !/^(devise_\w+|use_doorkeeper|direct|resolve)$/.test(v.name)) inner({});
  }

  function send(module, controller, action, route, other = null, isWhole = false) {
    const found = controllerOf(module, controller) ?? (other ? controllerOf(module, other) : null);
    const fn = found ? lineage(found).flatMap((c) => c.methods).find((m) => m.name === action) : null;
    if (isWhole && !fn && found) return; // "resources :x" also makes addresses that nothing answers.
    const guards = found ? guardsOf(found, action) : { names: [], before: [], central: false, isOpen: false };
    add(fn, { ...route, guards: [...route.guards, ...guards.names], central: guards.central || guards.isOpen, isOpen: guards.isOpen, before: guards.before });
  }

  function controllerOf(module, controller) {
    const path = [module, controller].filter(Boolean).join('/');
    const name = `${camel(path.split('/').at(-1))}Controller`;
    const list = app.classes.get(name) ?? [];
    return list.find((c) => c.info.file.path.endsWith(`controllers/${path}_controller.rb`)) ?? (list.length === 1 ? list[0] : null);
  }
  function lineage(cls) {
    const all = [cls];
    for (let i = 0; i < all.length && all.length < 8; i++) for (const b of all[i].bases) {
      const list = app.classes.get(b.split('::').at(-1)) ?? [];
      const next = list.find((c) => c.info.file.path.endsWith(`${b.split('::').map((x) => x.replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase()).join('/')}.rb`)) ?? list[0];
      if (next && !all.includes(next)) all.push(next);
    }
    return all;
  }

  // The parts that a controller takes in from app/controllers/concerns: include Authenticatable
  function partsOf(cls) {
    if (known.has(cls)) return known.get(cls);
    const parts = [];
    for (const c of lineage(cls)) {
      const code = c.info.text.slice(c.info.statements[c.from]?.start ?? 0, c.info.statements[c.to - 1]?.end ?? 0);
      for (const m of code.matchAll(/^[ \t]*include[ \t]+([A-Z][\w:]*(?:[ \t]*,[ \t]*[A-Z][\w:]*)*)/gm)) for (const name of m[1].split(',')) {
        const part = (app.classes.get(name.trim().split('::').at(-1)) ?? []).find((x) => /\/controllers\//.test(x.info.file.path));
        if (part && parts.length < 12 && !parts.includes(part)) parts.push(part);
      }
    }
    known.set(cls, parts);
    return parts;
  }

  // before_action :authenticate_user!, only: [:show]
  function guardsOf(cls, action) {
    const names = [];
    const left = []; // Checks that somebody switched off for this page
    let central = false;
    const parts = partsOf(cls);
    for (const c of [...parts, ...lineage(cls).reverse()]) {
      for (let i = c.from; i < c.to; i++) {
        const s = c.info.statements[i];
        if (!parts.includes(c) && s.level !== c.info.statements[c.from].level) continue; // In a part, they stand inside "included do".
        const v = valuesOf(s, c.info).find((x) => x.op === undefined && x.kind === 'name');
        if (!v || !/^(before_action|before_filter|prepend_before_action|append_before_action|skip_before_action|skip_before_filter|load_and_authorize_resource|authorize_resource|http_basic_authenticate_with|allow_unauthenticated_access|require_unauthenticated_access)$/.test(v.name)) continue;
        const args = v.args ?? [];
        const only = labelled(args, 'only') ? words(labelled(args, 'only')) : null;
        const own = args.filter((a) => !a.label).flatMap(words);
        const isLeftOut = words(labelled(args, 'except')).includes(action);
        if (isLeftOut && !/^skip_/.test(v.name)) left.push(...own);
        if (isLeftOut || (only && !only.includes(action))) continue;
        if (/^skip_/.test(v.name)) {
          for (const x of own) names.splice(0, names.length, ...names.filter((n) => n.name !== x));
          left.push(...own);
        }
        else if (/unauthenticated_access/.test(v.name)) {
          names.length = 0;
          central = true;
        } else if (/authorize_resource/.test(v.name)) names.push({ name: v.name, text: 'authorize! role' });
        else if (/http_basic/.test(v.name)) names.push({ name: 'http_basic_authenticate_with', text: '' });
        else for (const x of own) {
          const body = [...lineage(cls), ...parts].flatMap((k) => k.methods).find((m) => m.name === x);
          names.push({ name: x, body, text: body ? body.info.text.slice(body.head.start, body.info.statements[body.to - 1]?.end ?? body.head.end) : '' });
        }
        if (blockOf(s) && /current_user|session|head|unauthorized|redirect/.test(c.info.text.slice(s.start, blockOf(s).e))) names.push({ name: 'login check', text: '' });
      }
    }
    // Rails 8: include Authentication
    if (lineage(cls).some((c) => /\binclude\s+Authentication\b/.test(c.info.text)) && !central) names.push({ name: 'require_authentication', text: '' });
    const isGuard = (n) => (n.name === 'login check' || (GUARD.test(n.name) && !OFTEN.test(n.name) && !hasOtherJob(n.name) && !(n.body && (neverStops(n) || !ABOUT_LOGIN.test(n.text.slice(n.text.indexOf('\n')))))) || TURNS_AWAY.test(n.text)) && !(n.body && /^(set|load|find|get)_/.test(n.name) && !TURNS_AWAY.test(n.text));
    const real = names.filter(isGuard);
    return { names: [...new Set(real.map((n) => (GUARD.test(n.name) ? n.name : 'login check')))], before: names.filter((n) => n.body && (!real.includes(n) || ABOUT_THIS.test(n.text)) && LOOKS_UP.test(n.name)).map((n) => n.body), central, isOpen: !real.length && left.some((x) => GUARD.test(x) && !OFTEN.test(x) && !hasOtherJob(x)) };
  }
}

// Grape and Sinatra write one part of the address around another: resource :orders do … route_param :id do … delete do … end
function around(app, info, s) {
  const out = [];
  for (let b = s.inside; b; b = b.owner.inside) {
    const v = valuesOf(b.owner, info).find((x) => x.op === undefined && x.kind === 'name');
    if (/^(?:resources?|namespace|group|segment)$/.test(v?.name ?? '') && v.args?.[0]) out.unshift(word(v.args[0]) ?? pathsIn(app, v.args[0])[0] ?? '');
    else if (v?.name === 'route_param' && v.args?.[0]) out.unshift(`:${word(v.args[0]) ?? 'id'}`);
  }
  const isGrape = /Grape::API/.test(info.text);
  const prefix = isGrape ? /^[ \t]*prefix[ \t(]+[:'"]([\w/-]+)/m.exec(info.text)?.[1] : '';
  const version = isGrape ? /^[ \t]*version[ \t(]+[:'"]([\w.-]+)['"]?[^\n]*\bpath\b/m.exec(info.text)?.[1] : '';
  return joined(prefix, version, ...out);
}

// get '/users/:id' do … end
function sinatra(app, info, add) {
  const before = /\bbefore\s+do\b[\s\S]{0,400}?(?:session\[|halt\s+401|authenticate|login|token|protected!)/.test(info.text);
  for (const s of info.statements) {
    const v = valuesOf(s, info).find((x) => x.op === undefined);
    const own = s.items.findLast((w) => w.t === 'block');
    const isGrape = /Grape::API/.test(info.text);
    if (v?.kind !== 'name' || !VERB.test(v.name) || !own || own.v !== 'do' || !(v.args?.[0] || (isGrape && s.inside))) continue;
    const end = v.args?.[0] ? pathsIn(app, v.args[0])[0] ?? word(v.args[0]) : '';
    const path = end === null || end === undefined ? end : joined(around(app, info, s), end);
    if (path === null || path === undefined) continue;
    const fn = blockFunction(info, s, own);
    (info.blocks ??= []).push(fn);
    const code = info.text.slice(own.s, own.e);
    add(fn, { method: v.name.toUpperCase(), path, file: info.file.path, line: s.line, isBlock: true, guards: [...code.matchAll(/^[ \t]*(?:redirect\b[^\n]*\bunless\s+)?(\w*(?:protected|authenticat|require_login|require_admin|login_required|authorize)\w*[!?]?)/gm)].map((m) => m[1]), central: before });
  }
}

const joinModule = (a, b) => [a, b].filter(Boolean).join('/');
