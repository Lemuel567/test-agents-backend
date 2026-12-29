// PHP pages that send visitors without a login away, but run on to their end: what they show is still sent, and what they change is still changed.
import { entryOf, functionName, isVariable, lineOf, methodName, partsIn, walkPhp } from './php-tree.js';
import { PREPARES, RUNS, textAt, textOf } from './php-queries.js';
import { lastSet, valueOf } from './php-values.js';
import { neverComesBack } from './php-unset.js';

export const PERSON = /user|usr|log_?in|logged|admin|auth|uid|mail|role|account|member|customer|client|student|teacher|staff|employee|patient|doctor|seller|(?:^|_)id$|^name$/i;
export const NO_PERSON = /err|msg|message|success|fail|flash|notice|alert|attempt|tries|captcha|token|redirect|return|lang|cart|order|time|count|old|post|page/i;
const SAYS_IN = /^(?:(?:is|check|has)_?)?(?:user|admin|customer|student)?_?(?:logged_?in|signed_?in|log_?in|auth\w*|admin|session)$/i;
const GOES = /^(?:redirect|abort|go_?to|show_?error|send_?json|respond|fail)/i;
const OTHER_WAY = { in: 'out', out: 'in' };

const BY_SCRIPT = {
  title: 'Protected PHP pages are sent before a script leads people away',
  why: 'The script only runs in the browser, after the server has sent the whole page. Whoever switches scripts off, or looks at what was sent, sees everything without logging in. Changes that the page makes are made in any case.',
  fix: 'Send people away with header(), and write exit; behind it.',
  example: "if (!isset($_SESSION['user_id'])) {\n    header('Location: login.php');\n    exit;\n}",
};

export function checkPhpExits({ info, facts, world }, hit) {
  for (const t of facts.tests) {
    if (t.node.kind !== 'if') continue;
    const says = meaning(t.test, t);
    const away = says === 'out' ? t.node.body : says === 'in' ? t.node.alternate : null;
    if (!away || away.kind === 'if') continue; // elseif asks something else
    const list = away.kind === 'block' ? away.children : [away];
    const how = sending(list, t);
    if (!how || stops(list)) continue;
    const isOnPage = t.scope === facts.page;
    const loader = isOnPage ? world.loadersOf(info).find((l) => l.isPage) : null;
    const next = whatComes(behind(t.scope.node, t.node), t);
    if (next?.isOver || (isOnPage && !loader && !next)) continue;
    const to = how.to ? `to "${how.to}"` : 'away';
    const rest = !isOnPage ? `but the page that calls ${t.scope.name ? `${t.scope.name}()` : 'this'} runs on`
      : next ? `but the page runs on${next.change ? `, and line ${next.change} still changes something` : ''}` : `but "${loader.info.file.name}" and other pages that load this file run on`;
    hit('redirect-without-exit', how.line, isOnPage && (loader || next.isData || next.change) ? 'confirmed' : 'likely', `Visitors without a login are sent ${to}${how.by ? ` by ${how.by}()` : ''}, ${rest}`, how.isScript ? BY_SCRIPT : {});
  }

  // 'in': the answer yes means that somebody is logged in, 'out': that nobody is, null: it is about something else.
  function meaning(node, at, depth = 0) {
    switch (node?.kind) {
      case 'silent': return meaning(node.expr, at, depth);
      case 'unary': return node.type === '!' ? OTHER_WAY[meaning(node.what, at, depth)] ?? null : null;
      case 'isset': return (node.variables ?? []).some(isLogin) ? 'in' : null;
      case 'empty': return isLogin(node.expression) ? 'out' : null;
      case 'offsetlookup': return isLogin(node) ? 'in' : null;
      case 'variable': {
        // $user = $_SESSION['user'] ?? null; if (!$user) { … }
        const last = depth < 2 && typeof node.name === 'string' ? lastSet(at.scope, node.name, at) : null;
        if (last?.how !== 'set' || !last.node) return null;
        const own = last.node.kind === 'bin' && last.node.type === '??' ? last.node.left : last.node.kind === 'retif' && last.node.trueExpr ? last.node.trueExpr : last.node;
        return own.kind === 'offsetlookup' || own.kind === 'isset' ? meaning(own, at, depth + 1) : null;
      }
      case 'call': {
        const name = functionName(node) ?? methodName(node);
        if (/^(?:strlen|trim|count|intval)$/.test(name ?? '')) return meaning(node.arguments?.[0], at, depth);
        return name && SAYS_IN.test(name) ? 'in' : null;
      }
      case 'bin': {
        const type = node.type.toLowerCase();
        if (/^(?:&&|and|\|\||or)$/.test(type)) {
          const both = [meaning(node.left, at, depth), meaning(node.right, at, depth)];
          if (both.includes('in') && both.includes('out')) return null;
          // if (nobody && …) only sends some of them away.
          return /^(?:\|\||or)$/.test(type) ? (both.includes('out') ? 'out' : both[0] === both[1] ? both[0] : null) : both.includes('in') ? 'in' : both[0] === both[1] ? both[0] : null;
        }
        if (type === '??') return meaning(node.left, at, depth);
        if (!/^[!=]==?$/.test(type)) return null;
        const isFixed = (n) => /^(?:string|number|boolean|nullkeyword)$/.test(n.kind);
        const [asked, value] = isFixed(node.left) ? [node.right, node.left] : [node.left, node.right];
        const is = meaning(asked, at, depth);
        if (!is || (asked.kind !== 'offsetlookup' && !isFixed(value))) return null;
        const isNothing = value.kind === 'nullkeyword' || (value.kind === 'boolean' && !value.value) || (value.kind === 'number' && !Number(value.value)) || (value.kind === 'string' && /^0?$/.test(value.value));
        return (type[0] === '=') === isNothing ? OTHER_WAY[is] : is;
      }
      default: return null;
    }
  }

  // header('Location: login.php'), echo "<script>window.location = 'login.php'</script>", or a function of the app that does it
  function sending(list, at) {
    for (const s of list) {
      if (s.kind === 'inline' && isScript(s.value)) return { line: lineOf(s), isScript: true, to: placeIn(s.value) };
      const node = s.kind === 'echo' ? null : s.kind === 'expressionstatement' ? s.expression : null;
      if (s.kind === 'echo' || node?.kind === 'print') {
        const text = (node ? [node.expression] : s.expressions ?? []).map((x) => textOf(valueOf(x), at.scope, at) ?? '').join('');
        if (isScript(text)) return { line: lineOf(s), isScript: true, to: placeIn(text) };
        continue;
      }
      if (node?.kind !== 'call') continue;
      const name = functionName(node);
      const text = node.arguments?.[0] ? textOf(valueOf(node.arguments[0]), at.scope, at) : null;
      if (name === 'header') {
        const to = /^\s*location\s*:\s*(\S*)/i.exec(text ?? '');
        if (to) return { line: lineOf(s), to: shown(to[1]) };
        continue;
      }
      const own = name ? world.functionNamed(name) : null;
      if (own?.sendsHead && !own.ends && /redirect|go_?to|location/i.test(name)) return { line: lineOf(s), to: text && shown(text), by: own.name };
    }
    return null;
  }

  function stops(list) {
    return neverComesBack({ body: { children: list } }) || list.some((s) => {
      if (/^(?:return|continue|break|goto|throw)$/.test(s.kind)) return true;
      const call = s.kind === 'expressionstatement' && s.expression?.kind === 'call' ? s.expression : null;
      const name = call && (functionName(call) ?? methodName(call));
      if (!name || name === 'header') return false;
      const own = [...world.functionsNamed(name), ...world.methodsNamed(name)];
      return own.length ? own.some((fn) => fn.ends) : GOES.test(name);
    });
  }

  // What the page does afterwards: { change: line, isData }, { isOver } when it ends at once, or null when nothing is left.
  function whatComes(list, at) {
    let out = null;
    for (const s of list) {
      if (/^(?:function|class|interface|trait|enum|usegroup|constantstatement)$/.test(s.kind)) continue;
      if (/^(?:return|throw)$/.test(s.kind) || (s.kind === 'expressionstatement' && s.expression?.kind === 'exit')) return out ?? { isOver: true };
      if (s.kind === 'inline') {
        if (wordsIn(s.value).length > 2 || /<(?:form|table|input|img|video|iframe)\b/i.test(s.value)) out ??= {};
        continue;
      }
      walkPhp(s, (n) => {
        if (/^(?:function|closure|class|arrowfunc)$/.test(n.kind)) return false;
        if (n.kind === 'echo' || n.kind === 'print' || n.kind === 'inline') { if (n.kind !== 'inline' || wordsIn(n.value).length > 2) out ??= {}; }
        if (/^(?:include|require)$/.test(n.kind) || (n.kind === 'offsetlookup' && isVariable(n.what) && /^_(?:POST|FILES)$/.test(n.what.name))) out ??= {};
        if (n.kind !== 'call') return true;
        const name = functionName(n) ?? methodName(n) ?? '';
        if (/^(?:unlink|move_uploaded_file|file_put_contents|mail)$/.test(name)) { out ??= {}; out.change ??= lineOf(n); }
        if (!RUNS.test(name) && !PREPARES.test(name)) return true;
        out ??= {};
        out.isData = true;
        const call = facts.calls.find((c) => c.node === n);
        const query = call ? textAt(call)?.text : null;
        if (/^\s*(?:insert|update|delete|replace)\b/i.test(query ?? '')) out.change ??= lineOf(n);
        return true;
      });
    }
    return out;
  }
}

