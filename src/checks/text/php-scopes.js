// Works out which names each part of a PHP file knows. Every function is a world of its own: it does not see the variables of the page.
import { valueOf } from './php-values.js';
import { classIn, giveFullNames } from './php-spaces.js';
import { neverComesBack } from './php-unset.js';
import { baseOf, entryOf, functionName, isVariable, lineOf, methodName, partsIn, textIn } from './php-tree.js';

export const ALWAYS_THERE = new Set(['this', 'GLOBALS', '_GET', '_POST', '_REQUEST', '_SESSION', '_COOKIE', '_SERVER', '_FILES', '_ENV', 'argv', 'argc', 'http_response_header', 'php_errormsg', 'HTTP_RAW_POST_DATA']);

const FROM_VISITOR = /^_(?:GET|POST|REQUEST|FILES)$/;

/**
 * What a file holds:
 *   page: the scope outside of all functions
 *   scopes: that one and one for each function, method and closure
 *   functions: [{ name, owner, params: [{ name, isRef, isRest, hasDefault, type }], line, scope, isAbstract, isStatic }]
 *   bareNames: words without quotes, fieldsSet: names of $x->name = …
 *   classes: [{ name, full, parent, interfaces, traits, line, props: Map(name → [{ value, scope }]), isAbstract, kind }]
 *   classUses: see giveFullNames(), fields: [{ on, name, line, scope, cls }] for asking $x->name, entries: [{ node, line, scope, cls }] for $x['name']
 *   includes: [{ text, line, scope }], calls: [{ name, owner, on, line, args, node, scope }], constants: Set, asksFor: Set of names in function_exists('…')
 *   fixedTexts: [{ name, text, line }] for define('DB_USER', 'root') and const DB_USER = 'root'. In a class, the name begins with "::".
 *   tests: [{ node, test, line, scope }] for the questions of if, while and others, compares: [{ node, line, scope }] for $a == $b
 *   keeps: [{ key, value, line, scope }] for $_SESSION['id'] = …, sent: [{ from: '_POST', key, line, isAsked, scope }] for $_POST['name'], prints: [{ line, how, size, scope }] for all that the page writes itself
 *   session: [{ line, scope }] for each use of $_SESSION, whole: '_POST' and others that are used as a whole
 * A scope:
 *   kind: 'page', 'function', 'method', 'closure' or 'arrow'; name, owner, line, node, params: Set, parent (of an arrow function)
 *   sets: Map(name → [{ line, value, how, order, path, node }]), reads: [{ name, line, use }], asked: Set (isset, empty, ??), handed: [{ name, line, call, index }]
 *   order and path say when something runs: path has the conditions and loops around it, as [{ node, part }].
 *   globals: Set, isOpen: names can appear in it that nobody sees (extract, $$name, eval), returns: [value]
 */
