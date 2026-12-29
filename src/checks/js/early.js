// onClick={add()}: the function runs while the page is drawn, and not when somebody clicks.
import { calleeName, isFunction, propName, shorten, unwrap } from './ast.js';
import { createStates } from './states.js';

const EVENT = /^on[A-Z]/;
const JQUERY = /^(?:click|dblclick|change|submit|keyup|keydown|keypress|focus|blur|hover|mouseenter|mouseleave|ready)$/;
const TIMERS = /^(?:setTimeout|setInterval|requestAnimationFrame|setImmediate|queueMicrotask)$/;
const LISTENS = /^(?:addEventListener|on|once|one)$/;
const LATER = /^(?:then|catch|finally)$/;
const EFFECTS = /^use(?:Layout|Insertion)?Effect$/;
const LISTS = /^(?:forEach|map|filter|find|findIndex|some|every|flatMap)$/;

export function earlyRules({ src, taint, hit }) {
  const { givesCallable } = createStates({ src, taint });

  // The calls in a value whose result is used where a function is needed.
  function early(value) {
    const v = unwrap(value);
    if (v?.type === 'ConditionalExpression') return [...early(v.consequent), ...early(v.alternate)];
    if (v?.type === 'LogicalExpression') return early(v.right);
    return v?.type === 'CallExpression' && !givesCallable(v) ? [v] : [];
  }
  const report = (value, when, more = {}) => {
    for (const call of early(value)) hit('runs-too-early', call, 'confirmed', `${shorten(src.getText(call), 50)} runs at once, not ${when}`, undefined, more);
  };
  const AT_START = { severity: 'medium', why: 'The brackets after its name call the function right away, before the page is there. It only works while the script stands at the very end of the page.' };
  const WHEN = { click: 'on the click', submit: 'when the form is sent', change: 'when something changes', load: 'when the page has loaded', ready: 'when the page has loaded', domcontentloaded: 'when the page has loaded' };
  const whenOf = (event) => WHEN[event.toLowerCase()] ?? 'when it happens';
  const moreFor = (event) => (/^(?:load|ready|DOMContentLoaded)$/.test(event) ? AT_START : undefined);

  return {
    'JSXAttribute'(node) {
      const name = node.name.type === 'JSXIdentifier' ? node.name.name : '';
      if (EVENT.test(name) && node.value?.type === 'JSXExpressionContainer') report(node.value.expression, whenOf(name.slice(2)));
    },
    'AssignmentExpression'(node) {
      const name = node.operator === '=' && unwrap(node.left).type === 'MemberExpression' ? propName(unwrap(node.left)) ?? '' : '';
      if (/^on[a-z]+$/.test(name) && !/^on(?:ly|ce|e)$/.test(name)) report(node.right, whenOf(name.slice(2)), moreFor(name.slice(2)));
    },
    'CallExpression'(node) {
      const name = calleeName(node) ?? '';
      const args = node.arguments;
      const isOwn = unwrap(node.callee).type === 'Identifier';
      if (!args.length) return;
      const event = typeof unwrap(args[0]).value === 'string' ? unwrap(args[0]).value : '';
      if (LISTENS.test(name) && !isOwn && args.length > 1) report(args[1], whenOf(event), moreFor(event));
      else if (JQUERY.test(name) && !isOwn && args.length === 1 && /^(?:\$|jQuery)\(/.test(src.getText(node))) report(args[0], whenOf(name), moreFor(name));
      else if (TIMERS.test(name)) report(args[0], 'after the time you set');
      else if (LATER.test(name) && !isOwn) report(args[0], 'when the answer arrives');
      else if (EFFECTS.test(name)) report(args[0], 'when the page has been drawn');
      else if (LISTS.test(name) && !isOwn && !isFunction(unwrap(args[0]))) report(args[0], 'for each entry');
      else if (name === 'listen' && !isOwn && args.length > 1) report(args.at(-1), 'when the server is ready', { severity: 'low', why: 'The message appears before the server has started, also when the start fails.', fix: 'Wrap it in a small function.', example: "app.listen(port, () => console.log('The server is running'))" });
    },
  };
}
