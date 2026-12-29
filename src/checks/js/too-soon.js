// A value that is used before the line has run that makes it: start() is called above "const button = …", and start() needs the button.
import globals from 'globals';
import { calleeName, isFunction, shorten, unwrap } from './ast.js';

// What runs a function right away, and not later
const AT_ONCE = /^(?:forEach|map|filter|find|findIndex|findLast|some|every|flatMap|reduce|reduceRight|sort|useMemo|useState)$/;
const MAY_STOP = /^(?:If|Switch|Try|For|ForIn|ForOf|While|DoWhile)Statement$/;
const TEXTS = {
  title: 'A value is used before the line that makes it', why: 'The code stops here with an error such as "Cannot access … before initialization", and everything behind it never runs.',
  fix: 'Move the line that makes the value up, above the first line that needs it. Or move the call down.', example: "const button = document.getElementById('add');\nstart(); // Only now, start() can use the button.",
};

export function tooSoonRules({ src, hit }) {
  // The function in which a piece of code runs. The fields of a class count as a part of it that runs with "new".
  function runnerOf(node) {
    for (let n = node; n.parent; n = n.parent) {
      if (isFunction(n.parent)) return n.parent;
      if (n.parent.type === 'PropertyDefinition' && n.parent.value === n && !n.parent.static) return n.parent;
      if (n.parent.type === 'Decorator') return n.parent; // It runs when its class is ready.
    }
    return null;
  }
  // Whether the code surely gets to this place: not in one of two ways, and not behind a "return".
  function isSure(node, runner) {
    for (let n = node; n.parent && n !== runner; n = n.parent) {
      const p = n.parent;
      if (/^(?:IfStatement|ConditionalExpression)$/.test(p.type) && p.test !== n) return false;
      if ((p.type === 'LogicalExpression' && p.right === n) || /^(?:SwitchCase|CatchClause|WhileStatement|ForStatement|ForInStatement|ForOfStatement|TryStatement)$/.test(p.type)) return false;
      if (p.type === 'AssignmentPattern' && p.right === n) return false;
      if (Array.isArray(p.body) && p.body.slice(0, p.body.indexOf(n)).some((s) => MAY_STOP.test(s.type) && /\b(?:return|throw|process\.exit)\b/.test(src.getText(s)))) return false;
    }
    return true;
  }
  // Whether something decides about this place that only the caller knows
  function isUpToCaller(node, runner) {
    const params = isFunction(runner) ? src.scopeManager.acquire(runner, true)?.variables.filter((v) => v.defs[0]?.type === 'Parameter') ?? [] : [];
    if (!params.length) return false;
    for (let n = node; n.parent && n !== runner; n = n.parent) {
      const test = n.parent.test ?? n.parent.discriminant ?? (n.parent.type === 'LogicalExpression' ? n.parent.left : null);
      if (test && test !== n && params.some((v) => v.references.some((r) => r.identifier.range[0] >= test.range[0] && r.identifier.range[1] <= test.range[1]))) return true;
    }
    return false;
  }
  const isBehindWait = (node, fn) => fn.async && waitsIn(fn).some((end) => end <= node.range[0]);
  const waits = new Map();
  function waitsIn(fn) {
    if (!waits.has(fn)) waits.set(fn, []);
    return waits.get(fn);
  }

  // Every place that runs this function, as far as this file tells.
  function callsOf(fn) {
    if (fn.type === 'Decorator') return [];
    if (fn.type === 'PropertyDefinition') return madeFrom(fn.parent.parent);
    let n = fn;
    while (n.parent && unwrap(n.parent) === fn) n = n.parent;
    const p = n.parent;
    if (p.type === 'CallExpression' && p.callee === n) return [{ node: p, sure: true }]; // (function () { … })()
    if (p.type === 'NewExpression' && p.arguments[0] === n && calleeName(p) === 'Promise') return [{ node: p, sure: true }];
    if (p.type === 'CallExpression' && p.arguments.includes(n)) return AT_ONCE.test(calleeName(p) ?? '') ? [{ node: p, sure: false }] : [];
    if (p.type === 'MethodDefinition') return p.kind === 'constructor' ? madeFrom(p.parent.parent) : [];
    const id = fn.type === 'FunctionDeclaration' ? fn.id : p.type === 'VariableDeclarator' && p.init === n && p.id.type === 'Identifier' ? p.id : null;
    return id ? usesOf(id, fn.type === 'FunctionDeclaration' ? fn : p).filter((r) => /^(?:Call|New)Expression$/.test(r.parent.type) && r.parent.callee === r).map((r) => ({ node: r, sure: true, name: id.name })) : [];
  }
  const madeFrom = (cls) => (cls.id ? usesOf(cls.id, cls).filter((r) => r.parent.type === 'NewExpression' && r.parent.callee === r).map((r) => ({ node: r, sure: true, name: `new ${cls.id.name}` })) : []);
  function usesOf(id, holder) {
    const variable = src.scopeManager.getDeclaredVariables(holder).find((v) => v.name === id.name);
    return variable && variable.defs.length === 1 && variable.references.every((r) => !r.isWrite() || r.init) ? variable.references.filter((r) => !r.init).map((r) => r.identifier) : [];
  }

  /** The first place in the function `home` that makes the code at `node` run: { node, sure, names }, or null when that cannot be told. */
  function firstRun(node, home, seen = []) {
    const runner = runnerOf(node);
    if (isBehindReturn(node, runner)) return null;
    if (runner === home) return { node, sure: isSure(node, home), names: [] };
    if (!runner || seen.includes(runner) || seen.length > 6 || runner.generator || isBehindWait(node, runner) || isUpToCaller(node, runner)) return null;
    const sure = isSure(node, runner);
    let first = null;
    for (const call of callsOf(runner)) {
      const run = firstRun(call.node, home, [...seen, runner]);
      if (run && (!first || run.node.range[0] < first.node.range[0])) first = { node: run.node, sure: run.sure && call.sure && sure, names: [...run.names, ...(call.name ? [call.name] : [])] };
    }
    return first;
  }
  // return start(); function start() { … }  const later = …: the line behind it never runs, which is told elsewhere.
  const isBehindReturn = (node, runner) => {
    for (let n = node; n.parent && n !== runner; n = n.parent) if (Array.isArray(n.parent.body) && n.parent.body.slice(0, n.parent.body.indexOf(n)).some((s) => /^(?:Return|Throw)Statement$/.test(s.type))) return true;
    return false;
  };

  // What happens to an empty "var" that would stop the code: items.push(1), start()
  const needsValue = (id) => (id.parent.type === 'MemberExpression' && id.parent.object === id && !id.parent.optional) || (id.parent.type === 'CallExpression' && id.parent.callee === id && !id.parent.optional);
  const isGlobal = (scope, name) => scope.type === 'global' && Object.hasOwn(globals.browser, name);

  const found = new Map(); // The place that comes too early → the values that are not there yet
  function look(variable, scope) {
    const [def] = variable.defs;
    if (variable.defs.length !== 1 || scope.type === 'class' || scope.type === 'switch') return;
    const isClass = def.type === 'ClassName' && def.node.type === 'ClassDeclaration';
    const kind = def.type === 'Variable' ? def.parent?.kind : null;
    if ((!isClass && !kind) || def.parent?.declare || def.node.declare || /^For/.test(def.parent?.parent?.type ?? '')) return;
    const isVar = kind === 'var';
    if (isVar && (!def.node.init || variable.references.some((r) => r.isWrite() && !r.init) || !/^(?:Program|BlockStatement)$/.test(def.parent.parent.type) || (def.parent.parent.type === 'BlockStatement' && !isFunction(def.parent.parent.parent)) || isGlobal(scope, variable.name))) return;
    const end = def.node.range[1];
    const home = runnerOf(def.node);
    for (const r of variable.references) {
      const id = r.identifier;
      if (r.init || r.isTypeReference || id.parent.type === 'ExportSpecifier' || /^TS(?:TypeQuery|TypeReference|QualifiedName|ExpressionWithTypeArguments|ClassImplements)$/.test(id.parent.type)) continue;
      if (isVar && !needsValue(id)) continue;
      if (runnerOf(id) === home && id.range[0] > end) continue;
      const run = firstRun(id, home);
      if (!run || run.node.range[0] >= end) continue;
      if (isVar && def.node.init.range[0] < run.node.range[0]) continue;
      const before = found.get(run.node);
      if (!before) found.set(run.node, { ...run, values: [{ name: variable.name, line: def.node.loc.start.line, id }], isVar });
      else if (!before.values.some((v) => v.name === variable.name)) before.values.push({ name: variable.name, line: def.node.loc.start.line, id });
    }
  }

  return {
    'AwaitExpression'(node) {
      const fn = runnerOf(node);
      if (fn && isFunction(fn)) waitsIn(fn).push(node.range[1]);
    },
    'Program:exit'() {
      for (const scope of src.scopeManager.scopes) for (const v of scope.variables) if (v.defs.length === 1 && v.references.length) look(v, scope);
      for (const [node, { sure, names, values, isVar }] of found) {
        const [{ name, line, id }] = values;
        const more = values.length > 1 ? `. The same goes for ${values.slice(1, 3).map((v) => `"${shorten(v.name, 30)}"`).join(' and ')}` : '';
        const by = names.at(-1);
        const how = by ? ` in line ${line}, but ${/^new /.test(by) ? `"${by}"` : `${by}()`} already needs it ${id.loc.start.line === node.loc.start.line ? 'here' : `(line ${id.loc.start.line})`}` : ` in line ${line}`;
        hit('will-crash', node, sure ? 'confirmed' : 'likely', `"${shorten(name, 40)}" only gets its value${how}${more}`, undefined, { ...TEXTS, ...(isVar && { why: 'Until its line has run, the value is "undefined". The code stops here with an error, and everything behind it never runs.' }) });
      }
    },
  };
}
