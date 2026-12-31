// What a file hands out to others (exports), what it asks other files for (imports), which parts of an address its pages ask for,
// and which models of the database it makes and points to.
import { calleeName, constantOf, isFunction, keyName, pathOf, propName, receiverOf, staticString, unwrap } from './ast.js';

const nameOf = (n) => n?.name ?? n?.value ?? null;
// These hand out something without saying so in a way that can be read here.
const OWN_WAY = /\bdefine\s*\(|\b(?:globalThis|global|window|self|root)\s*\.\s*\w+\s*=|\bthis\s*\.\s*\w+\s*=|\bexports\b(?!\s*(?:\.\s*\w+\s*)?=(?!=))/;

export function handedOutRules({ src, taint, facts }) {
  // kind: 'module' (export …), 'commonjs' (module.exports = …) or 'none'. isKnown: whether "names" holds everything.
  const out = { kind: 'none', names: new Set(), from: [], isKnown: true };
  const asks = []; // { module, name, line, isUnused }, with the name '*' for the whole file
  facts.handsOut = out;
  facts.asksFor = asks;
  facts.asksParams = [];
  facts.models = []; // Names, or null for model(name, schema)
  facts.refs = []; // { name, line } of ref: 'User'
  // { name, line, gives } of res.render('home', { user, error: null }). gives: [['user'], ['error', null]], what the page gets, with the value when it is plain.
  // null: only the running app knows the names.
  facts.views = [];
  facts.locals = []; // The names that every page gets: res.locals.user = …, app.locals.title = …. null: any name

  function namesIn(pattern) {
    const p = unwrap(pattern);
    if (!p) return;
    if (p.type === 'Identifier') out.names.add(p.name);
    else if (p.type === 'ObjectPattern') p.properties.forEach((x) => namesIn(x.type === 'Property' ? x.value : x.argument));
    else if (p.type === 'ArrayPattern') p.elements.forEach(namesIn);
    else if (p.type === 'AssignmentPattern') namesIn(p.left);
  }
  // { error: null, ...more }, or a variable that holds something like this: [name] or [name, plain value]
  function namesGiven(arg, depth = 0) {
    const n = unwrap(arg);
    if (!n || isFunction(n)) return [];
    if (depth > 4) return null;
    if (n.type === 'ObjectExpression') {
      const parts = n.properties.map((p) => (p.type === 'Property' ? keyName(p) && [[keyName(p), ...plainValue(unwrap(p.value))]] : namesGiven(p.argument, depth + 1)));
      return parts.every(Boolean) ? parts.flat() : null;
    }
    const v = n.type === 'Identifier' ? taint.findVariable(n) : null;
    const init = v?.defs.length === 1 && v.defs[0].type === 'Variable' && v.defs[0].node.id.type === 'Identifier' ? unwrap(v.defs[0].node.init) : null;
    const names = init?.type === 'ObjectExpression' ? namesGiven(init, depth + 1) : null;
    if (!names) return null;
    for (const { identifier: id, init: isFirst } of v.references) {
      const up = id.parent;
      const isPart = up.type === 'MemberExpression' && up.object === id;
      if (isFirst || id === n) continue;
      if (isPart && up.parent.type === 'AssignmentExpression' && up.parent.left === up) { // data.error = '…'
        if (!propName(up)) return null;
        names.push([propName(up)]);
      } else if (!isPart && !(up.type === 'CallExpression' && /^(?:render|log|json|stringify)$/.test(calleeName(up) ?? '')) && up.type !== 'SpreadElement') return null; // It goes somewhere else, and more names may come in there.
    }
    return names;
  }
  const plainValue = (n) => { const x = constantOf(n); return x ? [x.value] : []; };
  const addLocals = (names) => facts.locals.push(...(names?.map(([name]) => name) ?? [null]));
  const isRequire = (n) => (n?.type === 'CallExpression' && n.callee.name === 'require' ? staticString(n.arguments[0]) : null);

  return {
    'ExportNamedDeclaration'(node) {
      out.kind = 'module';
      const d = node.declaration;
      if (d?.type === 'VariableDeclaration') d.declarations.forEach((v) => namesIn(v.id));
      else if (d) out.names.add(nameOf(d.id));
      for (const s of node.specifiers) {
        out.names.add(nameOf(s.exported));
        if (node.source && node.exportKind !== 'type' && s.exportKind !== 'type' && s.local) asks.push({ module: node.source.value, name: nameOf(s.local), line: s.loc.start.line });
      }
    },
    'ExportDefaultDeclaration'() {
      out.kind = 'module';
      out.names.add('default');
    },
    'ExportAllDeclaration'(node) {
      out.kind = 'module';
      if (node.exported) out.names.add(nameOf(node.exported));
      else out.from.push(node.source.value);
    },
    'TSExportAssignment'() {
      out.kind = 'module';
      out.isKnown = false;
    },
    'AssignmentExpression'(node) {
      const path = pathOf(node.left);
      const at = path ? path.indexOf('locals') : -1;
      if (at > 0) addLocals(path[at + 1] ? [[path[at + 1]]] : namesGiven(node.right));
      else if (!path && /\blocals\s*\[/.test(src.getText(node.left))) facts.locals.push(null);
      if (path?.[0] !== 'exports' && !(path?.[0] === 'module' && path[1] === 'exports')) return;
      const name = path[0] === 'exports' ? path[1] : path[2];
      if (out.kind === 'none') out.kind = 'commonjs';
      if (name) return void out.names.add(name);
      const right = unwrap(node.right);
      if (right.type === 'ObjectExpression' && right.properties.every((p) => p.type === 'Property' && keyName(p))) right.properties.forEach((p) => out.names.add(keyName(p)));
      else out.isKnown = false; // module.exports = createApp()
    },
    'ImportDeclaration'(node) {
      if (node.importKind === 'type') return;
      for (const s of node.specifiers) {
        if (s.importKind === 'type' || s.type === 'ImportNamespaceSpecifier') continue;
        asks.push({ module: node.source.value, name: s.type === 'ImportDefaultSpecifier' ? 'default' : nameOf(s.imported), line: s.loc.start.line });
      }
    },
    'VariableDeclarator'(node) {
      const module = isRequire(unwrap(node.init));
      if (module) {
        if (node.id.type === 'Identifier') {
          if ((taint.findVariable(node.id)?.references.length ?? 0) > 1) asks.push({ module, name: '*', line: node.loc.start.line });
        } else if (node.id.type === 'ObjectPattern') {
          for (const p of node.id.properties) if (p.type === 'Property' && keyName(p) && p.value.type === 'Identifier') asks.push({ module, name: keyName(p), line: p.loc.start.line, isUnused: (taint.findVariable(p.value)?.references.length ?? 2) < 2 });
        }
      }
      // const { id } = useParams()
      if (calleeName(unwrap(node.init) ?? {}) !== 'useParams') return;
      if (node.id.type === 'ObjectPattern') for (const p of node.id.properties) { if (p.type === 'Property' && keyName(p)) facts.asksParams.push({ name: keyName(p), line: p.loc.start.line }); }
      else if (node.id.type === 'Identifier') {
        for (const { identifier: id } of taint.findVariable(node.id)?.references ?? []) {
          const m = id.parent;
          if (m.type === 'MemberExpression' && m.object === id && propName(m)) facts.asksParams.push({ name: propName(m), line: m.loc.start.line });
        }
      }
    },
    // app.use('/items', require('./items'))
    'CallExpression'(node) {
      if (node.callee.name === 'require') return;
      const does = calleeName(node) ?? '';
      if (/^models?$/.test(does) && node.arguments.length) facts.models.push(staticString(node.arguments[0]));
      const view = does === 'render' && /^res(?:ponse)?\b/.test(src.getText(receiverOf(node) ?? node.callee)) ? staticString(node.arguments[0]) : null;
      if (view) facts.views.push({ name: view, line: node.loc.start.line, gives: namesGiven(node.arguments[1]) });
      if (does === 'assign' && pathOf(node.arguments[0])?.at(-1) === 'locals') for (const a of node.arguments.slice(1)) addLocals(namesGiven(a));
      if (does === 'locals' && node.arguments.length) addLocals(namesGiven(node.arguments[0]));
      for (const a of node.arguments) {
        const module = isRequire(unwrap(a));
        if (module) asks.push({ module, name: '*', line: a.loc.start.line });
      }
    },
    'ClassDeclaration'(node) {
      if (node.id) facts.models.push(node.id.name); // NestJS and Typegoose take the name of the class.
    },
    'Property'(node) {
      const name = node.parent.type === 'ObjectExpression' && !node.computed && keyName(node) === 'ref' ? staticString(node.value) : null;
      if (name) facts.refs.push({ name, line: node.loc.start.line });
    },
    'Program:exit'() {
      if (out.kind !== 'module' && OWN_WAY.test(src.text)) out.isKnown = false;
    },
  };
}
