// A build tool writes a(), b && c(), return d for what people write as three lines. This puts one step on each line again.
import { block, isFunction, literal, name, statement } from './nodes.js';

const not = (argument) => (argument.type === 'UnaryExpression' && argument.operator === '!' ? argument.argument : { type: 'UnaryExpression', operator: '!', prefix: true, argument });
const asBlock = (n) => (n.type === 'BlockStatement' ? n : block(oneByOne([n])));

function fromExpression(e) {
  if (e.type === 'SequenceExpression') return e.expressions.flatMap(fromExpression);
  if (e.type === 'LogicalExpression' && e.operator !== '??') return [{ type: 'IfStatement', test: e.operator === '&&' ? e.left : not(e.left), consequent: block(fromExpression(e.right)), alternate: null }];
  if (e.type === 'ConditionalExpression') return [{ type: 'IfStatement', test: e.test, consequent: block(fromExpression(e.consequent)), alternate: block(fromExpression(e.alternate)) }];
  return [statement(e)];
}

function oneByOne(body) {
  return body.flatMap((s) => {
    if (s.type === 'ExpressionStatement' && !s.directive) return fromExpression(s.expression);
    if (s.type === 'ReturnStatement' && s.argument?.type === 'SequenceExpression') return [...s.argument.expressions.slice(0, -1).flatMap(fromExpression), { ...s, argument: s.argument.expressions.at(-1) }];
    if (s.type === 'IfStatement' && s.test.type === 'SequenceExpression') return [...s.test.expressions.slice(0, -1).flatMap(fromExpression), { ...s, test: s.test.expressions.at(-1) }];
    if (s.type === 'VariableDeclaration' && s.declarations.length > 1) return s.declarations.map((d) => ({ ...s, declarations: [d] }));
    if (s.type === 'EmptyStatement') return [];
    return [s];
  });
}

const FLIPPED = { '===': '===', '!==': '!==', '==': '==', '!=': '!=', '<': '>', '>': '<', '<=': '>=', '>=': '<=' };

// Gets every node, the inner ones first. See rebuild() in nodes.js.
export function plainer(n) {
  if (n.type === 'UnaryExpression') {
    if (n.operator === '!' && n.argument.type === 'Literal' && typeof n.argument.value === 'number') return literal(!n.argument.value);
    if (n.operator === 'void' && n.argument.type === 'Literal') return name('undefined');
  }
  if (n.type === 'BinaryExpression' && FLIPPED[n.operator] && n.left.type === 'Literal' && n.right.type !== 'Literal') return { ...n, operator: FLIPPED[n.operator], left: n.right, right: n.left };
  if (n.type === 'BlockStatement' || n.type === 'StaticBlock') n.body = oneByOne(n.body);
  if (n.type === 'SwitchCase') n.consequent = oneByOne(n.consequent);
  if (n.type === 'IfStatement') {
    n.consequent = asBlock(n.consequent);
    if (n.alternate && n.alternate.type !== 'IfStatement') n.alternate = asBlock(n.alternate);
  }
  if (/^(?:For|ForIn|ForOf|While|DoWhile)Statement$/.test(n.type)) n.body = asBlock(n.body);
  if (isFunction(n) && n.expression && n.body.type === 'SequenceExpression') {
    n.body = block(oneByOne([{ type: 'ReturnStatement', argument: n.body }]));
    n.expression = false;
  }
  return n;
}
export { oneByOne };
