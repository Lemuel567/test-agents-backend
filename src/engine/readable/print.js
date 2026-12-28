// Writes code from its pieces, with one step on each line. JSX is added to what astring can write.
import { EXPRESSIONS_PRECEDENCE, GENERATOR, generate } from 'astring';

const LONG = 90;
const isShort = (children) => children.length === 1 && (children[0].type === 'JSXText' || (children[0].type === 'JSXExpressionContainer' && /^(?:Identifier|Literal|MemberExpression)$/.test(children[0].expression.type)));

function writeChildren(children, state, writer) {
  if (isShort(children)) return writer[children[0].type](children[0], state);
  state.indentLevel++;
  for (const child of children) {
    state.write(state.lineEnd + state.indent.repeat(state.indentLevel));
    writer[child.type](child, state);
  }
  state.indentLevel--;
  state.write(state.lineEnd + state.indent.repeat(state.indentLevel));
}

const WRITER = {
  ...GENERATOR,
  JSXElement(node, state) {
    const { name, attributes } = node.openingElement;
    state.write('<');
    this[name.type](name, state);
    let length = 0;
    for (const a of attributes) {
      const before = state.output?.length ?? 0;
      if (length > LONG) {
        state.write(state.lineEnd + state.indent.repeat(state.indentLevel + 1));
        length = 0;
      } else state.write(' ');
      this[a.type](a, state);
      length += (state.output?.length ?? 0) - before;
    }
    if (!node.children.length) return state.write(' />');
    state.write('>');
    writeChildren(node.children, state, this);
    state.write('</');
    this[name.type](name, state);
    state.write('>');
  },
  JSXFragment(node, state) {
    state.write('<>');
    if (node.children.length) writeChildren(node.children, state, this);
    state.write('</>');
  },
  JSXIdentifier: (node, state) => state.write(node.name),
  JSXMemberExpression(node, state) {
    this[node.object.type](node.object, state);
    state.write(`.${node.property.name}`);
  },
  JSXAttribute(node, state) {
    state.write(node.name.name);
    if (!node.value) return;
    state.write('=');
    if (node.value.type === 'Literal') state.write(`"${node.value.value}"`);
    else this[node.value.type](node.value, state);
  },
  JSXSpreadAttribute(node, state) {
    state.write('{...');
    this[node.argument.type](node.argument, state);
    state.write('}');
  },
  JSXExpressionContainer(node, state) {
    state.write('{');
    this[node.expression.type](node.expression, state);
    state.write('}');
  },
  JSXText: (node, state) => state.write(node.value),
  EmptyChild: (node, state) => state.write('null'),
};

export const print = (node) => generate(node, { generator: WRITER, expressionsPrecedence: { ...EXPRESSIONS_PRECEDENCE, JSXElement: 20, JSXFragment: 20, EmptyChild: 20 } });