export function readScopes(tree) {
  const classUses = giveFullNames(tree);
  let order = 0;
  let path = [];
  let isMaybe = false; // Behind && or ?, where something may never run
  let isTarget = null; // The $x->name that gets a value, or that is called: neither asks for a field.
  const out = { classUses, fields: [], entries: [], scopes: [], functions: [], classes: [], includes: [], calls: [], constants: new Set(), fixedTexts: [], asksFor: new Set(), page: null, globalsSet: new Set(), fieldsSet: new Set(), bareNames: [], importsFunctions: new Set(), tests: [], compares: [], keeps: [], sent: [], prints: [], session: [], whole: new Set() };
  const open = (kind, node, more = {}) => {
    const scope = { kind, name: null, owner: null, line: lineOf(node), node, params: new Set(), parent: null, sets: new Map(), reads: [], asked: new Set(), handed: [], globals: new Set(), isOpen: false, returns: [], ...more };
    out.scopes.push(scope);
    return scope;
  };
  const page = open('page', tree);
  out.page = page;
  for (const part of partsIn(tree)) read(part, page, null);
  return out;

  function set(scope, name, line, value = null, how = 'set', node = null) {
    if (ALWAYS_THERE.has(name)) return;
    if (!scope.sets.has(name)) scope.sets.set(name, []);
    scope.sets.get(name).push({ line, value, how, order: ++order, path, node });
  }

  // Reads what stands in one part of a condition or in a loop.
  function under(node, part, act) {
    const before = path;
    path = [...path, { node, part }];
    act();
    path = before;
  }

  function maybe(act) {
    const before = isMaybe;
    isMaybe = true;
    act();
    isMaybe = before;
  }

  function usesSession(node, scope) {
    out.session.push({ line: lineOf(node), scope, order: ++order, path });
  }

  // $_POST['name'], $_GET['tags'][0]
  function takes(node, scope, isAsked) {
    let n = node;
    while (n?.kind === 'offsetlookup' && n.what?.kind === 'offsetlookup') n = n.what;
    if (n?.kind === 'offsetlookup' && n.what?.kind === 'variable' && FROM_VISITOR.test(n.what.name)) out.sent.push({ from: n.what.name, key: entryOf(n), line: lineOf(node), isAsked, scope, order: ++order, path });
  }

  // The body of a function runs at another time than the code around it.
  function apart(act) {
    const before = path;
    path = [];
    act();
    path = before;
  }

  // $a = …, [$a, 'k' => $b] = …, $a['x'] = …, $a->x = …
  function target(node, scope, cls, value, how, from = null) {
    if (!node) return;
    if (node.kind === 'variable') {
      if (typeof node.name === 'string') set(scope, node.name, lineOf(node), value, how, from);
      else {
        scope.isOpen = true; // $$name = …
        read(node.name, scope, cls);
      }
    } else if (node.kind === 'list' || node.kind === 'array') {
      for (const item of node.items ?? []) {
        if (!item) continue;
        if (item.key) read(item.key, scope, cls);
        target(item.kind === 'entry' ? item.value : item, scope, cls, null, 'part');
      }
    } else if (node.kind === 'byref') target(node.what, scope, cls, value, how, from);
    else if (node.kind === 'offsetlookup') {
      const base = baseOf(node);
      if (base?.name === 'GLOBALS') {
        const name = node.what === base ? textIn(node.offset) : null;
        if (name) out.globalsSet.add(name);
      } else if (base?.name === '_SESSION') {
        usesSession(base, scope);
        out.keeps.push({ key: node.what === base ? entryOf(node) : null, value: from, line: lineOf(base), scope, cls, order: ++order, path, isMaybe });
      } else if (base && !throughObject(node)) set(scope, base.name, lineOf(base), null, 'entry');
      else read(node.what, scope, cls);
      for (let n = node; n?.kind === 'offsetlookup'; n = n.what) if (n.offset) read(n.offset, scope, cls);
    } else {
      // $this->conn = new PDO(…)
      if (node.kind === 'propertylookup' && isVariable(node.what, 'this') && node.offset?.kind === 'identifier') cls?.sets(node.offset.name, value, scope);
      if (node.kind === 'propertylookup' && node.offset?.kind === 'identifier') out.fieldsSet.add(node.offset.name);
      isTarget = node;
      read(node, scope, cls);
    }
  }

  function params(list, scope, cls, own) {
    for (const p of list ?? []) {
      const name = p.name?.name ?? p.name;
      const type = classIn(p.type);
      own?.push({ name, isRef: Boolean(p.byref), isRest: Boolean(p.variadic), hasDefault: Boolean(p.value), type });
      scope.params.add(name);
      set(scope, name, lineOf(p), type ? { type } : { given: name }, 'param');
      if (p.flags) cls?.sets(name, type ? { type } : { given: name }, scope); // __construct(private PDO $db)
      if (p.value) read(p.value, scope, cls);
    }
  }

  function functionLike(node, scope, cls) {
    const isMethod = node.kind === 'method';
    const name = node.name?.name ?? node.name;
    const own = open(isMethod ? 'method' : 'function', node, { name, owner: isMethod ? cls?.name ?? null : null, cls: isMethod ? cls : null, isStatic: Boolean(node.isStatic) });
    const fn = { name, owner: own.owner, params: [], line: lineOf(node), scope: own, isAbstract: !node.body, isStatic: Boolean(node.isStatic), isNested: scope.kind !== 'page' && !isMethod, ends: neverComesBack(node) };
    out.functions.push(fn);
    if (isMethod) cls?.methods.set(name.toLowerCase(), fn);
    apart(() => {
      params(node.arguments, own, cls, fn.params);
      if (node.body) read(node.body, own, cls);
    });
  }

  function classLike(node, scope) {
    const props = new Map();
    const cls = {
      name: node.name?.name ?? node.name ?? null, full: node.full ?? null, kind: node.kind, line: lineOf(node), parent: node.extends?.name ?? null, isAbstract: Boolean(node.isAbstract),
      interfaces: (node.implements ?? []).map((x) => x.name), traits: [], props, methods: new Map(),
      sets: (name, value, at = null) => (props.has(name) ? props.get(name) : props.set(name, []).get(name)).push({ value, scope: at }),
    };
    if (Array.isArray(node.extends)) cls.parent = null; // Interfaces can have several.
    out.classes.push(cls);
    for (const part of node.body ?? []) {
      if (part.kind === 'method') functionLike(part, scope, cls);
      else if (part.kind === 'traituse') cls.traits.push(...part.traits.map((t) => t.name));
      else if (part.kind === 'propertystatement') {
        for (const p of part.properties ?? []) {
          const type = classIn(p.type);
          cls.sets(p.name?.name ?? p.name, type ? { type } : p.value ? valueOf(p.value) : null);
          if (p.value) read(p.value, scope, cls);
        }
      } else read(part, scope, cls);
    }
  }

  function callOf(node, scope, cls) {
    const name = functionName(node);
    const method = name ? null : methodName(node);
    const args = node.arguments ?? [];
    const call = {
      name: name ?? method, isMethod: Boolean(method), isNew: node.kind === 'new', line: lineOf(node), node, scope, cls,
      order: ++order, path, isMaybe, count: args.length, isLoose: args.some((a) => a.kind === 'variadic' || a.kind === 'namedargument' || a.kind === 'variadicplaceholder'),
    };
    if (node.kind === 'new') call.name = node.what?.kind === 'name' ? node.what.name : null;
    out.calls.push(call);
    if (name === 'extract' || (name === 'parse_str' && args.length < 2) || (name === 'mb_parse_str' && args.length < 2)) scope.isOpen = true;
    if (/^(?:function_exists|is_callable|method_exists|class_exists|interface_exists|enum_exists|defined)$/.test(name ?? '')) for (const a of args) if (a.kind === 'string') out.asksFor.add(a.value.toLowerCase());
    if (name === 'define' && args[0]?.kind === 'string') {
      out.constants.add(args[0].value);
      if (args[1]?.kind === 'string') out.fixedTexts.push({ name: args[0].value, text: args[1].value, line: call.line });
    }
    // filter_input(INPUT_POST, 'name')
    const from = name === 'filter_input' && args[0]?.kind === 'name' ? /^INPUT_(GET|POST)$/.exec(args[0].name)?.[1] : null;
    if (from) out.sent.push({ from: `_${from}`, key: args[1]?.kind === 'string' ? args[1].value : null, line: lineOf(node), isAsked: true, scope, order: ++order, path });
    if (name === 'filter_input_array' || (name === 'file_get_contents' && args[0]?.value === 'php://input')) for (const x of ['_GET', '_POST']) out.whole.add(x);
    if (name === 'compact') for (const a of args.flatMap((x) => (x.kind === 'array' ? x.items.map((i) => i?.value ?? i) : [x]))) if (a?.kind === 'string') scope.reads.push({ name: a.value, line: lineOf(a) || lineOf(node), use: 'compact' });
    // What the call belongs to: $db->query(…), new class { … }
    if (node.kind === 'new') {
      if (node.what?.kind === 'class') classLike(node.what, scope);
      else if (node.what?.kind !== 'name') read(node.what, scope, cls);
    } else if (!name) {
      isTarget = node.what;
      object(node.what, scope, cls);
    }
    args.forEach((arg, index) => {
      const value = arg.kind === 'namedargument' ? arg.value : arg.kind === 'variadic' ? arg.what : arg;
      const base = value && value.kind !== 'variadicplaceholder' ? baseOf(value) : null;
      if (base && FROM_VISITOR.test(base.name) && value !== base) takes(value, scope, false);
      // sort($list) and preg_match($a, $b, $parts) fill what they get.
      if (base && !ALWAYS_THERE.has(base.name) && !throughObject(value)) {
        scope.handed.push({ name: base.name, line: lineOf(base), call, index, isEntry: value !== base });
        if (value.kind === 'offsetlookup') out.entries.push({ node: value, line: lineOf(base), scope, cls, order: ++order, path });
        for (let n = value; n?.kind === 'offsetlookup'; n = n.what) if (n.offset) read(n.offset, scope, cls);
      } else if (value) read(value, scope, cls);
    });
  }

  // $db in $db->query(…) and $order in $order->total
  function object(node, scope, cls) {
    if (!node) return;
    if (/^(?:nullsafe)?propertylookup$/.test(node.kind)) {
      if (node.offset?.kind === 'identifier' && isTarget !== node) out.fields.push({ on: node.what, name: node.offset.name, line: lineOf(node.offset) || lineOf(node), scope, cls, order: ++order, path });
      if (isVariable(node.what)) {
        if (!ALWAYS_THERE.has(node.what.name)) scope.reads.push({ name: node.what.name, line: lineOf(node.what), use: 'object' });
      }
      else object(node.what, scope, cls);
      if (node.offset?.kind !== 'identifier') read(node.offset, scope, cls);
    } else if (node.kind === 'staticlookup') {
      if (node.what?.kind === 'variable') read(node.what, scope, cls);
      if (node.offset && !/^(?:identifier|variable)$/.test(node.offset.kind)) read(node.offset, scope, cls);
    } else read(node, scope, cls);
  }

  // isset($a['b']), empty($a), $a ?? 5: whoever writes this knows that it can be missing.
  function ask(node, scope, cls) {
    const base = baseOf(node);
    if (!base) return void read(node, scope, cls);
    scope.asked.add(base.name);
    if (FROM_VISITOR.test(base.name)) takes(node, scope, true);
    if (base.name === '_SESSION') usesSession(base, scope);
    for (let n = node; n && n !== base; n = n.what) if (n.offset && n.offset.kind !== 'identifier') read(n.offset, scope, cls);
  }

  function read(node, scope, cls) {
    if (!node || typeof node.kind !== 'string') return;
    switch (node.kind) {
      case 'variable':
        if (typeof node.name === 'string') {
          if (!ALWAYS_THERE.has(node.name)) scope.reads.push({ name: node.name, line: lineOf(node), use: 'value' });
          else if (node.name === '_SESSION') usesSession(node, scope);
          else if (FROM_VISITOR.test(node.name)) out.whole.add(node.name);
        } else read(node.name, scope, cls);
        return;
      case 'assign':
        read(node.right, scope, cls);
        if (node.operator === '??=') ask(node.left, scope, cls);
        target(node.left, scope, cls, node.operator === '=' ? valueOf(node.right) : null, node.operator === '=' ? 'set' : 'change', node.right);
        return;
      case 'assignref':
        target(node.right, scope, cls, null, 'part');
        target(node.left, scope, cls, null, 'set');
        return;
      case 'foreach':
        read(node.source, scope, cls);
        under(node, 'loop', () => {
          target(node.key, scope, cls, null, 'round');
          target(node.value, scope, cls, { oneOf: valueOf(node.source) }, 'round');
          read(node.body, scope, cls);
        });
        return;
      case 'if':
        read(node.test, scope, cls);
        out.tests.push({ node, test: node.test, line: lineOf(node), scope, cls, order: ++order, path });
        under(node, 'body', () => read(node.body, scope, cls));
        under(node, 'else', () => read(node.alternate, scope, cls));
        return;
      case 'while': case 'do': case 'for':
        for (const x of node.init ?? []) read(x, scope, cls);
        for (const test of [node.test].flat()) if (test) out.tests.push({ node, test, line: lineOf(node), scope, cls, order: ++order, path });
        under(node, 'loop', () => {
          for (const x of [node.test].flat()) read(x, scope, cls);
          read(node.body, scope, cls);
          for (const x of node.increment ?? []) read(x, scope, cls);
        });
        return;
      case 'switch':
        read(node.test, scope, cls);
        for (const [i, c] of (node.body?.children ?? []).entries()) under(node, i, () => read(c, scope, cls));
        return;
      case 'try':
        under(node, 'try', () => read(node.body, scope, cls));
        for (const [i, c] of (node.catches ?? []).entries()) under(node, i, () => read(c, scope, cls));
        read(node.always, scope, cls);
        return;
      case 'catch':
        if (node.variable) target(node.variable, scope, cls, null, 'set');
        read(node.body, scope, cls);
        return;
      case 'global':
        for (const x of node.items) if (isVariable(x)) {
          scope.globals.add(x.name);
          set(scope, x.name, lineOf(x), { page: x.name }, 'global');
        }
        return;
      case 'static':
        for (const x of node.variables) {
          target(x.variable, scope, cls, null, 'set');
          read(x.defaultValue, scope, cls);
        }
        return;
      case 'isset': for (const x of node.variables) ask(x, scope, cls); return;
      case 'empty': ask(node.expression, scope, cls); return;
      case 'unset': for (const x of node.variables) if (!isVariable(x)) ask(x, scope, cls); return;
      case 'silent':
        if (baseOf(node.expr)) ask(node.expr, scope, cls);
        else read(node.expr, scope, cls);
        return;
      case 'bin':
        if (node.type === '??') ask(node.left, scope, cls);
        else read(node.left, scope, cls);
        if (/^(?:&&|\|\||\?\?|and|or)$/i.test(node.type)) maybe(() => read(node.right, scope, cls));
        else if (node.type !== 'instanceof') read(node.right, scope, cls);
        if (/^[!=]==?$/.test(node.type)) out.compares.push({ node, line: lineOf(node), scope, cls, order: ++order, path });
        return;
      case 'retif':
        read(node.test, scope, cls);
        maybe(() => { read(node.trueExpr, scope, cls); read(node.falseExpr, scope, cls); });
        return;
      case 'match':
        read(node.cond, scope, cls);
        maybe(() => { for (const arm of node.arms ?? []) { for (const c of arm.conds ?? []) read(c, scope, cls); read(arm.body, scope, cls); } });
        return;
      case 'inline':
        if (/\S/.test(node.value ?? '')) out.prints.push({ line: lineOf(node) + /^\s*/.exec(node.value)[0].split('\n').length - 1, how: 'page', size: node.value.length, scope, order: ++order, path });
        return;
      case 'echo': case 'print':
        out.prints.push({ line: lineOf(node), how: node.kind, size: 0, scope, order: ++order, path, isMaybe });
        for (const part of partsIn(node)) read(part, scope, cls);
        return;
      case 'propertylookup': case 'nullsafepropertylookup': case 'staticlookup': object(node, scope, cls); return;
      case 'offsetlookup': {
        const base = baseOf(node);
        out.entries.push({ node, line: lineOf(base ?? node), scope, cls, order: ++order, path });
        if (base && FROM_VISITOR.test(base.name)) takes(node, scope, false);
        if (base?.name === '_SESSION') usesSession(base, scope);
        if (base && !throughObject(node)) {
          if (!ALWAYS_THERE.has(base.name)) scope.reads.push({ name: base.name, line: lineOf(base), use: 'entry' });
        } else read(node.what, scope, cls);
        for (let n = node; n?.kind === 'offsetlookup'; n = n.what) if (n.offset) {
          if (n.offset.kind === 'name') out.bareNames.push({ name: n.offset.name, line: lineOf(n.offset) || lineOf(node), isEntry: true });
          else read(n.offset, scope, cls);
        }
        return;
      }
      case 'call': case 'new': callOf(node, scope, cls); return;
      case 'function': functionLike(node, scope, null); return;
      case 'class': case 'trait': case 'interface': case 'enum': classLike(node, scope); return;
      case 'closure': {
        const own = open('closure', node, { name: null, cls });
        for (const u of node.uses ?? []) {
          own.params.add(u.name);
          set(own, u.name, lineOf(u), { outside: scope, name: u.name }, 'use');
          if (u.byref) set(scope, u.name, lineOf(u), null, 'part');
          else scope.reads.push({ name: u.name, line: lineOf(u) || lineOf(node), use: 'use' });
        }
        apart(() => {
          params(node.arguments, own, null);
          read(node.body, own, cls);
        });
        return;
      }
      case 'arrowfunc': {
        const own = open('arrow', node, { parent: scope, cls });
        params(node.arguments, own, null);
        read(node.body, own, cls);
        return;
      }
      case 'include':
        out.includes.push({ text: textIn(node.target) ?? pathIn(node.target), node: node.target, line: lineOf(node), scope, order: ++order, path, isMaybe });
        read(node.target, scope, cls);
        return;
      case 'eval': scope.isOpen = true; read(node.source, scope, cls); return;
      case 'constantstatement': case 'classconstant':
        for (const c of node.constants ?? []) {
          const isOfClass = Boolean(cls) || node.kind === 'classconstant';
          const name = c.name?.name ?? c.name;
          if (!isOfClass) out.constants.add(name);
          if (c.value?.kind === 'string') out.fixedTexts.push({ name: isOfClass ? `::${name}` : name, text: c.value.value, line: lineOf(c.value) || lineOf(node) });
          read(c.value, scope, cls);
        }
        return;
      case 'return': scope.returns.push(node.expr ? valueOf(node.expr) : null); read(node.expr, scope, cls); return;
      case 'name': out.bareNames.push({ name: node.name, line: lineOf(node), isEntry: false }); return;
      case 'usegroup': if (node.type === 'function') for (const u of node.items) out.importsFunctions.add((u.alias?.name ?? u.name.split('\\').at(-1)).toLowerCase()); return;
      case 'identifier': case 'string': case 'number': case 'boolean': case 'nullkeyword': case 'magic': return;
      default: for (const part of partsIn(node)) read(part, scope, cls);
    }
  }
}

// $order->items[0]: the entry belongs to the object, not to the variable itself.
function throughObject(node) {
  for (let n = node; n && n.kind !== 'variable'; n = n.what) if (/propertylookup$/.test(n.kind)) return true;
  return false;
}

// PATH . '/config.php': what is only known later becomes \u0000.
const pathIn = (node) => (node?.kind === 'magic' || node?.kind === 'name' || node?.kind === 'call' || node?.kind === 'variable' ? '\u0000' : null);
