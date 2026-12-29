// Variables that only get a value in some cases, but are used in all of them: $message is set when the form was sent, and shown on every visit.
import { functionName, isVariable, lineOf, methodName, partsIn } from './php-tree.js';

const ENDS = /^(?:abort|redirect|redirect_to|redirectto|go_?to|show_?error|send_?json|json_?response|respond|response|fail|terminate|error_?page|not_?found|stop)\w*$/i;
const LOOPS = new Set(['for', 'foreach', 'while', 'do']);
const OUTSIDE = new Set(['param', 'global', 'use']);

/**
 * scope: from readScopes(). fills(call, index): whether a call gives the variable a value. ends(name): whether a function of the app never comes back. others: names that other files set
 * → [{ name, line, from: line where it gets its value, how: 'case' | 'loop' | 'change' }]
 */
export function unsetValues(scope, { fills, ends, others }) {
  if (scope.isOpen || scope.kind === 'arrow') return [];
  const names = new Set();
  for (const [name, sets] of scope.sets) if (!scope.asked.has(name) && !others.has(name) && !sets.some((s) => OUTSIDE.has(s.how))) names.add(name);
  if (!names.size) return [];
  const body = scope.kind === 'page' ? scope.node.children : scope.node.body?.children;
  if (!body) return [];

  const places = new Map(); // name → [{ line, path: the conditions and loops around it, isList }]
  const out = new Map();
  let path = [];
  let isLooking = true; // The first time through, only the places are collected.

  // --- Places where a name gets a value
  function set(node, known, how = 'set') {
    if (!node) return;
    if (node.kind === 'variable' && typeof node.name === 'string') {
      if (!names.has(node.name)) return;
      if (isLooking) (places.get(node.name) ?? places.set(node.name, []).get(node.name)).push({ line: lineOf(node), path, how });
      known.add(node.name);
    } else if (node.kind === 'list' || node.kind === 'array') for (const x of node.items ?? []) set(x?.kind === 'entry' ? x.value : x, known);
    else if (node.kind === 'byref') set(node.what, known);
    else if (node.kind === 'offsetlookup') {
      if (node.offset) go(node.offset, known);
      let base = node.what;
      while (base?.kind === 'offsetlookup') base = base.what;
      if (isVariable(base)) set(base, known, 'entry');
      else go(base, known);
    } else go(node, known);
  }

  function read(node, known, how = 'case') {
    if (isLooking || !names.has(node.name) || known.has(node.name) || out.has(node.name)) return;
    const all = places.get(node.name) ?? [];
    // Inside of another condition, the code may know that the value is there.
    if (!all.length || !path.every((c) => all.every((p) => p.path.includes(c)))) return;
    const near = all.find((p) => p.line <= lineOf(node)) ?? all[0];
    // The first condition or loop around the value that is not around this place
    const around = near.path.find((c) => !path.includes(c));
    if (!around && how !== 'change') return;
    out.set(node.name, { name: node.name, line: lineOf(node), from: lineOf(around) || near.line, set: near.line, how: how === 'change' ? 'change' : LOOPS.has(around.kind) ? 'loop' : 'case', isList: all.every((p) => p.how === 'entry') });
  }

  const inside = (node, act) => {
    const before = path;
    path = [...path, node];
    act();
    path = before;
  };

  // Follows an expression in the order in which PHP works it out. true: the page ends here.
  function go(node, known) {
    if (!node || typeof node.kind !== 'string') return false;
    switch (node.kind) {
      case 'variable':
        if (typeof node.name === 'string') read(node, known);
        else go(node.name, known);
        return false;
      case 'assign':
        go(node.right, known);
        if (node.operator !== '=' && node.operator !== '??=' && isVariable(node.left)) read(node.left, known, 'change');
        set(node.left, known, node.operator === '=' ? 'set' : 'change');
        return false;
      case 'assignref': set(node.right, known); set(node.left, known); return false;
      case 'isset': case 'empty': case 'unset': case 'silent': return node.kind === 'silent' && go(node.expr, new Set(names));
      case 'closure': for (const u of node.uses ?? []) if (u.byref) set(u, known); else read(u, known); return false;
      case 'arrowfunc': case 'function': case 'class': case 'interface': case 'trait': case 'enum': return false;
      case 'exit': go(node.expression, known); return true;
      case 'throw': go(node.what, known); return true;
      case 'bin':
        if (node.type === '??') {
          go(node.right, new Set(known));
          return false;
        }
        go(node.left, known);
        go(node.right, known); // What stands behind && or "or die()" may not run. Whoever writes it knows that.
        return false;
      case 'retif': go(node.test, known); inside(node, () => { go(node.trueExpr, known); go(node.falseExpr, known); }); return false;
      case 'match': go(node.cond, known); inside(node, () => { for (const arm of node.arms ?? []) { for (const c of arm.conds ?? []) go(c, known); go(arm.body, known); } }); return false;
      case 'call': case 'new': {
        const fn = functionName(node);
        if (!fn && node.kind === 'call') go(node.what, known);
        const call = { name: node.kind === 'new' ? (node.what?.kind === 'name' ? node.what.name.split('\\').at(-1) : null) : fn ?? methodName(node), isMethod: !fn && node.kind === 'call', isNew: node.kind === 'new' };
        (node.arguments ?? []).forEach((arg, i) => {
          const value = arg.kind === 'namedargument' ? arg.value : arg.kind === 'variadic' ? arg.what : arg;
          let base = value;
          while (base?.kind === 'offsetlookup') base = base.what;
          if (isVariable(base) && names.has(base.name) && !known.has(base.name) && fills(call, i) !== false) set(base, known);
          else go(value, known);
        });
        // Behind header('Location: …') nobody sees the page any more. That the exit is missing is a finding of its own.
        if (call.name === 'header' && /^['"]?\s*location\s*:/i.test(firstText(node.arguments?.[0]))) return true;
        return Boolean(call.name) && node.kind === 'call' && (ENDS.test(call.name) || ends(call.name, call.isMethod));
      }
      default: for (const part of partsIn(node)) go(part, known); return false;
    }
  }

  const both = (a, b) => (a && b ? new Set([...a].filter((x) => b.has(x))) : a ?? b);

  // Runs statements one after the other. Gives the names that surely have a value behind them, or null when the code never gets there.
  function run(list, known) {
    let now = known;
    for (const s of list ?? []) {
      now = step(s, now);
      if (!now) return null;
    }
    return now;
  }

  function step(s, known) {
    if (!s) return known;
    switch (s.kind) {
      case 'block': return run(s.children, known);
      case 'namespace': case 'declare': return run(s.children, known);
      case 'expressionstatement': return go(s.expression, known) ? null : known;
      case 'return': go(s.expr, known); return null;
      case 'throw': go(s.what, known); return null;
      case 'break': case 'continue': case 'goto': return null;
      case 'if': {
        go(s.test, known);
        let a = null;
        let b = known;
        inside(s, () => {
          a = step(s.body, new Set(known));
          if (s.alternate) b = step(s.alternate, new Set(known));
        });
        return both(a, b);
      }
      case 'switch': {
        go(s.test, known);
        const ends_ = [];
        let hasDefault = false;
        inside(s, () => {
          let now = new Set(known);
          for (const c of s.body?.children ?? []) {
            if (c.test) go(c.test, known);
            else hasDefault = true;
            const own = c.body?.children ?? [];
            now = now ?? new Set(known);
            for (const [i, x] of own.entries()) {
              if (x.kind === 'break') {
                ends_.push(now);
                now = null;
                break;
              }
              now = step(x, now);
              if (!now) {
                if (own.slice(0, i + 1).some((y) => y.kind === 'if')) ends_.push(new Set(known));
                break;
              }
            }
          }
          if (now) ends_.push(now);
        });
        if (!hasDefault) return known;
        return ends_.length ? ends_.reduce(both) : null;
      }
      case 'try': {
        const now = new Set(known);
        const a = step(s.body, now);
        for (const c of s.catches ?? []) {
          const own = new Set([...known, ...(a ?? now)]);
          if (c.variable) set(c.variable, own);
          step(c.body, own);
        }
        if (s.always) step(s.always, new Set([...known, ...(a ?? now)]));
        return a ?? new Set([...known, ...now]);
      }
      case 'while': case 'do': case 'for': case 'foreach': {
        const own = new Set(known);
        const runs = s.kind === 'do' || surelyRuns(s);
        if (s.kind === 'for') for (const x of s.init ?? []) go(x, known);
        if (s.kind === 'foreach') go(s.source, known);
        if (s.kind === 'while') go(s.test, known);
        if (s.kind === 'for') for (const x of s.test ?? []) go(x, known);
        for (const x of known) own.add(x);
        let after = null;
        inside(s, () => {
          set(s.key, own);
          if (s.kind === 'foreach') set(s.value, own);
          // In the second round, everything from the first one is there.
          if (!isLooking) for (const [name, all] of places) if (all.some((p) => p.path.includes(s))) own.add(name);
          after = step(s.body, own);
          if (s.kind === 'for') for (const x of s.increment ?? []) go(x, own);
        });
        if (s.kind === 'do') go(s.test, after ?? own);
        return runs ? after ?? own : known;
      }
      case 'static': for (const x of s.variables) set(x.variable, known); return known;
      case 'function': case 'class': case 'interface': case 'trait': case 'enum': case 'inline': case 'constantstatement': return known;
      default: for (const part of partsIn(s)) if (go(part, known)) return null; return known;
    }
  }

  run(body, new Set());
  isLooking = false;
  path = [];
  run(body, new Set());
  return [...out.values()];
}

// The text at the start of 'location: ' . SITEURL . 'admin/'
function firstText(node) {
  if (node?.kind === 'string') return node.value;
  if (node?.kind === 'encapsed') return firstText(node.value?.[0]?.expression ?? node.value?.[0]);
  return node?.kind === 'bin' && node.type === '.' ? firstText(node.left) : '';
}

// while (true), for ($i = 0; $i < 5; $i++), foreach (['a', 'b'] as $x)
function surelyRuns(s) {
  if (s.kind === 'while') return s.test?.kind === 'boolean' ? s.test.value : s.test?.kind === 'number' && Number(s.test.value) !== 0;
  if (s.kind === 'foreach') return s.source?.kind === 'array' && s.source.items.length > 0;
  if (s.kind !== 'for') return false;
  const [test] = s.test ?? [];
  return !test || (test.kind === 'bin' && /^[<>]=?$|^!==?$/.test(test.type) && (test.right?.kind === 'number' || test.left?.kind === 'number' || test.right?.kind === 'name'));
}

/** Whether a function always ends the page: function redirect($to) { header("Location: $to"); exit; } */
export function neverComesBack(node) {
  return (node?.body?.children ?? []).some((s) => (s.kind === 'expressionstatement' && s.expression?.kind === 'exit') || s.kind === 'throw' || (s.kind === 'expressionstatement' && s.expression?.kind === 'throw'));
}
