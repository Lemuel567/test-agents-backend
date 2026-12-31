// Whether every page of EJS gets the values that it uses: res.render('login') in the code, and <%= error %> in login.ejs
import { parse } from 'espree';
import globals from 'globals';
import { posix } from 'node:path';
import { constantOf } from '../js/ast.js';
import { tellAround, tellLeftOut } from '../page-values.js';

// What every page knows: JavaScript itself, what EJS adds, and what packages for layouts, languages and files bring along
const KNOWN = new Set([...Object.keys(globals.builtin), ...Object.keys(globals.nodeBuiltin), ...'undefined include locals escapeFn rethrow settings filename cache layout partial body style script scripts stylesheet stylesheets contentFor defineContent block blocks __ __n __mf __l i18n i18next t css js assetPath'.split(' ')]);
// Packages that hand a value to every page by themselves
const BROUGHT = { 'express-flash': ['messages'], 'express-flash-message': ['messages'], 'express-messages': ['messages'], 'express-flash-messages': ['getMessages'], 'express-flash-2': ['flash'], flash: ['flash'], 'express-paginate': ['paginate', 'hasPreviousPages', 'hasNextPages'], 'express-useragent': ['useragent'], 'express-breadcrumbs': ['breadcrumbs'], 'express-state': ['state'] };
const PART = /<%(#|%|[-=_]?)([^]*?)[-_]?%>/g;
const OLD_INCLUDE = /^\s*include\s+([\w./-]+)\s*$/; // <% include partials/header %>

/** The JavaScript of a page, each part in its own line of the page */
function scriptOf(text, includes) {
  let out = '';
  let last = 0;
  const lines = (from, to) => text.slice(from, to).replace(/[^\n]+/g, '');
  for (const m of text.matchAll(PART)) {
    out += lines(last, m.index);
    last = m.index + m[0].length;
    const old = OLD_INCLUDE.exec(m[2]);
    if (old) includes.push({ name: old[1], gives: new Map(), when: [] });
    if (m[1] === '#' || m[1] === '%' || old) out += lines(m.index, last);
    else out += m[1] === '=' || m[1] === '-' ? `;(${m[2].replace(/;\s*$/, '')});` : `${m[2]};`;
  }
  return out;
}

const COMPARE = { '===': (a, b) => a === b, '==': (a, b) => a == b, '!==': (a, b) => a !== b, '!=': (a, b) => a != b, '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b };

// What a condition comes to when the page gets these values. given: Map(name → { value } or null). always: names that every page has
function valueOf(node, given, always) {
  const inner = (n) => valueOf(n, given, always);
  const own = (name) => (given.has(name) ? given.get(name) : always.has(name) ? null : { value: undefined });
  if (node.type === 'Identifier' && node.name !== 'undefined') return given.get(node.name) ?? null;
  if (node.type === 'UnaryExpression' && node.operator === '!') { const x = inner(node.argument); return x && { value: !x.value }; }
  if (node.type === 'UnaryExpression' && node.operator === 'typeof') {
    const x = node.argument.type === 'Identifier' ? own(node.argument.name) : inner(node.argument);
    return x && { value: typeof x.value };
  }
  if (node.type === 'LogicalExpression' && node.operator !== '??') {
    const wins = node.operator === '||';
    const [a, b] = [inner(node.left), inner(node.right)];
    if (a) return Boolean(a.value) === wins ? a : b;
    return b && Boolean(b.value) === wins ? { value: wins } : null;
  }
  if (node.type === 'BinaryExpression' && COMPARE[node.operator]) {
    const [a, b] = [inner(node.left), inner(node.right)];
    return a && b ? { value: COMPARE[node.operator](a.value, b.value) } : null;
  }
  if (node.type === 'MemberExpression' && !node.computed) {
    if (node.object.name === 'locals') return own(node.property.name);
    const x = node.property.name === 'length' ? inner(node.object) : null;
    return typeof x?.value === 'string' || Array.isArray(x?.value) ? { value: x.value.length } : null;
  }
  return constantOf(node);
}

/** Whether the page gets as far as this: true, false, or null when only the running app knows it */
function isReached(when, given, always) {
  let answer = true;
  for (const { test, wanted } of when) {
    const x = valueOf(test, given, always);
    if (x && Boolean(x.value) !== wanted) return false;
    if (!x) answer = null;
  }
  return answer;
}

/**
 * What one page needs, or null when its code cannot be read.
 *   uses: [{ name, line, when }]. when: the conditions around it, [{ test, wanted }]
 *   asked: names of which it knows that they may be missing, includes: [{ name, gives, when }]. gives: null when only the running app knows it
 */
export function readEjs(text) {
  const includes = [];
  const asked = new Set();
  let tree;
  try {
    tree = parse(scriptOf(text, includes), { ecmaVersion: 'latest', loc: true, ecmaFeatures: { globalReturn: true } });
  } catch {
    return null;
  }
  const made = new Set();
  const uses = [];
  let when = [];
  const under = (test, wanted, node) => {
    const before = when;
    when = [...when, { test, wanted }];
    visit(node);
    when = before;
  };
  const make = (p) => {
    if (!p) return;
    if (p.type === 'Identifier') made.add(p.name);
    else if (p.type === 'ObjectPattern') for (const x of p.properties) { make(x.value ?? x.argument); if (x.computed) visit(x.key); }
    else if (p.type === 'ArrayPattern') p.elements.forEach(make);
    else if (p.type === 'RestElement') make(p.argument);
    else if (p.type === 'AssignmentPattern') { make(p.left); visit(p.right); }
  };
  function visit(node) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'Identifier') return void uses.push({ name: node.name, line: node.loc.start.line, when });
    if (node.type === 'UnaryExpression' && node.operator === 'typeof' && node.argument.type === 'Identifier') return void asked.add(node.argument.name);
    if (node.type === 'IfStatement' || node.type === 'ConditionalExpression') {
      visit(node.test);
      under(node.test, true, node.consequent);
      return under(node.test, false, node.alternate);
    }
    if (node.type === 'LogicalExpression' && node.operator !== '??') {
      visit(node.left);
      return under(node.left, node.operator === '&&', node.right);
    }
    if (node.type === 'MemberExpression') {
      if (node.object.type === 'Identifier' && node.object.name === 'locals') { const name = node.computed ? node.property.value : node.property.name; if (typeof name === 'string') asked.add(name); }
      visit(node.object);
      if (node.computed) visit(node.property);
      return;
    }
    if (node.type === 'Property') {
      if (node.computed) visit(node.key);
      return visit(node.value);
    }
    if (node.type === 'VariableDeclarator') { make(node.id); return visit(node.init); }
    if (/Function/.test(node.type)) { make(node.id); node.params.forEach(make); return visit(node.body); }
    if (node.type === 'CatchClause') { make(node.param); return visit(node.body); }
    if (node.type === 'CallExpression' && node.callee.name === 'include' && typeof node.arguments[0]?.value === 'string') {
      const more = node.arguments[1];
      const isPlain = !more || (more.type === 'ObjectExpression' && more.properties.every((p) => p.type === 'Property' && !p.computed));
      includes.push({ name: node.arguments[0].value, gives: isPlain ? new Map((more?.properties ?? []).map((p) => [p.key.name ?? String(p.key.value), constantOf(p.value)])) : null, when });
    }
    for (const [key, x] of Object.entries(node)) {
      if (key === 'loc' || key === 'label') continue;
      if (Array.isArray(x)) x.forEach(visit);
      else if (x && typeof x === 'object') visit(x);
    }
  }
  visit(tree);
  return { uses: uses.filter((u) => !made.has(u.name)), asked, includes };
}