// $_SESSION['user_id'], $_SESSION['user']['role'], $_COOKIE['user']
function isLogin(node) {
  let own = node;
  while (own?.kind === 'offsetlookup' && own.what?.kind === 'offsetlookup') own = own.what;
  if (own?.kind !== 'offsetlookup' || !isVariable(own.what) || !/^_(?:SESSION|COOKIE)$/.test(own.what.name)) return false;
  const key = entryOf(own);
  return key !== null && PERSON.test(key) && !NO_PERSON.test(key);
}

// What a reader sees of some HTML
const wordsIn = (html) => html.split(/<(?:script|style)\b[^]*?<\/(?:script|style)>|<[^>]*>/i).join(' ').trim();

const isScript = (text) => /<script\b[^]*\b(?:location|window\.open)\b|http-equiv\s*=\s*\\?["']?refresh/i.test(text ?? '');
const placeIn = (text) => shown(/(?:location(?:\.href|\.replace)?\s*(?:=|\()|open\(|url=)\s*\\?["']?([\w./?=&:-]+)/i.exec(text)?.[1]);
const shown = (text) => { const own = (text ?? '').replace(/\u0000/g, '…').trim(); return own && own.length < 60 && /\w/.test(own) ? own : null; };

// The statements that run after this one, also those behind the brackets around it
function behind(root, target) {
  const find = (n) => {
    if (n === target) return [];
    for (const part of partsIn(n)) {
      const inner = find(part);
      if (!inner) continue;
      const at = Array.isArray(n.children) ? n.children.indexOf(part) : -1;
      return at < 0 ? inner : [...inner, ...n.children.slice(at + 1)];
    }
    return null;
  };
  return find(root) ?? [];
}
