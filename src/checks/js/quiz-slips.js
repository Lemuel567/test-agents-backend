// Two slips that nearly every first quiz app has: the choices change places while somebody reads them, and quotation marks show up as &quot;.
import { ancestor, calleeName, enclosingFunction, isFunction, receiverOf, shorten, unwrap } from './ast.js';
import { createStates } from './states.js';

const ONE_AFTER_THE_OTHER = /^(?:map|filter|forEach|flatMap|reduce|find|some|every|concat|slice|sort)$/;
const KEEPS_FIRST = /^use(?:State|Ref|Memo|Callback|Reducer)$/;
const REDRAWS = /\buse(?:State|Reducer|Selector|Context|Query|SWR|Timer|Store)\s*[(<]/;
const DECODES = /\bdecode\w*\s*\(|\bunescape\w*\s*\(|html-entities|['"]he['"]|\bhe\.\w+\(|DOMParser|parseFromString|innerHTML|insertAdjacentHTML|v-html|\{@html|set:html|html-react-parser|\$\([^()]*\)\.html\(|\.html\(|createElement\(\s*['"`]textarea|replace(?:All)?\(\s*(?:\/|['"`])&(?:quot|amp|#0?39)|\bencode=/;

export function quizSlipRules({ src, taint, hit, file, project, text }) {
  const { isComponent } = createStates({ src, taint });

  // The choices are shuffled in the middle of the drawing.
  const isRandom = (node) => {
    const name = calleeName(node) ?? '';
    if (name === 'sort') return node.arguments.length === 1 && isFunction(unwrap(node.arguments[0])) && /\bMath\.random\(/.test(src.getText(node.arguments[0]));
    return /^shuffle(?:$|[A-Z_])/i.test(name) && node.arguments.length > 0 && !(receiverOf(node) && !/^(?:_|lodash)$/.test(src.getText(receiverOf(node))));
  };
  // The component that draws, when nothing in between keeps the first result: useMemo(() => …), a click, an effect
  function drawnBy(node) {
    for (let n = node; ;) {
      const fn = enclosingFunction(n);
      if (!fn) return null;
      if (isComponent(fn)) return fn;
      const call = fn.parent;
      const isStart = call?.type === 'CallExpression' && unwrap(call.callee) === fn; // (() => { … })()
      if (!isStart && !(call?.type === 'CallExpression' && call.arguments.includes(fn) && receiverOf(call) && ONE_AFTER_THE_OTHER.test(calleeName(call) ?? ''))) return null;
      n = call;
    }
  }
  function isShown(node, component) {
    if (ancestor(node, (n) => /^JSX(?:Element|Fragment)$/.test(n.type), (n) => n === component)) return true;
    const kept = ancestor(node, (n) => n.type === 'VariableDeclarator', isFunction);
    if (kept?.id.type !== 'Identifier') return false;
    return (taint.findVariable(kept.id)?.references ?? []).some((r) => !r.isWrite() && ancestor(r.identifier, (n) => /^JSX(?:Element|Fragment)$/.test(n.type), (n) => n === component));
  }
  function checkOrder(node) {
    if (!isRandom(node)) return;
    const component = drawnBy(node);
    if (!component || !REDRAWS.test(src.getText(component)) || ancestor(node, (n) => n.type === 'CallExpression' && KEEPS_FIRST.test(calleeName(n) ?? ''), isFunction) || !isShown(node, component)) return;
    hit('order-jumps', node, 'likely', `${shorten(src.getText(node), 60)} runs each time the page is drawn`);
  }

  // The Open Trivia Database writes “Don&#039;t” for “Don't”, unless it is asked for something else.
  function checkQuestions(node) {
    const said = node.type === 'Literal' ? node.value : node.quasis.map((q) => q.value.cooked ?? '').join('…');
    if (typeof said !== 'string' || !/^https?:\/\/(?:www\.)?opentdb\.com\b/.test(said) || /api_(?:category|token|count)/.test(said) || file.isTest) return;
    if (project.ask('texts are decoded', () => project.files.some((f) => !f.isTest && !f.isExample && DECODES.test(f.text)))) return;
    if (project.ask('first source of questions', () => node) !== node) return; // One finding for the whole app
    hit('signs-not-decoded', node, 'likely', 'The Open Trivia Database sends "Don&#039;t" for "Don\'t"');
  }

  const isPage = /\buse[A-Z]\w*\s*[(<]/.test(text);
  return {
    ...(isPage && { 'CallExpression': checkOrder }),
    ...(text.includes('opentdb.com') && { 'Literal': checkQuestions, 'TemplateLiteral': checkQuestions }),
  };
}
