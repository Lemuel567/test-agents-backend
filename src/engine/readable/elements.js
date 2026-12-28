// Turns the calls that make the parts of a page back into JSX, for React, Preact, and Vue 2 and 3:
// r.jsx("button", { onClick: e, children: "Buy" }) becomes <button onClick={e}>Buy</button>.
import { calleeOf, isFunction, keyOf, literal, name, textIn } from './nodes.js';

export const TAGS = new Set(`a abbr address article aside audio b blockquote body br button canvas caption circle cite code col colgroup dd defs del details dialog div dl dt ellipse em embed fieldset figcaption figure footer form g h1 h2 h3 h4 h5 h6
  header hr html i iframe img input kbd label legend li line linearGradient link main mark menu meta nav object ol optgroup option output p path picture polygon polyline pre progress rect section select small source span stop strong style sub summary
  sup svg table tbody td template text textarea tfoot th thead time tr u ul use video`.split(/\s+/));

const COMMON = 'div|span|button|p|ul|li|section|h1|h2|h3|h4|a|nav|main|header|footer|form|label|input|img|table|svg|i|strong|small';
const MAKES = new RegExp(`(?<![\\w$.])([\\w$]{1,24})\\(\\s*["'\`](${COMMON})["'\`]\\s*,\\s*(?:\\{|null\\b|\\[|[\\w$]+\\s*[,)])`, 'g');

