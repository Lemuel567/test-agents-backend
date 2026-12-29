// Reads a script that a build tool packed into a few long lines, and gives back what belongs to the app as code that people can read.
// Names of files and most names of variables are lost. The libraries in the same script are left out.
import { Parser, tokTypes } from 'acorn';
import { elementFrom, makersIn } from './elements.js';
import { iconsIn } from './icons.js';
import { LIBRARY } from './libraries.js';
import { calleeOf, isFunction, keyOf, rebuild, statement, textIn } from './nodes.js';
import { print } from './print.js';
import { oneByOne, plainer } from './steps.js';

const OPTIONS = { ecmaVersion: 'latest', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, allowHashBang: true };

// Hands over each step as soon as it is read, so that a large script never lies in memory as a whole.
class Reader extends Parser {
  parseTopLevel(node) {
    const names = Object.create(null);
    node.body = [];
    while (this.type !== tokTypes.eof) this.take(this.parseStatement(null, true, names));
    return this.finishNode(node, 'Program');
  }
}

function read(text, take) {
  for (const sourceType of ['module', 'script']) {
    const steps = [];
    try {
      const reader = new Reader({ ...OPTIONS, sourceType }, text);
      reader.take = (step) => (sourceType === 'module' && steps.length < 3 ? steps.push(step) : steps.push(step));
      reader.parse();
      for (const step of steps) take(step);
      return true;
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
    }
  }
  return false;
}

// (() => { … })(): the script as a whole stands in a function.
const OPENS = /^(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n]*\n|["']use strict["'];?)*(?:var\s+[\w$]+\s*=\s*)?[!+~(;]*\s*(?:async\s+)?(?:function\s*[\w$]*\s*\(\s*\)\s*\{|\(\s*\)\s*=>\s*\{)/;
const CLOSES = /\}\s*\)?\s*(?:\(\s*\)|\.(?:call|apply)\([^()]{0,40}\))\s*\)?\s*;?\s*$/;
const NOTES = /\/\*(?:[^*]|\*(?!\/))*\*\/|(?<![^\s;])\/\/[^\n]*/g; // Such as //# sourceMappingURL=app.js.map
function insideOf(text) {
  const opens = OPENS.exec(text.slice(0, 5000));
  const tail = text.slice(-1000).replace(NOTES, (note) => ' '.repeat(note.length));
  const closes = opens && CLOSES.exec(tail);
  return closes ? text.slice(opens[0].length, text.length - tail.length + closes.index) : null;
}

const isModule = (n) => isFunction(n) && n.body.type === 'BlockStatement' && n.params.length < 5;
// { 123: (e, t, n) => { … }, … } or [function (e, t, n) { … }, …], as webpack packs its files
function modulesIn(n) {
  if (n?.type === 'ObjectExpression') return n.properties.length && n.properties.every((p) => p.type === 'Property' && isModule(p.value) && /^[\w./@+-]*[\d/][\w./@+-]*$/.test(keyOf(p) ?? '')) ? n.properties.map((p) => p.value) : null;
  if (n?.type === 'ArrayExpression') return n.elements.length && n.elements.every((e) => e === null || isModule(e)) && n.elements.some(Boolean) ? n.elements.filter(Boolean) : null;
  return null;
}
function modulesGiven(call) {
  const given = call.arguments.flatMap((a) => (a.type === 'ArrayExpression' && !modulesIn(a) ? a.elements : [a]));
  return given.flatMap((a) => modulesIn(a) ?? []);
}

// Cuts a step into the smallest parts that stand for themselves: one function, one constant, one call.
// text: the script. The files of a library are left out as a whole.
function* partsOf(step, text) {
  const isOwn = (fn) => !(fn.end - fn.start < LARGEST_FILE && LIBRARY.test(text.slice(fn.start, fn.end)));
  if (step.type === 'VariableDeclaration') {
    for (const d of step.declarations) {
      const modules = modulesIn(d.init);
      if (modules) for (const m of modules.filter(isOwn)) yield* inBody(m, text);
      else yield { ...step, start: d.start, end: d.end, declarations: [d] };
    }
  } else if (step.type === 'ExpressionStatement') {
    for (const e of step.expression.type === 'SequenceExpression' ? step.expression.expressions : [step.expression]) {
      const call = e.type === 'UnaryExpression' ? e.argument : e;
      if (call.type === 'CallExpression') {
        const modules = modulesGiven(call);
        for (const m of modules.filter(isOwn)) yield* inBody(m, text);
        const own = calleeOf(call);
        if (isFunction(own) && own.body.type === 'BlockStatement' && !modules.length) yield* inBody(own, text);
        else if (!modules.length) yield { ...statement(e), start: e.start, end: e.end };
      } else yield { ...statement(e), start: e.start, end: e.end };
    }
  } else if (/^Export(?:Named|Default)Declaration$/.test(step.type)) {
    if (step.declaration) yield step.declaration.type.endsWith('Declaration') ? step.declaration : { ...statement(step.declaration), start: step.start, end: step.end };
  } else if (!/^(?:Import|ExportAll)Declaration$/.test(step.type)) yield step;
}
function* inBody(fn, text) {
  for (const step of fn.body.body) yield* partsOf(step, text);
}

