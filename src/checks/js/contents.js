// What headings, links and fields say in the pages of React, and menus that only open under a mouse.
import { holdsDigits, saysDigits, VAGUE } from '../web/contents.js';
import { shortened } from '../unfinished/words.js';
import { ancestor, isFunction, staticString, walk } from './ast.js';

const LINK = /^(?:a|Link|NavLink|NextLink)$/;
const FIELD = /^(?:input|Input|TextField|Field|Form\.Control|InputField|FormInput)$/;
const CONTROL = /^(?:a|button|Link|NavLink|NextLink|Button|input|select)$/;

export function contentRules({ src, hit }) {
  const attribute = (el, name) => el.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);
  const tagOf = (el) => src.getText(el.openingElement.name);
  const isSpread = (el) => el.attributes.some((a) => a.type === 'JSXSpreadAttribute');

  // The words of an element, or null when a part of them is only known later
  function wordsOf(el) {
    let text = '';
    for (const c of el.children) {
      if (c.type === 'JSXText') text += c.value;
      else if (c.type === 'JSXExpressionContainer') {
        if (c.expression.type === 'JSXEmptyExpression') continue;
        const said = staticString(c.expression);
        if (said === null) return null;
        text += said;
      } else if (c.type === 'JSXElement' || c.type === 'JSXFragment') {
        const inner = wordsOf(c);
        if (inner === null || (c.type === 'JSXElement' && /^[A-Z]|^(?:img|svg|input)$/.test(tagOf(c)))) return null;
        text += inner;
      } else return null;
    }
    return text.replace(/\s+/g, ' ').trim();
  }

  // onMouseEnter={() => setOpen(true)}: every other place that sets the same state counts as another way in.
  function checkMouseOnly(node) {
    const enter = attribute(node, 'onMouseEnter') ?? attribute(node, 'onMouseOver');
    const setter = enter?.value?.expression && /\b(set[A-Z]\w*)\((?!\s*(?:false|null|''|""))/.exec(src.getText(enter.value.expression))?.[1];
    if (!setter || attribute(node, 'onFocus') || attribute(node, 'onClick')) return;
    const component = ancestor(node, isFunction) ?? src.ast;
    let isElsewhere = false;
    let menu = null;
    const state = setter[3].toLowerCase() + setter.slice(4);
    walk(component, (n) => {
      if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === setter && !/^(?:false|null|''|""|)$/.test(n.arguments[0] ? src.getText(n.arguments[0]) : '')) {
        const handler = ancestor(n, (a) => a.type === 'JSXAttribute');
        if (!handler || !/^onMouse/.test(handler.name.name ?? '')) isElsewhere = true;
      }
      // Handed to another component, which may do anything with it
      if (n.type === 'Identifier' && n.name === setter && n.parent.type !== 'CallExpression' && n.parent.type !== 'ArrayPattern') isElsewhere = true;
      if (!menu && ((n.type === 'LogicalExpression' && n.operator === '&&') || n.type === 'ConditionalExpression') && new RegExp(`\\b${state}\\b`).test(src.getText(n.type === 'LogicalExpression' ? n.left : n.test))) {
        walk(n.type === 'LogicalExpression' ? n.right : n.consequent, (x) => { if (x.type === 'JSXOpeningElement' && CONTROL.test(src.getText(x.name))) menu = n; });
      }
    });
    if (!isElsewhere && menu) {
      hit('click-no-keyboard', node, 'likely', 'This part only opens under a mouse. Its links cannot be reached with the keyboard, and on phones only by chance', undefined, {
        fix: 'Let the menu also open with a click on a real button.', example: '<button aria-expanded={open} onClick={() => setOpen(!open)}>Schools</button>',
      });
    }
  }

  return {
    'JSXElement'(node) {
      const el = node.openingElement;
      const tag = tagOf(node);
      if (/^(?:th|TableHead)$/.test(tag) && !isSpread(el) && !attribute(el, 'aria-label') && !attribute(el, 'children') && !attribute(el, 'title') && wordsOf(node) === '') hit('empty-heading', node, 'confirmed', 'A column of a table has no name');
      if (LINK.test(tag) && !attribute(el, 'aria-label') && !attribute(el, 'title') && (attribute(el, 'href') || attribute(el, 'to'))) {
        const words = wordsOf(node);
        if (words && VAGUE.test(words)) hit('vague-link', node, 'confirmed', `"${words}"`);
      }
      if (/^[a-z]/.test(tag)) checkMouseOnly(el);
      if (!FIELD.test(tag) || staticString(attribute(el, 'type')?.value) !== 'number') return;
      const value = attribute(el, 'value')?.value?.expression;
      const names = [...['name', 'id'].map((n) => staticString(attribute(el, n)?.value)), value && /^[\w.]+$/.test(src.getText(value)) ? src.getText(value).split('.').at(-1) : null,
        ...el.attributes.map((a) => (a.type === 'JSXSpreadAttribute' ? /^(?:\w+\.)?register\(\s*['"`]([\w.]+)/.exec(src.getText(a.argument))?.[1] : null))].filter(Boolean);
      const hint = ['placeholder', 'label'].map((n) => staticString(attribute(el, n)?.value)).find((t) => saysDigits(t));
      if (holdsDigits(names) || hint) hit('number-loses-digits', node, 'confirmed', `The field "${shortened(names[0] ?? hint, 40)}"`);
    },
  };
}