// Whether the object that starts here has a property children: { className: "card", children: [ … ] }
function hasChildren(text, start) {
  let depth = 0;
  let quote = null;
  for (let i = start; i < Math.min(text.length, start + 3000); i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{' || c === '[' || c === '(') depth++;
    else if (c === '}' || c === ']' || c === ')') {
      if (--depth === 0) return false;
    } else if (depth === 1 && c === 'c' && /[{,\s]/.test(text[i - 1]) && /^children\s*:/.test(text.slice(i, i + 20))) return true;
  }
  return false;
}

// The short names that a build tool gave to the function that makes parts: those that are called with several names of tags.
// Returns maker → true for the newer way of React, e("p", { children: "Hi" }, key), and false for e("p", { … }, "Hi").
export function makersIn(text) {
  const all = new Map();
  for (const m of text.matchAll(MAKES)) {
    const maker = all.get(m[1]) ?? all.set(m[1], { tags: new Set(), objects: 0, inside: 0 }).get(m[1]);
    maker.tags.add(m[2]);
    if (!m[0].endsWith('{') || maker.objects > 60) continue;
    maker.objects++;
    if (hasChildren(text, m.index + m[0].length - 1)) maker.inside++;
  }
  return new Map([...all].filter(([, m]) => m.tags.size > 2).map(([name, m]) => [name, m.inside > m.objects / 5]));
}

const jsxName = (text) => {
  const [first, ...rest] = text.split('.');
  return rest.reduce((object, property) => ({ type: 'JSXMemberExpression', object, property: { type: 'JSXIdentifier', name: property } }), { type: 'JSXIdentifier', name: first });
};
// <e> would be a tag. A component whose name got lost becomes <_e>.
function typeOf(node, given, icons) {
  const tag = textIn(node);
  if (tag !== null) return /^[A-Za-z][\w:-]*$/.test(tag) ? jsxName(tag) : null;
  const shown = given?.type === 'ObjectExpression' ? given.properties.find((p) => p.type === 'Property' && keyOf(p) === 'icon')?.value : null;
  if (shown?.type === 'Identifier' && icons.data.has(shown.name)) return jsxName(icons.data.get(shown.name));
  if (node.type === 'Identifier' && icons.shown.has(node.name)) return jsxName(icons.shown.get(node.name));
  if (node.type === 'Identifier') return jsxName(/^[a-z]/.test(node.name) ? `_${node.name}` : node.name);
  const parts = [];
  let n = node;
  for (; n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier'; n = n.object) parts.unshift(n.property.name);
  return n.type === 'Identifier' ? jsxName([/^[a-z]/.test(n.name) ? `_${n.name}` : n.name, ...parts].join('.')) : null;
}
const isFragment = (node) => node.type === 'MemberExpression' && !node.computed && node.property.name === 'Fragment';

const holder = (expression) => ({ type: 'JSXExpressionContainer', expression });
const attribute = (key, value) => {
  const text = textIn(value);
  const isPlain = text !== null && !/["&{}<>\\\n\r]/.test(text);
  return { type: 'JSXAttribute', name: { type: 'JSXIdentifier', name: key }, value: value.type === 'Literal' && value.value === true ? null : isPlain ? literal(text) : holder(value) };
};
const spread = (argument) => ({ type: 'JSXSpreadAttribute', argument });
const isNothing = (n) => !n || (n.type === 'Literal' && (n.value === null || typeof n.value === 'boolean')) || (n.type === 'Identifier' && n.name === 'undefined') || n.type === 'EmptyChild';

function childrenOf(nodes) {
  return nodes.flatMap((n) => {
    if (isNothing(n)) return [];
    if (n.type === 'ArrayExpression') return childrenOf(n.elements);
    if (/^JSX(?:Element|Fragment)$/.test(n.type)) return [n];
    if (n.type === 'SpreadElement') return [holder(n.argument)];
    const text = textIn(n);
    if (text === null) return [holder(n)];
    if (!text) return [];
    return [/^\S(?:[^{}<>&\n\r]*\S)?$/.test(text) ? { type: 'JSXText', value: text } : holder(literal(text))];
  });
}

function element(type, attributes, children) {
  if (type === null) return { type: 'JSXFragment', children };
  return { type: 'JSXElement', openingElement: { type: 'JSXOpeningElement', name: type, attributes, selfClosing: !children.length }, closingElement: children.length ? { type: 'JSXClosingElement', name: type } : null, children };
}

// t[0] || (t[0] = (n) => e.count++): Vue keeps its handlers.
const kept = (n) => (n.type === 'LogicalExpression' && n.operator === '||' && n.right.type === 'AssignmentExpression' && isFunction(n.right.right) ? n.right.right : n);

function attributesOf(given, { leaveChildren = false } = {}) {
  if (isNothing(given)) return [];
  if (given.type !== 'ObjectExpression') return [spread(given)];
  return given.properties.flatMap((p) => {
    if (p.type === 'SpreadElement') return [spread(p.argument)];
    const key = keyOf(p);
    if (key === 'children' && !leaveChildren) return [];
    if (key === null || !/^[A-Za-z_$][\w$:-]*$/.test(key)) return [spread({ type: 'ObjectExpression', properties: [p] })];
    return [attribute(key, kept(p.value))];
  });
}

const OF_VUE2 = /^(?:staticClass|staticStyle|attrs|domProps|on|nativeOn|directives|scopedSlots|slot|class|style|key|ref|refInFor|props|tag|model|staticRenderFns|hook|pre|show|transition)$/;
const isForVue2 = (given) => given?.type === 'ObjectExpression' && given.properties.length > 0 && given.properties.every((p) => p.type === 'Property' && OF_VUE2.test(keyOf(p) ?? '')) && given.properties.some((p) => /^(?:staticClass|staticStyle|attrs|domProps|on|nativeOn|directives|scopedSlots)$/.test(keyOf(p)));
const eventName = (key) => `on${key.replace(/^[~!&]+/, '').replace(/(?:^|[-:])(\w)/g, (_, c) => c.toUpperCase())}`;
// { staticClass: "btn", on: { click: t.add }, attrs: { type: "button" } }
function attributesOfVue2(given) {
  return given.properties.flatMap((p) => {
    const key = keyOf(p);
    const all = p.value.type === 'ObjectExpression' ? p.value.properties : null;
    if (key === 'staticClass' || key === 'class') return [attribute('class', p.value)];
    if (/^(?:staticStyle|style)$/.test(key)) return [attribute('style', p.value)];
    if (/^(?:on|nativeOn)$/.test(key)) return all ? all.flatMap((o) => (o.type === 'Property' && keyOf(o) ? [attribute(eventName(keyOf(o)), o.value)] : [spread(o.argument ?? o.value)])) : [spread(p.value)];
    if (key === 'attrs' || key === 'props') return attributesOf(p.value, { leaveChildren: true });
    if (key === 'domProps') return (all ?? []).flatMap((o) => (keyOf(o) === 'innerHTML' ? [attribute('dangerouslySetInnerHTML', { type: 'ObjectExpression', properties: [{ ...o, key: name('__html'), shorthand: false }] })] : keyOf(o) ? [attribute(keyOf(o), o.value)] : []));
    if (key === 'directives') return (p.value.elements ?? []).flatMap((d) => (d?.properties ?? []).filter((o) => keyOf(o) === 'name' && textIn(o.value)).map((o) => attribute(`v-${textIn(o.value).replace(/[^\w-]/g, '')}`, d)));
    return /^(?:key|ref)$/.test(key) ? [attribute(key, p.value)] : [];
  });
}

const isNumber = (n) => (n?.type === 'Literal' && typeof n.value === 'number') || (n?.type === 'UnaryExpression' && n.argument.type === 'Literal');

// Returns what to put in the place of a call, or null when it makes no part of a page.
// makers: see makersIn(). isHidden(name): whether this part of the script uses the name of a maker for something else. constants: name → object, for what Vue 3 keeps apart: const a = { class: "card" }. icons: see iconsIn()
export function elementFrom(call, { makers, constants, icons, isHidden = () => false }) {
  const callee = calleeOf(call);
  const args = call.arguments;
  const method = callee.type === 'MemberExpression' && !callee.computed ? callee.property.name : null;
  if (method && callee.object.type === 'Identifier') {
    // The helpers of Vue 2: texts, nothing, values and lists
    if (method === '_v' && args.length) return args[0];
    if (method === '_e' && !args.length) return { type: 'EmptyChild' };
    if (method === '_s' && args.length === 1) return args[0];
    if (method === '_l' && args.length === 2) return { type: 'CallExpression', callee: name('vFor'), arguments: args, optional: false }; // v-for="item in items"
  }
  if (!args.length || args.some((a) => a.type === 'SpreadElement')) return null;
  const isJsx = method !== null && /^_?jsx(?:s|DEV)?$/.test(method);
  const isClassic = method === 'createElement' && args.length > 1 && !/(?:^|\.)(?:document|ownerDocument)$/.test(callee.object.name ?? callee.object.property?.name ?? '');
  const tag = textIn(args[0]);
  const isMaker = callee.type === 'Identifier' && makers.has(callee.name) && (tag !== null ? TAGS.has(tag) || /^[a-z]\w*-[\w-]+$|^(?:nuxt|router|client)/.test(tag) : args.length > 1 && /^(?:Identifier|MemberExpression)$/.test(args[0].type) && (isNothing(args[1]) || (args[1].type === 'ObjectExpression' && !isHidden(callee.name))));
  if (!isJsx && !isClassic && !isMaker) return null;
  const type = isFragment(args[0]) ? null : typeOf(args[0], args[1], icons);
  if (type === null && !isFragment(args[0])) return null;

  let given = args[1];
  if (isMaker && given?.type === 'ArrayExpression') return element(type, [], childrenOf([given]));
  if (isMaker && given?.type === 'Identifier' && constants.has(given.name)) given = constants.get(given.name);
  if (isMaker && isForVue2(given)) return element(type, attributesOfVue2(given), childrenOf(args.slice(2, 3)));
  const inside = given?.type === 'ObjectExpression' ? given.properties.find((p) => p.type === 'Property' && keyOf(p) === 'children') : null;
  const isNew = isJsx || (isMaker && args.length < 4 && (inside || makers.get(callee.name)));
  const attributes = attributesOf(given, { leaveChildren: !isNew });
  if (isNew) {
    if (args[2] && !isNothing(args[2]) && !isNumber(args[2])) attributes.unshift(attribute('key', args[2]));
    return element(type, attributes, inside ? childrenOf([inside.value]) : []);
  }
  // Vue 3 adds a number that says what can change. For React everything after the second value is a child.
  const isVue3 = isMaker && isNumber(args[3]);
  const children = isVue3 || (isMaker && args.length === 3) ? args.slice(2, 3).map((c) => (isWord(c) ? c.arguments[0] : c)) : args.slice(2);
  return element(type, attributes, childrenOf(isMaker ? children.flatMap((c) => (c.type === 'ArrayExpression' ? c.elements : [c])).map((c) => (isWord(c) ? c.arguments[0] : c)) : children));
}
// I("Save changes", 1): a text in Vue 3
const isWord = (n) => n?.type === 'CallExpression' && n.callee.type === 'Identifier' && textIn(n.arguments[0]) !== null && (n.arguments.length === 1 || isNumber(n.arguments[1])) && /\s|^[A-Z]/.test(textIn(n.arguments[0]));
