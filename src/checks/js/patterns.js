// Patterns that get slow on very long text, where someone can send such a text: /\s+$/ needs four times as long for twice as many signs.
import { slowOnLongText } from '../slow-pattern.js';
import { codeOf, enclosingFunction, keyName, pathOf, propName, shorten, staticString, unwrap } from './ast.js';
import { limitsLength } from './limits.js';
import { createOrigins } from './origins.js';

const ON_TEXT = /^(?:match|matchAll|replace|replaceAll|search|split)$/;
const ON_PATTERN = /^(?:test|exec)$/;
// Addresses and headers never hold more than about 16,000 signs.
const SHORT = /\b(?:query|params|url|originalUrl|nextUrl|path|pathname|searchParams|headers?|cookies?|hostname|host|ip|get|header|param|queryStringParameters|pathParameters|rawPath|rawQueryString)\b/i;
const MOST_IN_FILE = 6; // for packages
const NO_APP = /(?:^|\/)(?:docs?|documentation|www|web-?sites?|sites?|examples?|samples?|demos?|playgrounds?|sandbox(?:es)?|bench(?:marks?)?|tests?|e2e|integration|storybook|templates?|fixtures?)(?:[-_/]|$)/i;
const RUNS = /^(?:express|koa|fastify|@nestjs\/core|@hapi\/hapi|next|nuxt|react-dom|react-scripts|@angular\/core|electron|expo|@sveltejs\/kit|astro)$/;

const BUILD = /(?:^|\/)(?:scripts?|build|tools?|config|bin|tasks|examples?|benchmarks?|docs)\/|\.config\.[cm]?[jt]s$|(?:gulp|grunt)file/i;

