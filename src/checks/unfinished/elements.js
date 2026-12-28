// The parts of a page that a script makes: <button onClick={buy}>Buy</button>, or what a build tool turns that into: jsx("button", { onClick: buy, children: "Buy" }).
import { calleeName, isFunction, keyName, staticString, unwrap } from '../js/ast.js';

const TAGS = new Set(`a abbr address article aside audio b blockquote body br button canvas caption cite code col colgroup dd details dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head
  header hr html i iframe img input label legend li link main map mark menu meta nav object ol optgroup option output p picture pre progress section select small source span strong style sub summary sup svg table tbody td template
  textarea tfoot th thead time title tr u ul video`.split(/\s+/));
const LAYOUT = /^(?:Box|Stack|HStack|VStack|Flex|SimpleGrid|Grid2?|GridItem|Container|Row|Col|Card(?:\.?\w+)?|Paper|Section|Layout\w*|Wrapper|Center|Group|Navbar(?:\.?\w+)?|Nav(?:\.Item)?|Header|Footer|Fragment|React\.Fragment|motion\.\w+|Fade|Slide|Zoom|Reveal|Toolbar|AppBar|Typography|SwiperSlide|Swiper|Slider|Carousel(?:\.\w+)?|Suspense|ButtonGroup|InputGroup(?:\.\w+)?|Jumbotron|ScrollView|View|SafeAreaView|KeyboardAvoidingView|Animated\.\w+|Text)$/;

