// Every request needs exactly one answer: finds ways through a function on which two are sent, or none.
import { calleeName, isFunction, shorten, unwrap, walk } from './ast.js';
import { createStates } from './states.js';

const REQUEST = /^_+$|^_?req(?:uest)?$/i;
const RESPONSE = /^_?res(?:p|ponse)?$/i;
const ANSWERS = /^(?:json|jsonp|send|sendStatus|sendFile|sendfile|render|redirect|end|download)$/;
// These begin an answer that goes on later.
const BEGINS = /^(?:write|writeHead|flushHeaders|writeProcessing|writeContinue)$/;
const EACH = /^(?:forEach|map|some|every|filter|each)$/;
const AFTER = /^(?:then|query|execute|exec|all|get|run|find\w*|save|create|insert\w*|update\w*|delete\w*|remove|count\w*|aggregate|readFile|writeFile|unlink|sendMail|compare|hash|genSalt|verify|sign)$/;
const rank = { no: 0, maybe: 1, yes: 2 };
const DOES_IT = /\b[\w.]*(?:add|create|save|insert|update|delete|remove|destroy|sign|charge|transfer|register|sendMail|push)\w*\s*\(/;
const REFUSED = {
  title: 'The server says no, and does it all the same',
  why: 'The check finds the mistake and answers, but nothing stops the code there. It goes on, so the change that was refused still happens. After that, the second answer fails.',
  fix: 'Write return in front of the answer that refuses.',
  example: "if (password.length < 8) return res.status(400).json({ message: 'Too short' })\nawait addUser(name, password)",
};

export function onceRules({ src, taint, hit, project }) {
  const { functionOf } = createStates({ src, taint });
  const text = src.text;
  if (!/\bres(?:p|ponse)?\b/i.test(text) || project.hasPackage('restify')) return {};

  // { res, next } for a function that answers requests: (req, res), (req, res, next) and (err, req, res, next)
  function rolesOf(fn) {
    const names = fn.params.map((p) => (p.type === 'Identifier' ? p.name : p.type === 'AssignmentPattern' ? p.left.name ?? '' : ''));
    const at = names.findIndex((n, i) => i > 0 && RESPONSE.test(n) && (REQUEST.test(names[i - 1]) || fn.params[i - 1].type === 'ObjectPattern'));
    if (at < 1 || at > 2) return null;
    return { res: names[at], next: names[at + 1] || null };
  }
  const isRes = (node, roles) => node?.type === 'Identifier' && node.name === roles.res;
  // res in res.status(404).json(…)
  function rootOf(call) {
    let n = unwrap(call.callee);
    while (n?.type === 'MemberExpression' || n?.type === 'CallExpression') n = unwrap(n.type === 'CallExpression' ? n.callee : n.object);
    return n;
  }
  const answersItself = new Map();
  // A function of this file that always answers: fail(res, 'Not found')
  function isAnswerer(call) {
    if (unwrap(call.callee).type !== 'Identifier') return false;
    const fn = functionOf(call.callee);
    if (!fn || fn.async) return false;
    if (!answersItself.has(fn)) {
      answersItself.set(fn, false);
      const res = fn.params.find((p) => p.type === 'Identifier' && RESPONSE.test(p.name));
      if (res && !REQUEST.test(fn.params[0]?.name ?? '')) answersItself.set(fn, fn.body.type === 'BlockStatement' ? flow(fn.body.body, { res: res.name, next: null }).said === 'yes' : answerIn(fn.body, { res: res.name, next: null }).said === 'yes');
    }
    return answersItself.get(fn);
  }

  // What one piece of code without branches does: { said, node, passes }. "passes": somebody else may answer.
  function answerIn(expression, roles) {
    let said = 'no';
    let node = null;
    let passes = false;
    let later = 'no';
    const raise = (to, n) => { if (rank[to] > rank[said]) { said = to; node = n; } };
    const visit = (n, isSure) => {
      if (!n || typeof n.type !== 'string' || isFunction(n)) return;
      if (n.type === 'ConditionalExpression') {
        const [a, b] = [answerIn(n.consequent, roles), answerIn(n.alternate, roles)];
        passes ||= a.passes || b.passes;
        if (a.said === 'yes' && b.said === 'yes') raise(isSure ? 'yes' : 'maybe', a.node);
        else if (a.said !== 'no' || b.said !== 'no') raise('maybe', a.node ?? b.node);
        return visit(n.test, isSure);
      }
      if (n.type === 'LogicalExpression') {
        visit(n.left, isSure);
        return visit(n.right, false);
      }
      if (n.type === 'NewExpression' && n.arguments.some((a) => isFunction(unwrap(a)) && ofFunction(unwrap(a), roles).says)) passes = true; // new Promise((done) => …)
      if (n.type === 'CallExpression') {
        const name = calleeName(n) ?? '';
        const root = rootOf(n);
        if (isRes(root, roles)) {
          if (ANSWERS.test(name)) raise(isSure ? 'yes' : 'maybe', n);
          else if (BEGINS.test(name) || name === 'on' || name === 'once') passes = true;
        } else if (roles.next && root?.type === 'Identifier' && root.name === roles.next) passes = true;
        else if (n.arguments.some((a) => isRes(unwrap(a), roles) || (roles.next && unwrap(a)?.type === 'Identifier' && unwrap(a).name === roles.next))) {
          if (isAnswerer(n)) raise(isSure ? 'yes' : 'maybe', n);
          else passes = true;
        }
        for (const a of n.arguments) {
          const fn = unwrap(a);
          if (!isFunction(fn)) { visit(a, isSure); continue; }
          const inside = ofFunction(fn, roles);
          // "return" only leaves the small function. The loop goes on, and so does the code behind it.
          if (EACH.test(name)) { if (inside.any) raise('maybe', inside.node); }
          else if (inside.says) {
            passes = true;
            if (AFTER.test(name) && inside.all && isSure) { later = 'yes'; raise('yes', inside.node); }
          }
        }
        return visit(n.callee, isSure);
      }
      for (const key of Object.keys(n)) {
        if (key === 'parent' || key === 'loc' || key === 'range') continue;
        const v = n[key];
        if (Array.isArray(v)) v.forEach((x) => visit(x, isSure));
        else if (v && typeof v.type === 'string') visit(v, isSure);
      }
    };
    visit(expression, true);
    // Handed on in another way: const answer = res, { res }, Object.assign(res, …)
    if (!passes) {
      walk(expression, (n) => {
        if (n.type === 'Identifier' && (n.name === roles.res || n.name === roles.next)) {
          const p = n.parent;
          const isName = (p.type === 'MemberExpression' && p.property === n && !p.computed) || (p.type === 'Property' && p.key === n && p.value !== n);
          const isUse = (p.type === 'MemberExpression' && p.object === n) || (p.type === 'CallExpression' && (p.callee === n || p.arguments.includes(n)));
          if (!isName && !isUse) passes = true;
        }
        return !passes;
      });
    }
    return { said, node, passes, later };
  }

  // Sums up a function inside of this one, such as the one behind .then()
  function ofFunction(fn, roles) {
    if (fn.params.some((p) => p.type === 'Identifier' && p.name === roles.res)) return { any: false, node: null, says: false, all: false };
    if (fn.body.type !== 'BlockStatement') {
      const a = answerIn(fn.body, roles);
      return { any: a.said !== 'no', node: a.node, says: a.said !== 'no' || a.passes, all: a.said === 'yes' };
    }
    const f = flow(fn.body.body, roles);
    return { any: f.any, node: f.firstAnswer, says: f.any || f.passes, all: f.all && f.any };
  }

  // Goes through statements one after the other.
  // open: the code behind them can run. said: whether an answer was sent on the ways that lead there. all: every way through them ends with an answer or goes on elsewhere.
  function flow(statements, roles, found) {
    let said = 'no';
    let node = null;
    let any = false;
    let passes = false;
    let all = false;
    let firstAnswer = null;
    let silent = null; // Where somebody leaves without an answer
    let handedOn = false; // Whether the request may already be handed on when the code goes on: if (ok) next();
    for (const s of statements) {
      const r = one(s, roles, found);
      if (found && said !== 'no' && r.any && r.all && r.isAnswer) found.twice(node, r.firstAnswer ?? r.node);
      if (r.silent && said === 'no' && !all) silent ??= r.silent;
      // if (done) return: whoever is still here has not been answered.
      if (said === 'maybe' && r.leavesSilently) { said = 'no'; node = null; }
      any ||= r.any;
      passes ||= r.passes;
      handedOn ||= Boolean(r.handedOn);
      firstAnswer ??= r.firstAnswer;
      if (rank[r.said] > rank[said]) { said = r.said; node = r.node; }
      if (r.all || said === 'yes') all = true;
      if (!r.open) return { open: false, said: 'no', node, any, passes, all: all && !silent, silent, firstAnswer, broke: r.broke, brokeAt: r.brokeAt };
    }
    return { open: true, said, node, any, passes, handedOn, all: said === 'yes' && !silent, silent, firstAnswer };
  }

  const NOTHING = { open: true, said: 'no', node: null, any: false, passes: false, all: false, silent: null, firstAnswer: null };
  function one(s, roles, found) {
    if (!s) return NOTHING;
    switch (s.type) {
      case 'ExpressionStatement':
      case 'VariableDeclaration': {
        const a = s.type === 'ExpressionStatement' ? answerIn(s.expression, roles) : s.declarations.map((d) => answerIn(d.init, roles)).reduce((x, y) => (rank[y.said] > rank[x.said] ? { ...y, passes: x.passes || y.passes } : { ...x, passes: x.passes || y.passes }));
        const isSure = a.said === 'yes';
        return { ...NOTHING, said: a.said, node: a.node, firstAnswer: a.node, any: a.said !== 'no', passes: a.passes, handedOn: a.passes, all: isSure || a.passes, isAnswer: isSure && a.later === 'no' };
      }
      case 'ReturnStatement': {
        const a = answerIn(s.argument, roles);
        const isSilent = a.said === 'no' && !a.passes;
        return { ...NOTHING, open: false, node: a.node, firstAnswer: a.node, any: a.said !== 'no', passes: a.passes, all: !isSilent, isAnswer: a.said === 'yes', silent: isSilent ? s : null, leavesSilently: isSilent };
      }
      case 'ThrowStatement':
        return { ...NOTHING, open: false, all: true, passes: true };
      case 'BreakStatement':
      case 'ContinueStatement':
        return { ...NOTHING, open: false, broke: true };
      case 'BlockStatement':
        return withLeaving(flow(s.body, roles, found));
      case 'IfStatement': {
        if (/headersSent|writableEnded|\.finished\b/.test(src.getText(s.test))) return { ...NOTHING, passes: true, handedOn: true, all: true };
        const a = one(s.consequent, roles, found);
        const b = s.alternate ? one(s.alternate, roles, found) : NOTHING;
        return join([a, b], !s.alternate && a.any ? s : null);
      }
      case 'TryStatement': {
        const a = withLeaving(flow(s.block.body, roles, found));
        const b = s.handler ? withLeaving(flow(s.handler.body.body, roles, found)) : { ...NOTHING, open: false, all: true };
        const c = s.finalizer ? withLeaving(flow(s.finalizer.body, roles)) : null;
        if (c && (c.any || c.passes)) return { ...NOTHING, any: true, passes: true, handedOn: true, all: true };
        const r = join([a, b], null);
        if (s.handler && b.open && b.said === 'no' && !b.passes && a.any) r.quiet = s.handler;
        return r;
      }
      case 'SwitchStatement': {
        const parts = s.cases.map((c) => withLeaving(flow(c.consequent, roles, found)));
        // An empty case, and one without "break", runs on into the next one.
        const ends = parts.filter((p, i) => s.cases[i].consequent.length);
        if (!s.cases.some((c) => !c.test)) ends.push(NOTHING);
        const r = join(ends.map((p) => (p.broke ? { ...p, open: true, said: p.node ? 'yes' : 'no' } : p)), null);
        return { ...r, isAnswer: false };
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
      case 'WhileStatement':
      case 'DoWhileStatement': {
        const r = one(s.body, roles, found);
        // for (const i of items) if (i.id === id) res.json(i)
        const goesOn = r.said !== 'no' || (r.broke && r.node);
        return { ...NOTHING, said: goesOn ? 'maybe' : 'no', node: goesOn ? r.node ?? r.firstAnswer : null, any: r.any, passes: r.passes, handedOn: r.passes, firstAnswer: r.firstAnswer };
      }
      case 'LabeledStatement':
        return one(s.body, roles, found);
      default:
        return NOTHING;
    }
  }
  const withLeaving = (r) => ({ ...r, isAnswer: r.all && r.any && !r.silent, leavesSilently: Boolean(r.silent) });

  function join(parts, lonely) {
    const open = parts.filter((p) => p.open);
    const levels = new Set(open.map((p) => p.said));
    const answered = open.find((p) => p.said !== 'no');
    return {
      open: open.length > 0,
      said: levels.size > 1 ? 'maybe' : [...levels][0] ?? 'no',
      node: answered?.node ?? parts.find((p) => p.node)?.node ?? null,
      any: parts.some((p) => p.any),
      passes: parts.some((p) => p.passes),
      handedOn: open.some((p) => p.handedOn),
      all: parts.every((p) => p.all),
      isAnswer: parts.every((p) => p.isAnswer),
      silent: parts.find((p) => p.silent)?.silent ?? null,
      leavesSilently: parts.some((p) => p.leavesSilently),
      firstAnswer: parts.find((p) => p.firstAnswer)?.firstAnswer ?? null,
      broke: parts.some((p) => p.broke),
      quiet: parts.find((p) => p.quiet)?.quiet ?? null,
      lonely,
    };
  }

  // ---- What is reported

  const told = new Set();
  const lineOf = (n) => n?.loc.start.line;
  function twice(first, second) {
    // A bare res.end() after another answer does no harm.
    if (!first || !second || told.has(first) || calleeName(second) === 'end') return;
    told.add(first);
    const [a, b] = [lineOf(first), lineOf(second)];
    // res.status(400).json({ message: 'Too short' }), and then the account is made all the same
    const between = src.text.slice(first.range[1], second.range[0]);
    const goesOn = a !== b && /\.\s*(?:status|sendStatus)\s*\(\s*4\d\d\b/.test(src.getText(first)) ? DOES_IT.exec(between) : null;
    if (goesOn) return void hit('answered-twice', first, 'confirmed', `It says no here, but the code goes on to ${shorten(goesOn[0].replace(/\s*\($/, ''), 40)}() and answers once more in line ${b}`, undefined, REFUSED);
    hit('answered-twice', first, 'confirmed', a === b ? 'Two answers stand in this line' : `Nothing stops the code here, so it answers once more in line ${b}`);
  }

  // Functions inside of a handler, such as (err, rows) => { … }, are read one by one with the "res" from around them.
  function checkTwice(fn, roles) {
    if (/\bheadersSent\b/.test(src.getText(fn))) return;
    const found = { twice };
    if (fn.body.type === 'BlockStatement') flow(fn.body.body, roles, found);
    walk(fn.body, (n) => {
      if (!isFunction(n) || n === fn) return true;
      if (n.params.some((p) => p.type === 'Identifier' && p.name === roles.res)) return false;
      if (n.body.type === 'BlockStatement') flow(n.body.body, roles, found);
      return true;
    });
  }

  // A step or a handler that is really used: app.use(log), app.get('/', show), http.createServer(answer)
  function usedAs(fn) {
    const direct = fn.parent?.type === 'CallExpression' && fn.parent.arguments.includes(fn) ? fn.parent : null;
    const isServer = (call) => (/^(?:get|post|put|patch|delete|del|all|use|route)$/.test(calleeName(call) ?? '') && unwrap(call.callee).type === 'MemberExpression' && /^(?:\w*(?:app|router|server|api|routes?)\w*|\w+\.route\(.*)$/is.test(src.getText(unwrap(call.callee).object).slice(0, 80))) || calleeName(call) === 'createServer';
    if (direct) return isServer(direct) ? direct : null;
    const id = fn.type === 'FunctionDeclaration' ? fn.id : fn.parent?.type === 'VariableDeclarator' ? fn.parent.id : null;
    const v = id?.type === 'Identifier' ? taint.findVariable(id) : null;
    for (const r of v?.references ?? []) {
      const p = r.identifier.parent;
      if (p.type === 'CallExpression' && p.arguments.includes(r.identifier) && isServer(p)) return p;
      if (p.type === 'CallExpression' && p.callee === r.identifier) return null; // It is called by hand, too.
    }
    return null;
  }

  function checkHanging(fn, roles) {
    if (fn.generator || fn.body.type !== 'BlockStatement') return;
    const code = src.getText(fn);
    if (/\.pipe\(|\bpipeline\(|\bupgrade\b|\bEventEmitter\b/.test(code)) return;
    const call = usedAs(fn);
    if (!call && !isHandedOut(fn, code, roles)) return;
    // const send = () => res.json(…): somebody may call it later.
    let isHidden = false;
    walk(fn.body, (n) => {
      if (isFunction(n) && !/^(?:CallExpression|NewExpression)$/.test(n.parent.type) && new RegExp(`\\b${roles.res}\\b`).test(src.getText(n))) isHidden = true;
      return !isHidden;
    });
    if (isHidden) return;
    const r = flow(fn.body.body, roles);
    if (r.all && !r.silent) return;
    const isStep = roles.next && !r.any && !r.passes;
    const sure = call ? 'confirmed' : 'likely';
    if (!r.any && !r.passes) {
      if (call && (isStep || calleeName(call) !== 'use')) hit('request-hangs', fn, sure, isStep ? 'It neither answers nor calls next(), so every request stops here' : 'It never answers', undefined, { severity: 'high' });
      return;
    }
    if (r.silent) return void hit('request-hangs', r.silent, sure, /\.\s*(?:status|set|header|cookie|type)\s*\(/.test(src.getText(r.silent)) ? `${shorten(src.getText(r.silent), 60)} only prepares an answer. Nothing sends it` : 'The function ends here without an answer');
    if (!r.open || r.handedOn) return;
    // Which part goes on in silence: the last one that only answers sometimes
    const last = [...fn.body.body].reverse().map((s) => one(s, roles)).find((x) => x.any || x.passes);
    if (!last || last.passes && !last.any) return;
    if (last.quiet) hit('request-hangs', last.quiet, sure, 'After an error, nobody answers');
    else if (last.lonely) hit('request-hangs', last.lonely, sure, `When "${shorten(src.getText(last.lonely.test), 40)}" is not the case, nobody answers`);
  }
  // exports.show = (req, res) => …: only when the function does nothing but answer.
  function isHandedOut(fn, code, roles) {
    const p = fn.parent;
    const isExported = (p.type === 'AssignmentExpression' && /^(?:module\.)?exports\./.test(src.getText(p.left))) || (p.type === 'VariableDeclarator' && p.parent.parent?.type === 'ExportNamedDeclaration') || p.type === 'ExportNamedDeclaration'
      || (fn.id ?? (p.type === 'VariableDeclarator' ? p.id : null))?.name && new RegExp(`(?:module\\.exports\\s*=\\s*|export\\s*)\\{[^}]*\\b${(fn.id ?? p.id).name}\\b`).test(text);
    if (!isExported || fn.params.length > 3) return false;
    let gives = false;
    walk(fn.body, (n) => {
      if (isFunction(n)) return false;
      if (n.type === 'ReturnStatement' && n.argument && answerIn(n.argument, roles).said === 'no' && !answerIn(n.argument, roles).passes && !new RegExp(`^${roles.res}\\b`).test(src.getText(n.argument))) gives = true;
      return !gives;
    });
    return !gives && new RegExp(`\\b${roles.res}\\s*\\.\\s*(?:status|json|send|render|redirect)`).test(code);
  }

  function check(fn) {
    const roles = rolesOf(fn);
    if (!roles) return;
    checkTwice(fn, roles);
    checkHanging(fn, roles);
  }
  return { 'FunctionDeclaration': check, 'FunctionExpression': check, 'ArrowFunctionExpression': check };
}