export function patternRules({ src, taint, hit, side, file, project }) {
  const { taintOf, isChecked, findVariable, named } = taint;
  const { originsOf, valuesOf } = createOrigins(findVariable);
  const told = new Set();
  const uses = [];
  const fields = new Map(); // What is put into this.source
  const lists = new Map(); // { regexp: /…/ } in a list: regexp → patterns
  const pkg = project.packageFor(file.path);
  const forOthers = isForOthers(pkg, project) && !BUILD.test(file.path);

  function check(call, text, pattern) {
    const slowOnes = patternsOf(pattern).filter((p) => slowOnLongText(p.source, p.flags) && !told.has(p.node));
    if (!slowOnes.length) return;
    const fn = enclosingFunction(call);
    if (limitsLength(fn ? codeOf(src, fn) : src.getText(call))) return;
    for (const found of slowOnes) tell(call, text, found, slowOnLongText(found.source, found.flags));
  }

  function tell(call, text, found, slow) {
    const t = taintOf(text);
    if (t && !t.by && !/\bshort\b/.test(t.clean) && !isChecked(text, '', call.range[0]) && (slow.degree > 2 || !SHORT.test(t.from))) {
      told.add(found.node);
      hit('slow-on-long-text', call, 'likely', `${named(t)} can be very long. The slow part is ${shorten(slow.part, 60)}`);
    } else if (forOthers && told.size < MOST_IN_FILE && (t || comesFromOutside(text)) && (slow.degree > 2 || !isBesideApp(pkg, project))) {
      told.add(found.node);
      hit('slow-on-long-text', found.node, 'potential', `The slow part is ${shorten(slow.part, 60)}. It matters when an app that uses this package gives it text from visitors`);
    }
  }

  function comesFromOutside(text, depth = 0) {
    if (originsOf(text).length) return true;
    const place = pathOf(unwrap(text))?.join('.') ?? '';
    return depth < 2 && place.startsWith('this.') && (fields.get(place) ?? []).some((value) => comesFromOutside(value, depth + 1));
  }

  // isStrict ? STRICT : LOOSE
  function patternsOf(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type === 'ConditionalExpression') return [n.consequent, n.alternate].flatMap((x) => patternsOf(x, depth + 1));
    if (n?.type === 'LogicalExpression') return [n.left, n.right].flatMap((x) => patternsOf(x, depth + 1));
    const init = n?.type === 'Identifier' && depth < 3 ? unwrap(findVariable(n)?.defs[0]?.node?.init) : null;
    if (init?.type === 'ConditionalExpression') return patternsOf(init, depth + 1);
    const one = patternOf(n);
    return one ? [one] : (n?.type === 'MemberExpression' && lists.get(propName(n))) || [];
  }

  // A pattern, or a name that stands for one: { source, flags, node }
  function patternOf(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 3) return null;
    if (n.type === 'Literal' && n.regex) return { source: n.regex.pattern, flags: n.regex.flags, node: n };
    if (/^(?:New|Call)Expression$/.test(n.type) && n.callee.name === 'RegExp') {
      const source = staticString(n.arguments[0]);
      return source === null ? patternOf(n.arguments[0], depth + 1) : { source, flags: staticString(n.arguments[1]) ?? '', node: n };
    }
    if (n.type === 'Identifier') {
      const v = findVariable(n);
      const values = v?.defs[0]?.type === 'Variable' ? valuesOf(v) : [];
      return values.length === 1 ? patternOf(values[0], depth + 1) : null;
    }
    // PATTERNS.name
    if (n.type === 'MemberExpression' && propName(n) && n.object.type === 'Identifier') {
      const list = unwrap(findVariable(n.object)?.defs[0]?.node?.init);
      const entry = list?.type === 'ObjectExpression' ? list.properties.find((p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === propName(n)) : null;
      return entry ? patternOf(entry.value, depth + 1) : null;
    }
    return null;
  }

  return {
    'CallExpression'(node) {
      const callee = unwrap(node.callee);
      if (side === 'browser' || callee.type !== 'MemberExpression' || !node.arguments.length) return;
      const name = propName(callee) ?? '';
      if (ON_PATTERN.test(name)) uses.push([node, node.arguments[0], callee.object]);
      else if (ON_TEXT.test(name) && pathOf(callee.object)?.[0] !== 'router') uses.push([node, callee.object, node.arguments[0]]);
    },
    'Property[value.regex]'(node) {
      const name = keyName(node);
      if (name && node.parent.parent?.type === 'ArrayExpression') lists.set(name, [...(lists.get(name) ?? []), patternOf(node.value)]);
    },
    'AssignmentExpression[left.object.type="ThisExpression"]'(node) {
      const place = pathOf(node.left)?.join('.');
      if (place && forOthers) fields.set(place, [...(fields.get(place) ?? []), node.right]);
    },
    'Program:exit'() {
      for (const use of uses) check(...use);
    },
  };
}

// A package in the same folders as the app that uses it. What visitors send to that app is followed anyway.
const beside = new WeakMap();
function isBesideApp(pkg, project) {
  if (!beside.has(pkg)) {
    const isApp = ({ dir, json }) => dir && !NO_APP.test(dir) && (json?.private || json?.scripts?.start) && Object.keys(json.dependencies ?? {}).some((name) => RUNS.test(name));
    beside.set(pkg, project.packages.some((p) => p !== pkg && isApp(p)));
  }
  return beside.get(pkg);
}

// A package that other people build into their apps, so nobody knows which text it gets
function isForOthers(pkg, project) {
  const json = pkg?.json;
  if (!json?.name || !json.version || json.private || json.scripts?.start || json.scripts?.serve) return false;
  if (Object.keys(json.dependencies ?? {}).some((name) => RUNS.test(name))) return false;
  if (json.bin && !json.main && !json.exports && !project.byPath.has(`${pkg.dir ? `${pkg.dir}/` : ''}index.js`)) return false; // A program that people start by hand
  return Boolean(json.exports || json.publishConfig || json.files || json.types || (json.repository && json.keywords?.length));
}
