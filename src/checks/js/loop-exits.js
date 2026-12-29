// Slips that only show when somebody makes a mistake, or in another part of the world:
// a check in a loop that does not stop the function around it, words that were meant as a class or an id, and "today" in world time.
import { ancestor, calleeName, isFunction, propName, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';

const EACH = /^(?:forEach|each|map)$/;
const SAYS = /^(?:alert|swal|fire|toast|notify|error|warning|warn|danger|show\w*|display\w*|set\w*(?:Error|Message|Msg|Alert)\w*|\w*(?:Error|Alert|Message|Toast))$/i;
const SENDS = /^(?:fetch|ajax|axios|post|put|patch|submit|requestSubmit|request|addDoc|setDoc|updateDoc|insert|upsert|mutate|mutateAsync|send\w*|save\w*|submit\w*|create[A-Z]\w*|update[A-Z]\w*|store[A-Z]\w*|place[A-Z]\w*)$/;
const LOOKS = /^(?:find|closest|children|siblings|parents|not|filter|is|has|querySelector|querySelectorAll)$/;
const TAGS = new Set('a abbr acronym address applet area article aside audio b base basefont bdi bdo big blink blockquote body br button canvas caption center circle cite code col colgroup data datalist dd del details dfn dialog dir div dl dt ellipse em embed fieldset figcaption figure font footer form frame frameset g h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe image img input ins kbd label legend li line link main map mark marquee math menu meta meter nav nobr noframes noscript object ol optgroup option output p param path picture polygon polyline pre progress q rect rp rt ruby s samp script search section select slot small source span strike strong style sub summary sup svg table tbody td template text textarea tfoot th thead time title tr track tt u ul use var video wbr'.split(' '));

export function loopExitRules({ src, taint, hit, side, file, project, text }) {
  // const $ = (id) => document.getElementById(id) takes the plain name of an id.
  const usesJquery = /\$\(|\bjQuery\(/.test(text) && !project.ask('own $', () => project.files.some((f) => !f.isTest && /\bfunction\s+\$\s*\(|\b(?:const|let|var)\s+\$\s*=\s*(?:\(|\w+\s*=>|function\b|(?:window\.)?document\.)/.test(f.text)));
  let hasToldToday = false;

  // rows.forEach((row) => { if (!row.name) { alert('…'); return; } });  send();
  function checkLoop(node) {
    const name = calleeName(node) ?? '';
    const fn = node.arguments.map(unwrap).find(isFunction);
    if (!EACH.test(name) || !receiverOf(node) || !fn || fn.async || fn.body.type !== 'BlockStatement') return;
    const statement = ancestor(node, (n) => n.type === 'ExpressionStatement', isFunction);
    const block = statement?.parent;
    if (!block || unwrap(statement.expression) !== node || !Array.isArray(block.body)) return;
    // It says that something is wrong, and leaves.
    let left = null;
    walk(fn.body, (n) => {
      if (isFunction(n)) return false;
      const row = n.type === 'ReturnStatement' && (!n.argument || /^(?:false|!1|true|!0|null)$/.test(src.getText(n.argument))) && n.parent.type === 'BlockStatement' && n.parent !== fn.body ? n.parent.body : null;
      if (row && row.slice(0, row.indexOf(n)).some(says)) left ??= n;
      return true;
    });
    if (!left || remembers(fn)) return;
    const next = block.body.slice(block.body.indexOf(statement) + 1);
    let sent = null;
    for (const s of next) {
      if (/^(?:Return|Throw)Statement$/.test(s.type) && !SENDS.test(calleeName(unwrap(s.argument)) ?? '')) break;
      walk(s, (n) => {
        if (n.type === 'CallExpression' && SENDS.test(calleeName(n) ?? '')) sent ??= n;
        return !sent;
      });
      if (sent) break;
    }
    if (!sent) return;
    hit('loop-check-ignored', left, 'likely', `${name}() ends here, but line ${sent.loc.start.line} still runs ${shorten(src.getText(sent.callee), 30)}()`);
  }
  const says = (s) => {
    const call = s.type === 'ExpressionStatement' ? unwrap(s.expression) : null;
    return call?.type === 'CallExpression' && SAYS.test(calleeName(call) ?? '') && !/^console\b/.test(src.getText(call.callee));
  };
  // isValid = false, errors.push('…'): what the function around it can ask for afterwards
  function remembers(fn) {
    let keeps = false;
    const isOuter = (node) => {
      let n = unwrap(node);
      while (n?.type === 'MemberExpression') n = unwrap(n.object);
      const def = n?.type === 'Identifier' ? taint.findVariable(n)?.defs?.[0] : null;
      return Boolean(def) && !(def.name.range[0] >= fn.range[0] && def.name.range[1] <= fn.range[1]);
    };
    walk(fn.body, (n) => {
      if (n.type === 'AssignmentExpression' && isOuter(n.left)) keeps = true;
      if (n.type === 'UpdateExpression' && isOuter(n.argument)) keeps = true;
      if (n.type === 'CallExpression' && /^(?:push|add|set|append|unshift)$/.test(calleeName(n) ?? '') && receiverOf(n) && isOuter(receiverOf(n))) keeps = true;
      if (n.type === 'ThrowStatement') keeps = true;
      return !keeps;
    });
    return keeps;
  }

  // $(box).find('message'), where "message" is a class
  function checkWord(node) {
    const name = calleeName(node) ?? '';
    const on = receiverOf(node);
    const isStart = usesJquery && !on && /^(?:\$|jQuery)$/.test(name) && node.arguments.length < 3;
    const isSearch = on && LOOKS.test(name) && (/^querySelector/.test(name) || (usesJquery && /^(?:\$|jQuery\()/.test(src.getText(on))));
    const word = isStart || isSearch ? staticString(node.arguments[0])?.trim() : null;
    if (!word || !/^[a-z][\w-]{2,40}$/i.test(word) || TAGS.has(word.toLowerCase()) || isTag(word)) return;
    const kind = kindOf(word);
    if (!kind) return;
    hit('will-crash', node, 'confirmed', `"${word}" is ${kind === '.' ? 'a class' : 'an id'} here, and stands without the "${kind}"`, undefined, {
      title: 'The script looks for an element in the wrong way', severity: 'medium', why: 'Without a dot or a #, a word means a kind of element, such as <table>. There is no such element, so the search finds nothing and nothing happens.',
      fix: 'Put a dot in front of the name of a class, and a # in front of an id.', example: "$('.message').remove()\n$('#menu').show()",
    });
  }
  const inApp = (pattern) => project.files.some((f) => !f.isTest && pattern.test(f.text));
  const isTag = (word) => project.ask(`tag ${word}`, () => inApp(new RegExp(`<${word}[\\s/>]|createElement\\(\\s*["'\`]${word}|\\bdefine\\(\\s*["'\`]${word}["'\`]|\\bselector\\s*:\\s*["'\`]${word}["'\`]`, 'i')));
  const kindOf = (word) => project.ask(`class or id ${word}`, () => {
    const w = word.replace(/-/g, '\\-');
    if (inApp(new RegExp(`\\bclass(?:Name)?\\s*=\\s*["'][^"'<>]*(?<![\\w-])${w}(?![\\w-])|(?:addClass|classList\\.add|toggleClass)\\(\\s*["'\`][^"'\`]*(?<![\\w-])${w}(?![\\w-])|\\.${w}\\s*[,{]`))) return '.';
    return inApp(new RegExp(`\\bid\\s*=\\s*["']${w}["']`)) ? '#' : null;
  });

  // new Date().toISOString().split('T')[0]
  const isNow = (node) => {
    const n = unwrap(node);
    if (n?.type === 'NewExpression') return n.callee.name === 'Date' && n.arguments.length === 0;
    const def = n?.type === 'Identifier' ? taint.findVariable(n)?.defs?.[0] : null;
    return def?.type === 'Variable' && def.node.id.type === 'Identifier' && unwrap(def.node.init)?.type === 'NewExpression' && isNow(def.node.init) && !taint.findVariable(n).references.some((r) => /^set/.test(propName(r.identifier.parent) ?? ''));
  };
  function checkToday(node) {
    if (hasToldToday) return;
    const name = calleeName(node) ?? '';
    const [a, b] = node.arguments.map((x) => unwrap(x)?.value);
    if (!((name === 'split' && a === 'T') || (/^(?:slice|substring|substr)$/.test(name) && a === 0 && b === 10))) return;
    const on = unwrap(receiverOf(node));
    if (on?.type !== 'CallExpression' || calleeName(on) !== 'toISOString' || !isNow(receiverOf(on))) return;
    if (name === 'split' && !(node.parent.type === 'MemberExpression' && src.getText(node.parent.property) === '0')) return;
    // A name of a file or a line for a log is not about somebody's day: `backup-${today}.json`
    if (ancestor(node, (n) => /^(?:TemplateLiteral|BinaryExpression)$/.test(n.type) && !/^[=!<>]/.test(n.operator ?? ''), isFunction) || /backup|log|export|download|file_?name/i.test(nameFor(node) ?? '')) return;
    tellToday(node);
  }
  function tellToday(node) {
    hasToldToday = true;
    hit('today-in-world-time', node, 'likely', `${node.type === 'AssignmentExpression' ? 'valueAsDate = new Date()' : shorten(src.getText(node), 60)} gives the day in world time (UTC)`);
  }
  function nameFor(node) {
    const n = ancestor(node, (x) => /^(?:VariableDeclarator|Property|AssignmentExpression|FunctionDeclaration)$/.test(x.type));
    return n ? src.getText(n.id ?? n.key ?? n.left ?? n).slice(0, 60) : null;
  }

  const isPage = side !== 'server' && !file.isTest;
  return {
    CallExpression(node) {
      checkLoop(node);
      if (!isPage) return;
      checkWord(node);
      checkToday(node);
    },
    AssignmentExpression(node) {
      if (isPage && !hasToldToday && propName(unwrap(node.left)) === 'valueAsDate' && isNow(node.right)) tellToday(node);
    },
  };
}