// One file of a library as webpack packs it. A larger one can hold the app as well.
const LARGEST_FILE = 20_000;
// What an app does without showing it: it asks its server, keeps something in the browser, or shows a message.
const DOES = /\bfetch\(\s*(?:["'][^"']*\/|`)|\.(?:get|post|put|patch|delete)\(\s*(?:["']\/[\w-]+["'./?]|["'][\w-]+\/|["']https?:|`\$\{[^{}]+\}\/|`\/?[\w-]+\/)|\b(?:local|session)Storage\.(?:setItem|getItem)\(\s*["']|\balert\(\s*["'`]|https?:\/\/(?:localhost|127\.0\.0\.1)(?::(?!9999\b)\d+|\/\w)|\bbaseURL\s*:/;
// A setting that was missing while the app was built leaves "undefined/api", { MODE: "production", … }.VITE_API_URL or process.env.NEXT_PUBLIC_API_URL.
const LACKS = /["'`]undefined\/|\bvoid 0\s*\+\s*["'`]\/|\b(?:MODE|NODE_ENV)\s*:\s*["'`]production["'`][^{}]{0,1500}\}\)?\.[A-Z]|\.env\.NEXT_PUBLIC_\w/;
// Questions of a quiz: { question: "…", options: […], answer: "…" }
const ASKS = (raw) => /\b(?:options|choices|answers|alternatives)\s*:\s*\[/i.test(raw) && /\b(?:answer|correct\w*|is_?correct|right_?answer)\s*:/i.test(raw) && /\b(?:question|title|text|prompt|q)\s*:/i.test(raw);
const HAS_PARTS = /\.jsx(?:s|DEV)?\)?\(|\bcreateElement\)?\(/;
const WORDS = /\p{L}{3}/u;
const LARGEST_WITHOUT_PARTS = 20_000;
const LARGEST_QUIZ = 200_000;

// text: the script. most: how much readable text to make at most.
// Returns { text, parts, isCut }, or null when nothing in it looks like the work of an app.
export function readable(text, { most = 700_000 } = {}) {
  const makers = makersIn(text);
  const hasMaker = makers.size ? new RegExp(`(?<![\\w$.])(?:${[...makers.keys()].map((m) => m.replace(/\$/g, '\\$')).join('|')})\\(`) : null;
  const icons = iconsIn(text);
  const constants = new Map();
  const out = [];
  let size = 0;
  let isCut = false;

  const takeFrom = (source) => (step) => {
    for (const part of partsOf(step, source)) {
      if (isCut) return;
      const raw = source.slice(part.start, part.end);
      const d = part.type === 'VariableDeclaration' ? part.declarations[0] : null;
      if (d?.id.type === 'Identifier' && d.init?.type === 'ObjectExpression' && raw.length < 600) constants.set(d.id.name, d.init);
      const mayShow = HAS_PARTS.test(raw) || hasMaker?.test(raw);
      const does = (raw.length < LARGEST_WITHOUT_PARTS && (DOES.test(raw) || LACKS.test(raw))) || (raw.length < LARGEST_QUIZ && ASKS(raw));
      if ((!mayShow && !does) || LIBRARY.test(raw)) continue;
      const found = { parts: 0, hasWords: false, hasClass: false, isOpen: false };
      const isHidden = (maker) => new RegExp(`(?:\\bfunction\\b[^(]{0,60}\\((?:[^()]*,)?|(?<![\\w$])\\((?:[^()]*,)?|\\b(?:let|var|const)\\s(?:[^;=]{0,80},)?|(?<![\\w$.]))\\s*${maker.replace(/\$/g, '\\$')}\\s*(?:=(?!=)|(?:,[^()]*)?\\)\\s*(?:=>|\\{))`).test(raw);
      try {
        const own = rebuild(part, (n) => {
          if (n.type !== 'CallExpression') return n.type === 'SequenceExpression' && /^JSX/.test(n.expressions.at(-1).type) && n.expressions.length === 2 ? n.expressions[1] : plainer(n);
          const made = elementFrom(n, { makers, constants, icons, isHidden });
          if (made && /^JSX/.test(made.type)) count(made, found);
          return made;
        });
        if (!(found.parts ? found.hasWords || found.hasClass || (found.parts > 1 && !found.isOpen) : does)) continue;
        const code = oneByOne([own]).map(print).join('\n');
        if (size + code.length > most) isCut = true;
        else {
          out.push(code);
          size += code.length;
        }
      } catch (err) {
        if (!(err instanceof RangeError)) throw err; // It is nested too deeply.
      }
    }
  };
  const inside = insideOf(text);
  if (!(inside !== null && read(inside, takeFrom(inside)))) read(text, takeFrom(text));
  return out.length ? { text: `${out.join('\n\n')}\n`, parts: out.length, isCut } : null;
}

// Libraries hand on everything that they are given: <button {...props}>. An app writes words, classes and addresses.
function count(made, found) {
  found.parts++;
  for (const c of made.children) if (WORDS.test(c.type === 'JSXText' ? c.value : textIn(c.expression ?? c) ?? '')) found.hasWords = true;
  for (const a of made.openingElement?.attributes ?? []) {
    if (a.type !== 'JSXAttribute') {
      found.isOpen = true;
      continue;
    }
    const said = a.value?.type === 'Literal' ? a.value.value : null;
    if (/^class(?:Name)?$/.test(a.name.name) && said) found.hasClass = true;
    if (/^(?:alt|title|placeholder|aria-label)$/.test(a.name.name) && said && WORDS.test(said)) found.hasWords = true;
  }
}
