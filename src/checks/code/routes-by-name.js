// PHP apps in which the names of a class and its methods make the address: Yii, CakePHP, Phalcon and Laminas.
// OrderController with actionDelete() answers at /order/delete. The login check stands in a list of rules, or in a method that runs first.
import { AUTH } from './about.js';
import { joined } from './paths.js';
import { phpClasses } from './php-classes.js';
import { textsIn, TURNS_AWAY } from './php-lists.js';
import { codeOf } from './text.js';
import { each, valuesOf } from './trees.js';

const CONTROLLER = /^(.*\/)?[cC]ontrollers?\/((?:[\w-]+\/)*)(\w+?)(?:Controller)?\.php$/;
const MODULE = /(?:^|\/)modules?\/([\w-]+)\/(?:src\/)?$/i; // modules/admin/controllers
const KINDS = {
  yii: { sign: /"yiisoft\/yii2|\byii\\(?:web|rest|base)\\|\bYii::(?:\$app\b|app\(\))/, action: /^action([A-Z]\w*)$/, isBase: /^(?:\\?yii\\(?:web|rest)\\)?(?:\w*Controller|CController)$/ },
  cake: { sign: /"cakephp\/cakephp"|\bCake\\|\bApp::uses\(\s*['"]\w*Controller/, action: /^([a-z]\w*)$/, isBase: /Controller$/ },
  other: { sign: /"(?:laminas\/laminas-mvc|zendframework\/[\w-]+|phalcon\/[\w-]+)"|\bPhalcon\\Mvc\\|\b(?:Laminas|Zend)\\Mvc\\|\bZend_Controller_Action\b/, action: /^([a-z]\w*)Action$/, isBase: /Controller$|Zend_Controller_Action|AbstractRestfulController/ },
};
const NOT_A_PAGE = /^(?:__\w+|initialize|beforeFilter|beforeRender|afterFilter|beforeRedirect|isAuthorized|implementedEvents|loadComponent|loadModel|paginate|render|redirect|setAction|invokeAction)$/;
// Runs before every page of a controller
const FIRST = ['__construct', 'init', 'initialize', 'beforeAction', 'beforeFilter', 'beforeExecuteRoute', 'onDispatch', 'preDispatch', 'onConstruct'];
const ASKS = /user->(?:isGuest|loginRequired|can\(|checkAccess\()|user->id(?:entity)?\b|session->(?:get|has)\(\s*['"]\w*(?:auth|user|admin|login|identity)|->hasIdentity\(\)|->getIdentity\(\)|Auth->user\(/;
const REST_ACTIONS = [['index', 'GET', ''], ['view', 'GET', '/{id}'], ['create', 'POST', ''], ['update', 'PUT', '/{id}'], ['delete', 'DELETE', '/{id}']];
const POSTS = /request->is(?:Post|Put|Delete|PostRequest)|getIsPost|isPostRequest|request->post\(|getRequest\(\)->(?:isPost|getPost)|request->(?:is|allowMethod)\(|\$_POST\b|getParsedBody|getData\(/;

const dashed = (name) => name.replace(/(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, '-').replace(/_/g, '-').toLowerCase();
const first = (name) => name[0].toLowerCase() + name.slice(1);

const codeOfAll = (all, name) => all.map((c) => c.methods.find((f) => f.name === name)).filter(Boolean).map(codeOf).join('\n');
const entry = (list, name) => list.find((a) => a.label === name);
const written = (fn, seq) => (seq ? fn.info.text.slice(seq.s, seq.e) : '');

export function routesByName(project, add) {
  const php = phpClasses(project);
  const kind = Object.keys(KINDS).find((k) => KINDS[k].sign.test(project.packageText) || php.files.some((f) => KINDS[k].sign.test(f.text)));
  if (!kind) return;
  const { action, isBase } = KINDS[kind];
  // One check in front of the whole app: 'as access' in Yii's settings, an access list in Phalcon and Laminas
  const isCentral = php.files.some((f) => !CONTROLLER.test(f.path) && (kind === 'yii' ? /['"]as \w+['"]\s*=>\s*(?:\[|array\()[^;]{0,300}AccessControl/.test(f.text) : kind === 'other' && /\bAcl\b|EVENT_(?:DISPATCH|ROUTE)\b|beforeExecuteRoute|->hasIdentity\(\)/.test(f.text)));

  for (const file of php.files) {
    const m = CONTROLLER.exec(file.path);
    if (!m || /(^|\/)(?:commands?|console|shell)\//i.test(file.path)) continue;
    const cls = php.read(file).classes.find((c) => c.name.toLowerCase() === `${m[3]}Controller`.toLowerCase() || c.name.endsWith(`_${m[3]}Controller`));
    if (!cls || !cls.bases.some((b) => isBase.test(b)) || /\byii\\console\\/.test(file.text)) continue;
    const module = MODULE.exec(m[1] ?? '')?.[1] ?? '';
    const base = joined(dashed(module === 'app' || module === 'application' ? '' : module), ...m[2].split('/').filter(Boolean).map(dashed), dashed(m[3]));
    const all = lineage(cls);
    const starts = FIRST.map((name) => php.methodOf(cls, name)).filter(Boolean);
    const early = starts.flatMap((s) => [s, ...php.calledBy(s, { self: cls })]);
    const gate = early.some((f) => (AUTH.test(codeOf(f)) || ASKS.test(codeOf(f))) && TURNS_AWAY.test(codeOf(f)) && !/allow(?:Unauthenticated)?\(/.test(codeOf(f)));
    const rules = kind === 'yii' ? yiiRules(cls) : kind === 'cake' ? cakeRules(all) : null;
    const verbs = kind === 'yii' ? yiiVerbs(cls) : new Map();
    const send = (fn, id, path, method) => {
      const rule = rules?.of(id) ?? {};
      const code = fn ? codeOf(fn) : '';
      const asks = ASKS.test(code);
      add(fn, {
        method, path, file: file.path, line: fn?.line ?? cls.head.line ?? 1, isOpen: Boolean(rule.isOpen), central: isCentral || Boolean(rule.isOpen),
        guards: [...(rule.guard ? [rule.guard] : []), ...(gate ? ['login check'] : [])], before: fn ? php.calledBy(fn, { self: cls }) : [],
        more: fn ? { ...(asks && { auth: true, ...(/user->id|dentity|Auth->user/.test(code) && { owner: true, self: true }) }), asksMethod: POSTS.test(code) } : { known: true, writes: method !== 'GET', reads: true, byId: path.includes('{'), owner: Boolean(php.methodOf(cls, 'checkAccess')), self: Boolean(php.methodOf(cls, 'checkAccess')) },
      });
    };
    for (const fn of cls.methods) {
      const name = action.exec(fn.name)?.[1];
      if (!name || !fn.isPublic || fn.isStatic || NOT_A_PAGE.test(fn.name)) continue;
      const id = kind === 'yii' ? dashed(name) : name;
      const path = joined(base, /^index$/i.test(name) ? '' : dashed(name), ...fn.params.filter((p) => !/^\??[A-Z\\]/.test(p.type)).map((p) => `{${p.name.replace(/^\$/, '')}}`));
      const asked = verbs.get(id) ?? allowed(fn);
      for (const method of asked ?? ['ALL']) send(fn, id, path, method);
    }
    // Yii: class OrderController extends ActiveController { public $modelClass = … } answers at five addresses by itself.
    if (kind === 'yii' && all.some((c) => c.bases.some((b) => /(?:^|\\)ActiveController$/.test(b)))) {
      const off = codeOfAll(all, 'actions');
      for (const [id, method, end] of REST_ACTIONS) {
        if (cls.methods.some((f) => f.name.toLowerCase() === `action${id}`) || new RegExp(`unset\\([^;]*['"]${id}['"]`).test(off)) continue;
        send(null, id, joined(base, end), method);
      }
    }
  }

  function lineage(cls) {
    const out = [cls];
    for (let i = 0; i < out.length && out.length < 8; i++) for (const b of out[i].bases) {
      const other = php.find(b, out[i].info.file);
      if (other && !out.includes(other)) out.push(other);
    }
    return out;
  }

  // $this->request->allowMethod(['post', 'delete'])
  function allowed(fn) {
    const args = /->allowMethod\(\s*([^()]{0,200})\)/.exec(codeOf(fn))?.[1] ?? '';
    const found = [...args.matchAll(/['"](get|post|put|patch|delete)['"]/gi)].map((x) => x[1].toUpperCase());
    return found.length ? found : null;
  }

  // The entries of a list, with their names: ['only' => […], 'rules' => […]], or array(…) in older apps
  function entries(seq) {
    const v = seq?.find((x) => (x.kind === 'group' && x.name === '[') || (x.kind === 'name' && x.name === 'array' && x.args));
    return v?.args ?? [];
  }
  // return […], ArrayHelper::merge(parent::behaviors(), […]), $behaviors['access'] = […]
  function listsIn(fn) {
    const out = [];
    for (const s of fn.info.statements.slice(fn.from, fn.to)) {
      each(valuesOf(s, fn.info), (v) => {
        if ((v.kind === 'group' && v.name === '[') || (v.kind === 'name' && v.name === 'array' && v.args)) out.push(v.args);
      });
    }
    return out;
  }
  // Yii 2: behaviors() with AccessControl. Yii 1: filters() with accessControl, and accessRules()
  function yiiRules(cls) {
    const filters = php.methodOf(cls, 'filters');
    const older = filters && /accessControl/.test(codeOf(filters)) ? php.methodOf(cls, 'accessRules') : null;
    if (older) {
      const part = /accessControl\s*([+-])\s*([\w\s,]*)/.exec(codeOf(filters));
      const names = part?.[2].split(',').map((x) => x.trim()) ?? [];
      const rules = listsIn(older).filter((list) => list[0]?.length === 1 && list[0][0].kind === 'text' && /^(?:allow|deny)$/.test(textsIn(list[0])[0]) && !list[0].label);
      return { of(id) {
        const isIn = names.map(dashed).includes(id);
        if (part && (part[1] === '+') !== isIn) return {};
        for (const list of rules) {
          const actions = textsIn(entry(list, 'actions')).map(dashed);
          if (actions.length && !actions.includes(id)) continue;
          if (textsIn(list[0])[0] === 'deny') return { guard: 'accessRules' };
          const users = textsIn(entry(list, 'users'));
          if (!entry(list, 'roles') && !entry(list, 'expression') && (!users.length || users.some((u) => /^[*?]$/.test(u)))) return { isOpen: true };
          return { guard: entry(list, 'roles') || users.some((u) => u !== '@') ? 'role check' : 'login check' };
        }
        return {};
      } };
    }
    const fn = php.methodOf(cls, 'behaviors');
    if (!fn) return null;
    const lists = listsIn(fn);
    const access = lists.find((l) => /AccessControl\b/.test(written(fn, entry(l, 'class'))) || /AccessControl\b/.test(written(fn, entry(l, '__class'))));
    // CompositeAuth only asks for something when it gets a list of ways to log in.
    const token = lists.find((l) => {
      const name = written(fn, entry(l, 'class'));
      return /CompositeAuth\b/.test(name) ? entries(entry(l, 'authMethods')).length > 0 : /(?:Http\w*Auth|QueryParamAuth|\w*(?:Jwt|Bearer|Token)\w*(?:Auth\w*)?)\b/.test(name);
    });
    const named = (list, key) => textsIn(entry(list, key)).map(dashed);
    return { of(id) {
      if (token && !named(token, 'except').includes(id) && !named(token, 'optional').includes(id) && (!entry(token, 'only') || named(token, 'only').includes(id))) return { guard: 'authenticator' };
      if (!access) return {};
      if ((entry(access, 'only') && !named(access, 'only').includes(id)) || named(access, 'except').includes(id)) return {};
      for (const r of entries(entry(access, 'rules'))) {
        const list = entries(r);
        const actions = entry(list, 'actions') ? named(list, 'actions') : null;
        if (actions && !actions.includes(id)) continue;
        const roles = textsIn(entry(list, 'roles'));
        if (/false/.test(written(fn, entry(list, 'allow')))) return { guard: 'AccessControl' };
        if (entry(list, 'matchCallback')) return { guard: 'role check' };
        if (!roles.length || roles.includes('?')) return { isOpen: true };
        return { guard: roles.every((x) => x === '@') ? 'login check' : 'role check' };
      }
      return { guard: 'AccessControl' }; // Without a rule that fits, Yii turns everybody away.
    } };
  }

  // 'verbs' => ['class' => VerbFilter::class, 'actions' => ['delete' => ['post']]]
  function yiiVerbs(cls) {
    const out = new Map();
    const fn = php.methodOf(cls, 'behaviors');
    const list = fn && listsIn(fn).find((l) => /VerbFilter\b/.test(written(fn, entry(l, 'class'))));
    for (const a of list ? entries(entry(list, 'actions')) : []) if (a.label) out.set(dashed(a.label), textsIn(a).map((x) => x.toUpperCase()).filter((x) => !/^(?:HEAD|OPTIONS)$/.test(x)));
    const older = codeOfAll([cls], 'filters'); // 'postOnly + delete'
    for (const name of /postOnly\s*\+\s*([\w\s,]*)/.exec(older)?.[1].split(',') ?? []) if (name.trim()) out.set(dashed(name.trim()), ['POST']);
    return out;
  }

  // CakePHP: the Authentication or Auth component asks for a login everywhere, except on the pages that a controller names.
  function cakeRules(all) {
    const code = all.map((c) => c.info.text).join('\n');
    if (!/loadComponent\(\s*['"](?:Authentication\.Authentication|Auth)['"]|\$components\s*=\s*(?:\[|array\()[^;]*['"](?:Auth|Authentication\.Authentication)['"]/.test(code)) return null;
    const free = new Set();
    let isAll = false;
    for (const c of all) for (const f of c.methods) {
      if (!/^(?:initialize|beforeFilter|__construct)$/.test(f.name)) continue;
      for (const m of codeOf(f).matchAll(/(?:->Auth->allow(?:edActions\s*=)?|->(?:allowUnauthenticated|addUnauthenticatedActions))\s*\(?([^;]{0,600})/g)) {
        const names = [...m[1].matchAll(/['"]([\w*]+)['"]/g)].map((x) => x[1]);
        for (const n of names) free.add(first(n));
        if (!names.length || names.includes('*')) isAll = true;
      }
    }
    return { of: (id) => (isAll || free.has(first(id)) ? { isOpen: true } : { guard: 'login check' }) };
  }
}
