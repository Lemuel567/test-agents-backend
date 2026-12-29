// Reliability flaws the standard rules do not cover.
import { untoldFields } from '../web/autofill.js';
import { ancestor, calleeName, enclosingFunction, insideTry, isFunction, pathOf, receiverOf, shorten, staticString, unwrap, walk } from './ast.js';

const QUERY = /^(prisma)$/;
const TIDY = /^(close|dismiss|destroy|end|quit|disconnect|release|cancel|abort|unlink|rm|rmdir|cleanup|cleanUp|stop|kill|dispose|terminate|pause)$/;

export function bugRules({ src, taint, hit, side, file, asyncExports }) {
  const { importOf, findVariable, taintOf } = taint;

  // The async function a call runs, when it is written in this project.
  function asyncTarget(call) {
    const c = unwrap(call.callee);
    if (c.type !== 'Identifier') return null;
    const def = findVariable(c)?.defs[0];
    if (!def) return null;
    if (def.type === 'FunctionName') return def.node.async && !def.node.generator ? def.node : null;
    if (def.type === 'Variable') {
      const init = unwrap(def.node.init);
      return isFunction(init) && init.async ? init : null;
    }
    const from = importOf(c);
    return from && asyncExports?.(file.path, from.module, from.name) ? { external: true } : null;
  }

  function handlesOwnErrors(fn) {
    if (fn.external) return false;
    const body = fn.body?.body;
    return Array.isArray(body) && body.some((s) => s.type === 'TryStatement' && s.handler);
  }

  function checkTwins(body) {
    const seen = new Map();
    for (const s of body) {
      const fn = s.type === 'ExportNamedDeclaration' ? s.declaration : s;
      if (fn?.type !== 'FunctionDeclaration' || !fn.id) continue;
      if (seen.has(fn.id.name)) hit('duplicate-keys', fn, 'confirmed', `The function "${fn.id.name}" is written twice, so the first one is never used`);
      seen.set(fn.id.name, true);
    }
  }

  return {
    'Program'(node) {
      checkTwins(node.body);
    },
    // 'Hello ${name}' in normal quotes, where "name" is a value that exists here.
    'Literal'(node) {
      if (typeof node.value !== 'string' || node.value.includes('`') || !node.value.includes('${')) return;
      if (/^replace(?:All)?$/.test(node.parent.type === 'CallExpression' ? calleeName(node.parent) ?? '' : '')) return; // It puts a place for a value into a text.
      const names = [...node.value.matchAll(/\$\{\s*([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
      for (let scope = src.getScope(node); scope; scope = scope.upper) {
        if (names.some((n) => scope.set.get(n)?.defs.length)) return void hit('literal-placeholder', node, 'confirmed');
      }
    },
    'CatchClause'(node) {
      if (node.body.body.length || src.getCommentsInside(node.body).length) return;
      const tried = node.parent.block.body;
      if (tried.length === 1 && /JSON\.parse|localStorage|sessionStorage|URL\(|unlink|close\(|decodeURI/.test(src.getText(tried[0]))) return;
      hit('swallowed-error', node, 'confirmed');
    },
    'CallExpression'(node) {
      const name = calleeName(node);
      const on = receiverOf(node);
      if (name === 'catch' && on && node.arguments.length === 1) {
        const fn = unwrap(node.arguments[0]);
        // Nothing useful can be done when tidying up fails.
        const isTidying = on.type === 'CallExpression' && TIDY.test(calleeName(on) ?? '');
        if (!isTidying && isFunction(fn) && fn.body.type === 'BlockStatement' && !fn.body.body.length && !src.getCommentsInside(fn.body).length) hit('swallowed-error', node, 'confirmed');
      }
      if (name === 'forEach' && on && isFunction(unwrap(node.arguments[0])) && unwrap(node.arguments[0]).async) hit('foreach-async', node, 'confirmed');
      if (name === 'parse' && on?.type === 'Identifier' && on.name === 'JSON' && !insideTry(node)) checkParse(node);
      if (name === 'json' && on) checkStatus(node, on);
      if (/^(setInterval|addEventListener|subscribe)$/.test(name ?? '')) checkCleanup(node, name);
    },
    'ExpressionStatement'(node) {
      const e = unwrap(node.expression);
      if (e.type !== 'CallExpression') return;
      const name = calleeName(e);
      const path = pathOf(e.callee) ?? [];
      const fn = enclosingFunction(node);
      if (name === 'then' && !endsInCatch(e)) {
        if (e.arguments.length < 2 && !insideTry(node) && !/web-vitals/.test(src.getText(e))) hit('promise-no-catch', node, 'confirmed');
        return;
      }
      if (QUERY.test(path[0]) && path.length === 3) {
        hit('missing-await', node, 'confirmed', `${path.join('.')}() does nothing until it is awaited`);
        return;
      }
      if (!fn?.async) return;
      if (name === 'save' && path.length === 2 && !e.arguments.length && side !== 'browser' && !/^(ctx|canvas|context)$/i.test(path[0])) {
        hit('missing-await', node, 'likely', `${path[0]}.save() is not awaited`);
        return;
      }
      const target = asyncTarget(e);
      if (target && !handlesOwnErrors(target)) hit('missing-await', node, 'likely', `${shorten(src.getText(e.callee), 40)}() is not awaited`);
    },
  };

  function endsInCatch(call) {
    let n = call;
    while (n?.type === 'CallExpression') {
      if (calleeName(n) === 'catch') return true;
      n = receiverOf(n);
    }
    return false;
  }

  // Whether JSON.stringify() wrote the text, a few lines up: let text = JSON.stringify(x); text = text.replace(…)
  function writtenHere(node) {
    const writes = node.type === 'Identifier' ? findVariable(node)?.references.filter((r) => r.writeExpr).map((r) => r.writeExpr) : [node];
    return Boolean(writes?.some((w) => /^JSON\.stringify\(/.test(src.getText(w))));
  }

  function checkParse(node) {
    const arg = unwrap(node.arguments[0]);
    if (!arg) return;
    let origin = arg;
    if (arg.type === 'Identifier') origin = unwrap(findVariable(arg)?.defs[0]?.node?.init) ?? arg;
    const code = src.getText(origin);
    const stored = /(localStorage|sessionStorage)\.getItem|AsyncStorage/.test(code);
    const fromVisitor = side !== 'browser' && !writtenHere(arg) && taintOf(arg);
    if (stored) hit('unsafe-json-parse', node, 'confirmed', 'Reads saved data that may be damaged');
    else if (fromVisitor) hit('unsafe-json-parse', node, 'likely', `${fromVisitor.from} may not be valid JSON`);
  }

  // response.json() on the answer of fetch() when nothing looks at response.ok.
  function checkStatus(node, on) {
    if (on.type !== 'Identifier') return;
    const v = findVariable(on);
    const def = v?.defs[0];
    let isFetch = false;
    let area = enclosingFunction(node);
    if (def?.type === 'Variable') isFetch = /^await\s+(window\.)?fetch\s*\(/.test(def.node.init ? src.getText(def.node.init) : '');
    else if (def?.type === 'Parameter') {
      const then = def.node.parent;
      isFetch = calleeName(then) === 'then' && /^(window\.)?fetch\s*\(/.test(src.getText(receiverOf(then) ?? then)) && calleeName(receiverOf(then)) === 'fetch';
      area = def.node;
    }
    if (!isFetch || !area) return;
    if (v.references.some((r) => /^(ok|status)$/.test(r.identifier.parent.type === 'MemberExpression' ? (r.identifier.parent.property.name ?? '') : ''))) return;
    if (v.references.some((r) => r.identifier.parent.type === 'CallExpression' && r.identifier.parent.arguments.includes(r.identifier))) return;
    if (def.type === 'Variable' && def.node.id.type !== 'Identifier') return;
    hit('fetch-no-status-check', node, 'confirmed');
  }

  // Timers and listeners started by a React effect that never stops them.
  function checkCleanup(node, name) {
    const effect = ancestor(node, (n) => isFunction(n) && /^use(Layout)?Effect$/.test(calleeName(n.parent) ?? '') && n.parent.arguments[0] === n);
    if (!effect || effect.body.type !== 'BlockStatement') return;
    let cleans = false;
    walk(effect.body, (n) => {
      if (n !== effect.body && isFunction(n)) return false;
      if (n.type === 'ReturnStatement' && n.argument) cleans = true;
      return !cleans;
    });
    if (cleans) return;
    const options = unwrap(node.arguments[2]);
    if (name === 'addEventListener' && options && /once|signal/.test(src.getText(options))) return;
    hit('effect-no-cleanup', node, 'confirmed', `${name} is started in the effect`);
  }
}

// Missing and unstable keys on React lists.
export function reactRules({ src, hit, taint }) {
  function returned(fn) {
    if (fn.body.type !== 'BlockStatement') return [unwrap(fn.body)];
    const out = [];
    walk(fn.body, (n) => {
      if (isFunction(n)) return false;
      if (n.type === 'ReturnStatement' && n.argument) out.push(unwrap(n.argument));
      return true;
    });
    return out;
  }
  const elements = (node) => {
    if (node?.type === 'ConditionalExpression') return [...elements(unwrap(node.consequent)), ...elements(unwrap(node.alternate))];
    if (node?.type === 'LogicalExpression') return elements(unwrap(node.right));
    return node?.type === 'JSXElement' || node?.type === 'JSXFragment' ? [node] : [];
  };
  return {
    'CallExpression[callee.property.name="map"]'(node) {
      const fn = unwrap(node.arguments[0]);
      if (!isFunction(fn) || calleeName(node.parent) === 'toArray') return;
      const position = fn.params[1]?.type === 'Identifier' ? fn.params[1].name : null;
      for (const el of returned(fn).flatMap(elements)) {
        if (el.type === 'JSXFragment') {
          hit('missing-key', el, 'confirmed', 'Use <Fragment key={…}> instead of <>');
          continue;
        }
        const attributes = el.openingElement.attributes;
        const key = attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'key');
        if (!key) {
          if (!attributes.some((a) => a.type === 'JSXSpreadAttribute')) hit('missing-key', el, 'confirmed');
        } else if (position && key.value?.expression && new RegExp(`^(${position}|\`[^$]*\\$\\{${position}\\}\`|String\\(${position}\\)|${position}\\.toString\\(\\)|['"][^'"]*['"] ?\\+ ?${position})$`).test(src.getText(key.value.expression))) {
          const list = unwrap(node.callee.object);
          const fixed = list.type === 'ArrayExpression' || taint.isFixed(list) || /^(Array|\[)/.test(src.getText(list));
          if (!fixed) hit('index-key', key, 'confirmed');
        }
      }
    },
  };
}

// Form fields without a label. The standard rules only look at labels without a field.
export function labelRules({ src, hit, text, file }) {
  const attribute = (el, name) => el.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);
  // Names imported from well-known icon packages.
  const iconPackages = new Map();
  for (const m of text.matchAll(/import\s*\{([^{}]*)\}\s*from\s*['"](?:lucide-react|react-icons\/\w+|@heroicons\/[\w/]+|@tabler\/icons-react|react-feather|phosphor-react|@phosphor-icons\/react)['"]/g)) {
    for (const part of m[1].split(',')) iconPackages.set(part.trim().split(/\s+as\s+/).at(-1), true);
  }
  // Fields of well-known packages hand autoComplete on to the real field. So do the ones that shadcn/ui puts into an app.
  const handsOn = new Set();
  for (const m of text.matchAll(/\bimport\s+(?:(\w+)|\{([^{}]{0,3000})\})\s*from\s*['"]([^'"\n]{1,200})['"]/g)) {
    if (/^(?:\.|[~#]|@\/)/.test(m[3]) && !/components\/ui\//.test(m[3])) continue;
    for (const part of (m[1] ?? m[2]).split(',')) if (/^(?:Input|TextField|Field|InputText|TextInput|Form)$/.test(part.trim())) handsOn.add(part.trim());
  }
  // Pictures of framer-motion, and of Next.js, which takes over the text of alt
  const nextImage = /\bimport\s+(\w+)\s+from\s*['"]next\/(?:legacy\/)?image['"]/.exec(text)?.[1];
  const isPicture = (tag) => /^(?:motion|m|animated)\.img$/.test(tag) || (Boolean(nextImage) && tag === nextImage);
  const forms = new Map();
  const collect = (node) => {
    const tag = src.getText(node.name);
    if (tag !== 'input' && !handsOn.has(tag) && !(tag === 'Form.Control' && handsOn.has('Form'))) return;
    const names = ['name', 'id', 'placeholder'].map((n) => staticString(attribute(node, n)?.value)).filter(Boolean);
    const value = attribute(node, 'value')?.value?.expression;
    if (value) names.push(src.getText(value));
    for (const a of node.attributes) {
      if (a.type !== 'JSXSpreadAttribute') continue;
      const registered = /^(?:\w+\.)?register\(\s*['"`]([\w.]+)/.exec(src.getText(a.argument))?.[1]; // react-hook-form
      if (!registered) return;
      names.push(registered);
    }
    if (attribute(node, 'readOnly') || attribute(node, 'disabled') || attribute(node, 'role')) return;
    const form = ancestor(node, (n) => n.type === 'JSXElement' && /^(?:form|Form)$/.test(src.getText(n.openingElement.name)), isFunction) ?? ancestor(node, isFunction) ?? src.ast;
    (forms.get(form) ?? forms.set(form, []).get(form)).push({ type: staticString(attribute(node, 'type')?.value) ?? '', names, isTold: Boolean(attribute(node, 'autoComplete')), at: node });
  };
  return {
    'Program:exit'() {
      for (const [form, fields] of forms) {
        const said = src.getText(form).slice(0, 6000).replace(/\s+/g, ' ');
        for (const { at, word } of untoldFields(fields, file.path, said)) hit('no-autofill', at, 'likely', `It needs autoComplete="${word}"`);
      }
    },
    'JSXOpeningElement'(node) {
      const tag = node.name.name;
      collect(node);
      if (isPicture(src.getText(node.name)) && !node.attributes.some((a) => a.type === 'JSXSpreadAttribute') && !attribute(node, 'alt') && !attribute(node, 'aria-label') && staticString(attribute(node, 'aria-hidden')?.value) !== 'true') hit('image-no-alt', node, 'confirmed');
      if (!/^(input|select|textarea)$/.test(tag ?? '')) return;
      if (node.attributes.some((a) => a.type === 'JSXSpreadAttribute')) return;
      const type = staticString(attribute(node, 'type')?.value) ?? '';
      if (/^(hidden|submit|button|reset|image)$/.test(type)) return;
      if (attribute(node, 'aria-label') || attribute(node, 'aria-labelledby') || attribute(node, 'title')) return;
      const id = attribute(node, 'id')?.value;
      if (id) {
        const code = src.getText(id).replace(/^\{|\}$/g, '');
        const plain = staticString(id);
        const wanted = plain !== null ? [`htmlFor="${plain}"`, `htmlFor='${plain}'`, `htmlFor={"${plain}"}`, `htmlFor={'${plain}'}`] : [`htmlFor={${code}}`];
        if (wanted.some((w) => text.includes(w))) return;
      }
      if (ancestor(node, (n) => n.type === 'JSXElement' && /label|field|control/i.test(src.getText(n.openingElement.name)), isFunction)) return;
      const placeholder = staticString(attribute(node, 'placeholder')?.value);
      hit('input-no-label', node, 'confirmed', placeholder ? `Only has the hint "${shorten(placeholder, 40)}"` : undefined);
    },
    // Buttons and links that hold only an icon.
    'JSXElement'(node) {
      const open = node.openingElement;
      if (!/^(button|a)$/.test(open.name.name ?? '')) return;
      if (open.attributes.some((a) => a.type === 'JSXSpreadAttribute' || /^(aria-label|aria-labelledby|title|dangerouslySetInnerHTML|children)$/.test(a.name?.name ?? ''))) return;
      if (!onlyIcons(node)) return;
      hit('control-no-name', node, 'confirmed', `This ${open.name.name === 'a' ? 'link' : 'button'} only shows an icon`);
    },
  };

  function onlyIcons(node) {
    const children = node.children.filter((c) => !(c.type === 'JSXText' && !c.value.trim()) && !(c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression'));
    return children.length > 0 && children.every(isIcon);
  }

  // {open ? <X /> : <Menu />}, {open && <X />}
  function showsIcon(node) {
    const n = unwrap(node);
    if (n?.type === 'ConditionalExpression') {
      const sides = [n.consequent, n.alternate].map(unwrap).filter((s) => !(s.type === 'Literal' && !s.value));
      return sides.length > 0 && sides.every(showsIcon);
    }
    if (n?.type === 'LogicalExpression' && n.operator === '&&') return showsIcon(n.right);
    return n?.type === 'JSXElement' || n?.type === 'JSXFragment' ? isIcon(n) : false;
  }

  function isIcon(child) {
    if (child.type === 'JSXExpressionContainer') return showsIcon(child.expression);
    if (child.type === 'JSXFragment') return onlyIcons(child);
    if (child.type !== 'JSXElement') return false;
    const name = src.getText(child.openingElement.name);
    if (/<title|sr-only|visually-hidden|aria-label=/i.test(src.getText(child))) return false;
    if (name === 'svg') return true;
    if (name === 'i') return !child.children.some((c) => c.type !== 'JSXText' || c.value.trim());
    if (/Icon$|^Icon/.test(name) || /^(Fa|Md|Io|Bi|Ai|Fi|Hi|Bs|Ri|Tb|Lu|Gi|Ci|Cg)[A-Z]\w+$/.test(name)) return child.openingElement.selfClosing;
    // A frame around the icon, without any words
    if (/^(?:(?:motion|m)\.)?(?:span|div)$/.test(name)) return onlyIcons(child) && !child.openingElement.attributes.some((a) => a.type === 'JSXSpreadAttribute' || /^(?:title|dangerouslySetInnerHTML|children)$/.test(a.name?.name ?? ''));
    const from = child.openingElement.name.type === 'JSXIdentifier' ? iconPackages.get(name) : null;
    return Boolean(from) && child.openingElement.selfClosing;
  }
}