// isBuilt: the file comes out of a build tool, which gives jsx() any name.
export function createElements({ src, taint, isBuilt = false }) {
  const known = new WeakMap();

  // const createElement = (tag) => document.createElement(tag)
  const isOwn = (n) => {
    const id = unwrap(n.callee);
    const def = id?.type === 'Identifier' ? taint.findVariable(id)?.defs?.[0] : null;
    return def?.type === 'FunctionName' || (def?.type === 'Variable' && isFunction(unwrap(def.node.init)));
  };
  const isMade = (n) => n?.type === 'CallExpression' && n.arguments.length > 1 && TAGS.has(staticString(n.arguments[0]) ?? '') && n.callee.object?.name !== 'document'
    && (isBuilt || (/^_?(?:jsxs?|jsxDEV|createElement|h)$/.test(calleeName(n) ?? '') && !isOwn(n)))
    && /^(?:ObjectExpression|Literal|CallExpression|Identifier)$/.test(unwrap(n.arguments[1])?.type ?? '') && (unwrap(n.arguments[1]).type !== 'Literal' || unwrap(n.arguments[1]).value === null);
  // In built scripts the names of components are gone, but jsx() and createElement() stay.
  const isPart = (n) => n?.type === 'CallExpression' && n.arguments.length > (/^createElement$/.test(calleeName(n) ?? '') ? 1 : 0) && /^(?:jsxs?|jsxDEV|createElement)$/.test(calleeName(n) ?? '') && n.callee.object?.name !== 'document' && (isBuilt || !isOwn(n));
  const isElement = (n) => n?.type === 'JSXElement' || isMade(n) || isPart(n);

  // { tag, node, props: name → value (true when it has none), hasSpread, children: nodes }
  function elementOf(node) {
    if (!known.has(node)) known.set(node, node.type === 'JSXElement' ? written(node) : made(node));
    return known.get(node);
  }

  function written(node) {
    const open = node.openingElement;
    const props = new Map();
    let hasSpread = false;
    for (const a of open.attributes) {
      if (a.type !== 'JSXAttribute') hasSpread = true;
      else props.set(src.getText(a.name), a.value === null ? true : a.value.type === 'JSXExpressionContainer' ? unwrap(a.value.expression) : a.value);
    }
    return { tag: src.getText(open.name), node, at: open, props, hasSpread, children: node.children };
  }

  function made(node) {
    const [first, second, ...rest] = node.arguments;
    const given = unwrap(second);
    const props = new Map();
    let hasSpread = Boolean(given) && given.type !== 'ObjectExpression' && !(given.type === 'Literal' && given.value === null);
    for (const p of given?.properties ?? []) {
      const name = p.type === 'Property' ? keyName(p) : null;
      if (name === null) hasSpread = true;
      else props.set(name, unwrap(p.value));
    }
    const inside = props.get('children');
    const children = (inside ? [inside] : rest).flatMap((c) => (unwrap(c)?.type === 'ArrayExpression' ? unwrap(c).elements.filter(Boolean) : [c]));
    return { tag: staticString(first) ?? src.getText(first), node, at: node, props, hasSpread, children, isBuilt: true };
  }

  // The element around this one. isGiven: it is handed over in another way than as a child, such as trigger={<button />}.
  function around(el) {
    let n = el.node;
    let isGiven = false;
    while (n.parent) {
      const before = n;
      n = n.parent;
      if (n.type === 'JSXAttribute') isGiven = true;
      if (n.type === 'Property' && keyName(n) !== 'children' && n.value === before) isGiven = true;
      if (isElement(n) && !(n.type === 'CallExpression' && n.callee === before)) return { el: elementOf(n), isGiven };
    }
    return null;
  }

  // { prevArrow: <button>…</button> }: a component of a library gets it and gives it its work.
  function isPartOfOther(el) {
    let n = el.node;
    while (n.parent && !/^(?:Property|JSXAttribute|JSXElement|JSXFragment|ArrayExpression|CallExpression|ArrowFunctionExpression|FunctionExpression|FunctionDeclaration|VariableDeclarator)$/.test(n.parent.type)) n = n.parent;
    const p = n.parent;
    return p?.type === 'Property' && p.value === n && /arrow|trigger|toggle|toggler|activator|anchor|(?:close|open|prev|next|submit|cancel|confirm|ok)(?:$|btn|button|icon|text)|^(?:btn|button|handle|opener|closer|reference|target)$/i.test(keyName(p) ?? '');
  }

  function* allAround(el) {
    let isGiven = false;
    for (let up = around(el); up; up = around(up.el)) {
      isGiven ||= up.isGiven;
      yield { el: up.el, isGiven };
    }
  }

  // Every element inside, at any depth, also those that a list makes: items.map((item) => <li>…</li>)
  const insides = new WeakMap();
  function inside(el) {
    if (insides.has(el)) return insides.get(el);
    const out = [];
    const stack = [...el.children].reverse();
    while (stack.length) {
      const n = stack.pop();
      if (!n || typeof n.type !== 'string') continue;
      if (isElement(n)) out.push(elementOf(n));
      for (const key of Object.keys(n)) {
        if (/^(?:parent|loc|range|tokens|comments)$/.test(key)) continue;
        const value = n[key];
        if (Array.isArray(value)) for (let i = value.length - 1; i >= 0; i--) stack.push(value[i]);
        else if (value && typeof value.type === 'string') stack.push(value);
      }
    }
    insides.set(el, out);
    return out;
  }

  const words = (el, name) => {
    const value = el.props.get(name);
    return value === undefined || value === true ? null : value.type === 'Literal' && typeof value.value === 'string' ? value.value : staticString(value);
  };

  // The text that people read. A value that is only known later becomes "…".
  function textOf(el, depth = 0) {
    if (depth > 6) return '';
    const parts = el.children.map((c) => {
      const n = c.type === 'JSXExpressionContainer' ? unwrap(c.expression) : unwrap(c);
      if (!n || n.type === 'JSXEmptyExpression') return '';
      if (n.type === 'JSXText') return n.value;
      if (isElement(n)) return textOf(elementOf(n), depth + 1);
      if (n.type === 'JSXFragment') return textOf({ children: n.children }, depth + 1);
      const text = staticString(n);
      if (text !== null) return text;
      return n.type === 'Literal' ? (typeof n.value === 'number' ? String(n.value) : '') : '…';
    });
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  // The package or file that a component comes from: <Button> or <Nav.Link>
  function moduleOf(el) {
    let id = el.node.type === 'JSXElement' ? el.node.openingElement.name : null;
    while (id?.type === 'JSXMemberExpression') id = id.object;
    const def = id?.type === 'JSXIdentifier' && /^[A-Z]|\./.test(el.tag) ? taint.findVariable(id)?.defs[0] : null;
    return def?.type === 'ImportBinding' ? String(def.parent.source?.value ?? '') : null;
  }
  const isComponent = (el) => /^[A-Z]|\./.test(el.tag) || (el.isBuilt && !TAGS.has(el.tag));
  // Whether a component only gives its children a place, and does nothing with them.
  const isPlain = (el) => !isComponent(el) || LAYOUT.test(el.tag) || /^[.@~]/.test(moduleOf(el) ?? 'x') || (!moduleOf(el) && !el.isBuilt);

  return { isElement, elementOf, around, allAround, isPartOfOther, inside, words, textOf, moduleOf, isComponent, isPlain, isFunction };
}