const ending = (name) => (/\.ejs$/i.test(name) ? name : `${name}.ejs`).replace(/^(?:\.{0,2}\/)+/, '');

export function findMissingValues(project, report) {
  const files = project.files.filter((f) => /\.ejs$/i.test(f.path) && !f.isTest && !f.isExample);
  if (!files.length || project.incomplete || /\bres\.render\s*=(?!=)/.test(project.codeText)) return;
  const facts = [...project.facts].filter(([path]) => { const f = project.byPath.get(path); return f && !f.isTest && !f.isExample && !f.isBuilt; });
  const always = new Set(KNOWN);
  for (const [name, brings] of Object.entries(BROUGHT)) if (new RegExp(`["'\`]${name}["'\`]`).test(project.codeText)) for (const b of brings) always.add(b);
  for (const [, f] of facts) for (const name of f.locals ?? []) {
    if (name === null) return; // res.locals[key] = value: only the running app knows the names.
    always.add(name);
  }
  const pages = new Map(files.map((file) => [file.path, { file, ...readEjs(file.text) }]));
  const shown = (name) => {
    const fits = [...pages.values()].filter((p) => p.file.path === ending(name) || p.file.path.endsWith(`/${ending(name)}`));
    const exact = fits.filter((p) => p.file.path.endsWith(`views/${ending(name)}`));
    return (exact.length ? exact : fits).length === 1 ? (exact[0] ?? fits[0]) : null;
  };
  const partOf = (page, name) => pages.get(posix.join(posix.dirname(page.file.path), /\.\w+$/.test(name) ? name : `${name}.ejs`)) ?? shown(name);

  // What the finished page looks for and does not find: Map(name → { page, line, isSure }), or null when that cannot be read
  function lacking(start, given) {
    const found = new Map();
    const asked = new Set();
    const take = (page, has, isSure, depth) => {
      if (!page?.uses) return depth > 0;
      for (const x of page.asked) asked.add(x);
      for (const { name, line, when } of page.uses) {
        if (always.has(name) || has.has(name) || found.get(name)?.isSure) continue;
        const is = isReached(when, has, always);
        if (is !== false && (is || !found.has(name))) found.set(name, { page, line, isSure: isSure && is === true });
      }
      if (depth < 5) for (const i of page.includes) {
        const is = i.gives && isReached(i.when, has, always);
        if (is || is === null) if (i.gives) take(partOf(page, i.name), new Map([...has, ...i.gives]), isSure && is === true, depth + 1);
      }
      return true;
    };
    if (!take(start, given, true, 0)) return null;
    for (const name of asked) found.delete(name);
    return found;
  }

  const views = []; // { path, name, line, gives, page, lacks }
  for (const [path, f] of facts) for (const v of f.views ?? []) {
    const page = /^[\w./ -]+$/.test(v.name) ? shown(v.name) : null;
    const gives = page && v.gives ? new Map(v.gives.map(([name, ...value]) => [name, value.length ? { value: value[0] } : null])) : null;
    if (page) views.push({ path, name: v.name, line: v.line, gives, page, lacks: gives && lacking(page, gives) });
  }
  const isGiven = (name) => views.some((v) => v.gives?.has(name));
  const missedBy = new Map(); // Name → the pages without it. Nobody writes three pages that all stop: then something else hands the value over.
  for (const v of views) for (const name of v.lacks?.keys() ?? []) missedBy.set(name, (missedBy.get(name) ?? new Set()).add(v.page));
  const around = new Map(); // "header.ejs user" → { page, line, name, gives, lacks }
  for (const v of views) {
    const places = [];
    for (const [name, { page, line, isSure }] of v.lacks ?? []) {
      if (!isGiven(name) && missedBy.get(name).size > 2) continue;
      // A part of the page needs it, and another call for the same page hands it over: then this call has left it out.
      if (page === v.page || views.some((o) => o.page === v.page && o.gives?.has(name))) { places.push({ name, path: page.file.path, line, isSure }); continue; }
      const key = `${page.file.path} ${name}`;
      (around.get(key) ?? around.set(key, { page, line, name, lacks: new Set() }).get(key)).lacks.add(v.name);
    }
    if (places.length) tellLeftOut(report, { kind: 'ejs', at: { file: v.path, line: v.line }, page: ending(v.name), places, given: v.gives, stops: true, isSure: places.some((p) => p.isSure && isGiven(p.name)) });
  }
  for (const { page, line, name, lacks } of around.values()) {
    const gives = [...new Set(views.filter((v) => v.gives?.has(name)).map((v) => v.name))];
    for (const g of gives) lacks.delete(g);
    if (gives.length && lacks.size) tellAround(report, { kind: 'ejs', at: { file: page.file.path, line }, name, gives, lacks: [...lacks], stops: true });
  }
}
