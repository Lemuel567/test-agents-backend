// Follows values through one file: which variables hold something a visitor can choose, and which text never changes.
import { createAnswers } from './answers.js';
import { calleeName, codeOf, enclosingFunction, functionName, isFunction, keyName, pathOf, propName, receiverOf, staticString, unwrap } from './ast.js';
import { createCallFinder } from './calls.js';
import { limitsLength } from './limits.js';
import { isVisitorsType } from './request-types.js';
import { createSigns, isEnough } from './signs.js';

const REQUEST = /^_?(req|request|Request)$/;
const REQUEST_TYPE = /^(Request|NextRequest|FastifyRequest|NextApiRequest|IncomingMessage|HttpRequest|ExpressRequest|AuthRequest|AuthenticatedRequest|RequestWithUser)$/;
const PARTS = { __proto__: null, body: 'body', rawBody: 'body', query: 'query', params: 'params', cookies: 'cookie', signedCookies: null, headers: 'header', url: 'url', originalUrl: 'url', nextUrl: 'url', path: 'url', hostname: 'header' };
const LAMBDA = { __proto__: null, body: 'body', queryStringParameters: 'query', multiValueQueryStringParameters: 'query', pathParameters: 'params', headers: 'header', rawQueryString: 'query', rawPath: 'url' };
const NEST = { __proto__: null, Body: 'body', Query: 'query', Param: 'params', Headers: 'header' };
const READERS = { __proto__: null, json: 'body', formData: 'body', text: 'body', get: 'header', header: 'header', param: 'params', query: 'query', queries: 'query', parseBody: 'body' };

const TO_SAFE = /^(Number|parseInt|parseFloat|BigInt|Boolean|Symbol|isNaN|isFinite|ObjectId|hash|hashSync|compare|compareSync|verify|sign|randomUUID|randomBytes|createHash|digest|includes|startsWith|endsWith|indexOf|lastIndexOf|test|has|every|some|localeCompare|getTime|charCodeAt|codePointAt|toFixed)$/;
const CLEANERS = /escape|saniti[sz]e|purify|encodeuri|htmlentities|stripTags|validator|slugify|^xss$|^esc$|^clean|^h$|nl2br/i;
const VALIDATORS = /^(parse|parseAsync|safeParse|safeParseAsync|validate|validateAsync|validateSync|cast|validated|valid|matchedData|pick|create|assert|is|decode)$/;
const DECODES = /^(?:decodeURIComponent|decodeURI|unescape|atob)$/; // These can bring back what was taken out before.
const PASS_THROUGH = /^(String|entries|values|keys|from|fromEntries|assign|join|resolve|normalize|format|concat|stringify|structuredClone|cloneDeep|merge|extend|all)$/;
// Something that compares a request with a schema before the code behind it runs.
export const SCHEMA = /valid|schema|celebrate|\bjoi\b|\bzod\b|\byup\b|\bajv\b|\b(?:check|body|param|query)\(\s*['"[]/i;
const SCHEMA_CALL = /\b[\w.]*(?:valid|schema)\w*(?:\.\w+)?\(\s*(?:\w+,\s*)?(?:req|request|ctx\.request)\.(?:body|query|params)\b|\.(?:parse|safeParse|parseAsync|safeParseAsync)\(\s*(?:req|request)\.(?:body|query|params)\b|validationResult\(/i;
const AI_TOOLS = /['"](?:ai|genkit|fastmcp|llamaindex|langchain|@ai-sdk|@openai\/agents|@modelcontextprotocol|@langchain|@anthropic-ai|@mastra|@llamaindex)(?:[/-][\w./-]+)?['"]/;
const WRAPS = /async|catch|wrap|try|handler/i;
const ASKS = /(?:includes|has|test|indexOf|isNaN|isInteger|isMongoId|isUUID|is(?:Valid|Safe|Allowed|Trusted|Known|Same(?:Site|Origin|Host)|Local|Relative|Internal)\w*|isInt|isAlphanumeric|isNumeric|hasOwn|match|exec)\(\s*([A-Za-z_.]+,\s*)?/g;
// full.startsWith(folder), path.relative(folder, full), name.includes('..'), part === '..', /\.\./.test(name)
const KEPT_INSIDE = /\.startsWith\((?!\s*['"`][^'"`]{0,2}['"`]\s*\))|\.indexOf\((?!\s*['"`][^'"`]{0,2}['"`]\s*[,)])[^()]*\)\s*[!=]==?\s*0|path\.relative\(|realpath|(?:\b(?:includes|indexOf|startsWith|search|match|has|test|exec)\(\s*|[!=]==?\s*)['"`/][^'"`\n]{0,12}\.\.|['"`]\.\.[\\/]*['"`]\s*[!=]==?|\/[^/\n]{0,30}\\\.(?:\\\.|\{2)[^\n]{0,30}\/[a-z]*\.(?:test|exec)\(/;
// url.startsWith('https://…'), new URL(url).hostname === HOST, ALLOWED.includes(hostname), isPrivate(host)
const KEPT_AMONG_KNOWN = /\.startsWith\(|\.indexOf\((?!\s*['"`][^'"`]{0,8}['"`]\s*[,)])[^()]*\)\s*[!=]==?\s*0|isSafe|is(?:Same(?:Site|Origin|Host)|Local|Relative|Internal)\w*\(|isValidUrl|allowed|whitelist|allowlist|\b(?:hostname|host|origin)\b\)?\s*(?:[!=]==?|\??\.(?:endsWith|match|includes)\()|[!=]==?\s*[^;\n&|]{0,80}\.(?:hostname|host|origin)\b|\b\w*(?:includes|has|test|exec|isIP|lookup|resolve\w*|allow\w*|block\w*|den(?:y|ied)|safe|valid\w*|check\w*|private\w*|local\w*|assert\w*|verify\w*|ensure\w*)\([^()\n]{0,80}\b(?:hostname|host|origin)\b/i;
const MOST_STEPS = 1_500_000; // for one file. A large file that people wrote needs less than 100,000.
const ADDS = /^(push|unshift|add|append|set|enqueue)$/;
const LISTS = /^(map|forEach|filter|flatMap|find|findIndex|some|every|sort)$/;

// given: what functions in this file receive from other files. checked: functions that only run after a schema. See handover.js.
// answers: what functions of other files give back. See answers.js.
// graphql: { numbers }, the arguments that can only be a number, or null when the app does not answer GraphQL questions.
export function createTaint(sourceCode, { side, project, path = '', given, checked, answers, hasSchemas = false, graphql = null }) {
  let steps = 0;
  let cache = new Map();
  let found = new Map(); // The input in calls and in values that were handed over. Without it, f(g(h(x))) is looked at again and again.
  let active = new Set();
  let supposed = null; // What variables hold while an answer is worked out
  const make = (kind, from, clean = '') => ({ kind, from, clean });
  const cleaned = (t, what) => (t ? { ...t, clean: `${t.clean} ${what}` } : null);

  function findVariable(id) {
    let scope = sourceCode.getScope(id);
    while (scope) {
      const v = scope.set.get(id.name);
      if (v) return v;
      scope = scope.upper;
    }
    return null;
  }

  // Module and name behind an identifier or member, from import and require().
  function importOf(node) {
    const n = unwrap(node);
    if (n?.type === 'CallExpression' && n.callee.name === 'require') {
      const m = staticString(n.arguments[0]);
      return m ? { module: m.replace(/^node:/, ''), name: '*' } : null;
    }
    if (n?.type === 'MemberExpression') {
      const base = importOf(n.object);
      const p = propName(n);
      if (!base || !p) return null;
      if (base.name === '*' || base.name === 'default') return { module: p === 'promises' ? `${base.module}/promises` : base.module, name: p === 'promises' ? '*' : p };
      return { module: base.module, name: `${base.name}.${p}` };
    }
    if (n?.type !== 'Identifier') return null;
    const def = findVariable(n)?.defs[0];
    if (!def) return null;
    if (def.type === 'ImportBinding') {
      const module = String(def.parent.source?.value ?? def.node.moduleReference?.expression?.value ?? '').replace(/^node:/, '');
      const s = def.node;
      return { module, name: s.type === 'ImportSpecifier' ? (s.imported.name ?? s.imported.value) : s.type === 'ImportDefaultSpecifier' ? 'default' : '*' };
    }
    if (def.type !== 'Variable' || !def.node.init) return null;
    let init = unwrap(def.node.init);
    if (init.type === 'AwaitExpression') init = init.argument;
    if (init.type === 'ImportExpression') return { module: (staticString(init.source) ?? '').replace(/^node:/, ''), name: '*' };
    if (init.type === 'CallExpression' && /promisify/.test(calleeName(init) ?? '')) return importOf(init.arguments[0]);
    if (init.type !== 'CallExpression' && init.type !== 'MemberExpression') return null;
    if (init.type === 'CallExpression' && init.callee.name !== 'require') return null;
    const base = importOf(init);
    if (!base || def.node.id.type === 'Identifier') return base;
    const prop = def.node.id.type === 'ObjectPattern' && def.node.id.properties.find((p) => p.type === 'Property' && (p.value === def.name || p.value.left === def.name));
    return prop ? { module: base.module, name: keyName(prop) } : null;
  }

  function isParameter(id) {
    const v = findVariable(id);
    return !v || v.defs.some((d) => d.type === 'Parameter');
  }

  function typeName(id) {
    const t = id.typeAnnotation?.typeAnnotation;
    return t?.type === 'TSTypeReference' ? (t.typeName.name ?? t.typeName.right?.name) : null;
  }

  function isRequest(node) {
    const n = unwrap(node);
    if (n?.type !== 'Identifier') return false;
    const v = findVariable(n);
    const def = v?.defs[0];
    if (!REQUEST.test(n.name)) return def?.type === 'Parameter' && REQUEST_TYPE.test(typeName(def.name) ?? '');
    if (!v) return n.name !== 'Request';
    if (!requests.has(v)) requests.set(v, v.defs.some((d) => d.type === 'Parameter' && isVisitors(d.name)));
    return requests.get(v);
  }

  // (request: SavedRequest) and (request: string) are no visitor's request, unless the type says so.
  const requests = new Map();
  function isVisitors(id) {
    if (/^TS(?:String|Number|Boolean|Null|Void)Keyword$/.test(id.typeAnnotation?.typeAnnotation?.type ?? '')) return false;
    const type = typeName(id);
    return !type || REQUEST_TYPE.test(type) || isVisitorsType(project, type) !== false;
  }

  // Names in: module.exports = NAME, module.exports = wrap(NAME), export default NAME
  let mains = null;
  const isMain = (name) => (mains ??= new Set([...sourceCode.text.matchAll(/(?:module\.exports\s*=|export\s+default)\s+(?:([\w$]+)\()?([\w$]+)?/g)].flatMap((m) => [m[1], m[2]]))).has(name);

  // The names under which other files know a function.
  function namesOf(fn) {
    let holder = fn;
    while (holder.parent?.type === 'CallExpression' && holder.parent.arguments.includes(holder) && WRAPS.test(calleeName(holder.parent) ?? '')) holder = holder.parent; // asyncHandler(async () => {})
    const p = holder.parent;
    const name = functionName({ id: fn.id, parent: p });
    const isDefault = p?.type === 'ExportDefaultDeclaration' || (p?.type === 'AssignmentExpression' && pathOf(p.left)?.join('.') === 'module.exports')
      || (name && isMain(name));
    return [name, isDefault && 'default'].filter(Boolean);
  }

  // Every place in this file that uses a function by its name.
  function usesOf(fn) {
    const p = fn.parent;
    const owner = fn.id ?? (p?.type === 'VariableDeclarator' && p.id.type === 'Identifier' ? p.id : null);
    if (!owner) return [];
    const own = fn.type === 'FunctionExpression' && fn.id ? null : findVariable(p?.type === 'VariableDeclarator' ? p.id : { ...owner, parent: p });
    return ((own ?? variableNamed(fn, owner.name))?.references ?? []).slice(0, 40).map((r) => r.identifier);
  }

  // Whether a schema looks at the request before this function does: in the route, or in its first lines.
  const behindSchema = new Map();
  function isBehindSchema(request) {
    const fn = hasSchemas ? findVariable(request)?.defs.find((d) => d.type === 'Parameter')?.node : null;
    if (!fn) return false;
    if (!behindSchema.has(fn)) {
      const inRoute = [fn, ...usesOf(fn)].some((use) => {
        let node = use;
        for (let p = use.parent; p?.type === 'CallExpression' || p?.type === 'ArrayExpression'; node = p, p = p.parent) {
          if (p.type === 'CallExpression' && !/^(get|post|put|patch|delete|all|use)$/.test(calleeName(p) ?? '')) continue;
          const own = node;
          if ((p.arguments ?? p.elements).some((a) => a && a !== own && SCHEMA.test(sourceCode.getText(a).slice(0, 2000)))) return true;
        }
        return false;
      });
      behindSchema.set(fn, inRoute || namesOf(fn).some((n) => checked?.has(n)) || SCHEMA_CALL.test(codeOf(sourceCode, fn)));
    }
    return behindSchema.get(fn);
  }
  const requestPart = (request, name, text) => make(PARTS[name], text, /^(body|query|params)$/.test(PARTS[name]) && isBehindSchema(request) ? 'nosql mass' : '');

  function fromFileUpload(parts) {
    return (parts[0] === 'file' || parts[0] === 'files') && (parts.includes('originalname') || parts.at(-1) === 'name');
  }

  // Values that come straight from a visitor.
  function sourceOf(node) {
    const parts = pathOf(node);
    if (!parts) return null;
    const text = parts.join('.');
    const [root, first, second] = parts;
    let base = unwrap(node);
    while (base.type === 'MemberExpression') base = unwrap(base.object);
    if (base.type !== 'Identifier') return null;
    if (side !== 'browser') {
      if (isRequest(base) && first) {
        if (PARTS[first]) return requestPart(base, first, text);
        if (fromFileUpload(parts.slice(1))) return make('file', text);
        return null;
      }
      if (/^(ctx|context|c)$/.test(root) && first && isParameter(base)) {
        if (first === 'request' && PARTS[second]) return make(PARTS[second], text);
        if ((first === 'query' || first === 'params') && parts.length > 1) return make(PARTS[first], text);
      }
      if (root === 'event' && LAMBDA[first] && isParameter(base)) return make(LAMBDA[first], text);
    }
    if (side !== 'server') {
      const at = root === 'window' || root === 'document' || root === 'self' ? parts.slice(1) : parts;
      if (at[0] === 'location' && /^(hash|search|href|pathname)$/.test(at[1] ?? '') && (at !== parts || !findVariable(base)?.defs.length)) return make('address', text);
      if (root === 'document' && /^(URL|documentURI|referrer)$/.test(first ?? '')) return make('address', text);
      if (root === 'window' && first === 'name') return make('address', text);
    }
    return null;
  }

  function sourceCall(call) {
    const name = calleeName(call);
    const on = receiverOf(call);
    if (side !== 'browser' && on && READERS[name]) {
      if (isRequest(on)) return make(READERS[name], `${sourceCode.getText(on)}.${name}()`);
      const p = pathOf(on);
      if (p?.length === 2 && p[0] === 'c' && p[1] === 'req') return make(READERS[name], `c.req.${name}()`);
    }
    if (!on && /^(useSearchParams|useParams)$/.test(name ?? '')) return make('address', `${name}()`);
    return null;
  }

  // (parent, args, context) => …: what someone asks for in GraphQL arrives in the second place.
  function isResolver(fn) {
    if (side === 'browser' || !graphql || !isFunction(fn) || fn.params.length < 2) return false;
    const [first, second] = fn.params;
    const isParent = first.type === 'Identifier' && /^_+$|^_?(parent|parentValue|root|rootValue|obj|source)$/.test(first.name);
    const isArguments = second.type === 'Identifier' ? /^_?args$|^_?(input|arguments)$/.test(second.name) : second.type === 'ObjectPattern';
    const isHandedOver = fn.parent?.type === 'CallExpression' && /^(get|post|put|patch|delete|use|all|on|map|forEach|filter|reduce|then|from|some|every|find)$/.test(calleeName(fn.parent) ?? '');
    return isArguments && (isParent || (second.name === 'args' && first.type === 'ObjectPattern')) && !isHandedOver && fn.parent?.type !== 'NewExpression';
  }

  // What an AI model fills in when it uses a tool of the app: tool({ execute: async ({ city }) => … }), server.tool('weather', shape, async ({ city }) => …).
  const hasTools = side !== 'browser' && AI_TOOLS.test(sourceCode.text);
  function toolOf(fn) {
    if (!hasTools || !isFunction(fn)) return null;
    const p = fn.parent;
    const call = p?.type === 'Property' && /^(execute|func|handler|invoke|run|function|callback)$/.test(keyName(p) ?? '') ? p.parent.parent : p?.type === 'CallExpression' && p.arguments.includes(fn) ? p : null;
    const name = call?.type === 'NewExpression' ? call.callee.name : call?.type === 'CallExpression' ? calleeName(call) : null;
    return /^(?:(?:dynamic|create|define|function|register|add|beta|betaZod)?tool|dynamicStructuredTool|structuredTool)$/i.test(name ?? '') ? call : null;
  }
  // z.number() and z.enum([…]) leave the model no room for text of its own.
  const isLimited = (call, key) => new RegExp(`\\b${key}\\s*:\\s*z\\s*\\.\\s*(?:coerce\\s*\\.\\s*)?(?:number|int|boolean|enum|literal|date|nativeEnum|uuid)\\b`).test(sourceCode.getText(call));

  function toolInput(node) {
    const def = node?.type === 'Identifier' ? findVariable(node)?.defs[0] : null;
    return def?.type === 'Parameter' && paramOf(def) === 0 ? toolOf(def.node) : null;
  }

  function isAnswerArguments(node) {
    const def = node?.type === 'Identifier' ? findVariable(node)?.defs[0] : null;
    return def?.type === 'Parameter' && paramOf(def) === 1 && isResolver(def.node);
  }

  function ofParameter(def) {
    const fn = def.node;
    const id = def.name;
    const index = fn.params.findIndex((p) => p.range[0] <= id.range[0] && p.range[1] >= id.range[1]);
    const param = fn.params[index];
    if (!param) return null;
    const decorators = param.decorators ?? param.parameter?.decorators ?? [];
    for (const d of decorators) {
      const kind = NEST[calleeName(d.expression) ?? ''];
      if (kind) return make(kind, id.name);
    }
    const pattern = param.type === 'AssignmentPattern' ? param.left : param;
    // GraphQL only lets through values of the promised type, so an object can not hide in a text.
    if (index === 1 && isResolver(fn)) {
      const key = pattern.type === 'ObjectPattern' ? keyName(pattern.properties.find((p) => p.type === 'Property' && p.range[0] <= id.range[0] && p.range[1] >= id.range[1])) : null;
      return graphql.numbers.has(key) ? null : make('query', key ? `args.${key}` : id.name, 'nosql mass');
    }
    const tool = index === 0 ? toolOf(fn) : null;
    if (tool) {
      const key = pattern.type === 'ObjectPattern' ? keyName(pattern.properties.find((p) => p.type === 'Property' && p.range[0] <= id.range[0] && p.range[1] >= id.range[1])) : null;
      return key && isLimited(tool, key) ? null : { ...make('tool', key ?? id.name, 'nosql mass'), by: 'the AI model' };
    }
    if (pattern.type === 'ObjectPattern') {
      const prop = pattern.properties.find((p) => p.type === 'Property' && p.range[0] <= id.range[0] && p.range[1] >= id.range[1]);
      const key = keyName(prop);
      const next = fn.params[index + 1]?.name ?? '';
      if (side !== 'browser' && index === 0 && PARTS[key] && /^(_?res|response|reply|h|_|next)$/.test(next)) return make(PARTS[key], id.name);
      if (side !== 'browser' && (key === 'params' || key === 'searchParams') && /(^|\/)(app|pages)\//.test(path)) return make(key === 'params' ? 'params' : 'query', id.name);
    }
    const p = fn.parent;
    if (p?.type === 'CallExpression' && p.arguments.includes(fn)) {
      const name = calleeName(p);
      const on = receiverOf(p);
      const event = staticString(p.arguments[0]);
      if (name === 'on' && side !== 'browser' && index === 0 && /^(socket|client|ws|conn|connection)$/i.test(pathOf(on)?.at(-1) ?? '') && event && !/^(connect|connection|disconnect|disconnecting|error|close|open|end|pong|ping)$/.test(event)) return make('message', id.name);
      if (/^(?:on|once|addListener)$/.test(name ?? '') && event === 'data' && index === 0 && side !== 'browser' && isRequest(on)) return make('body', `${on.name}.on('data')`);
      if (on && index === 0 && (LISTS.test(name ?? '') || name === 'then')) return taintOf(on);
      if (on && name === 'reduce' && index === 1) return taintOf(on);
    }
    const arrived = arrivesAt(def);
    if (!arrived || pattern.type === 'Identifier') return arrived?.whole ?? null;
    const key = pattern.type === 'ObjectPattern' ? keyName(pattern.properties.find((q) => q.type === 'Property' && q.range[0] <= id.range[0] && q.range[1] >= id.range[1])) : null;
    if (!key) return null;
    return arrived.props?.[key] ?? (arrived.whole ? { ...arrived.whole, from: extend(arrived.whole.from, key) } : null);
  }

  const paramOf = (def) => def.node.params.findIndex((p) => p.range[0] <= def.name.range[0] && p.range[1] >= def.name.range[1]);

  // What calls hand to a parameter, in this file and in others: { whole, props }.
  let arrivals = new Map();
  let arriving = new Set();
  function arrivesAt(def) {
    const id = def.name;
    if (arrivals.has(id)) return arrivals.get(id);
    if (arriving.has(id)) return null;
    arriving.add(id);
    const index = paramOf(def);
    let result = null;
    for (const use of usesOf(def.node)) {
      const arg = use.parent?.type === 'CallExpression' && use.parent.callee === use ? use.parent.arguments[index] : null;
      result = arg ? handover(arg) : null;
      if (result) break;
    }
    if (!result && given) result = namesOf(def.node).map((name) => given.get(name)?.[index]).find((g) => g?.whole || g?.props) ?? null;
    arriving.delete(id);
    arrivals.set(id, result);
    return result;
  }

  // The input in a value, with the checks it went through in this function.
  function open(value) {
    const t = taintOf(value);
    if (!t) return null;
    const key = `open ${value.range[0]} ${value.range[1]}`;
    if (!found.has(key)) found.set(key, openOf(value, t));
    return found.get(key);
  }
  function openOf(value, t) {
    if (isChecked(value)) return null;
    const flags = ['nosql', 'path', 'url'].filter((what) => isChecked(value, what));
    const words = [...flags, ...signs.goneIn(value, taintOf), ...(isShort(value) ? ['short'] : [])];
    return words.length ? cleaned(t, words.join(' ')) : t;
  }

  // A text that was cut, or whose length was looked at in this function
  const isShort = (value) => {
    const fn = enclosingFunction(value);
    return limitsLength(fn ? codeOf(sourceCode, fn) : sourceCode.getText(value));
  };

  // Works something out as if variables held these values, and forgets it again.
  function suppose(values, work) {
    const before = { cache, found, active, arrivals, arriving, written, supposed };
    [cache, found, active, arrivals, arriving, written, supposed] = [new Map(), new Map(), new Set(), new Map(), new Set(), new Map(), values];
    try {
      return work();
    } finally {
      ({ cache, found, active, arrivals, arriving, written, supposed } = before);
    }
  }
  const answerOf = createAnswers({ src: sourceCode, suppose, open });
  const finder = createCallFinder({ taint: { importOf, findVariable }, file: { path }, project });
  const signs = createSigns({ findVariable, isFixed, ownFunction: finder.ownFunction });

  // What a value can no longer hold, here and where it came from. See signs.js.
  const wordsOf = (node) => {
    const t = taintOf(node);
    return new Set([...(t?.clean.split(' ') ?? []), ...signs.goneIn(node, t ? taintOf : undefined)]);
  };
  // Whether a value was cleaned well enough for a use: 'path', 'page', 'command' or 'query'. before is the fixed text in front of it.
  const isClean = (node, use, before) => isEnough(wordsOf(node), use, before);

  // new URL(address).pathname never holds "..", because the rules for addresses take it out.
  function isAddress(node) {
    const n = unwrap(node);
    if (n?.type === 'Identifier') return isAddress(findVariable(n)?.defs[0]?.node?.init ?? null);
    return (n?.type === 'NewExpression' && n.callee.name === 'URL') || propName(n) === 'nextUrl';
  }

  // What a function of the app gives back for the values in this call. Undefined when it is not a function of the app.
  function ofAnswer(call, part = null) {
    const fn = finder.ownFunction(call.callee);
    const isInside = fn && supposed && [...supposed.keys()].some((v) => v.defs[0].node.range[0] < fn.range[0] && v.defs[0].node.range[1] > fn.range[1]);
    const to = fn || !answers ? null : finder.targetOf(call.callee);
    if (!fn && !(to?.module && finder.isInApp(to.module))) return undefined;
    const whole = fn ? answerOf(fn, isInside ? supposed : null) : answers(to.module, to.name);
    if (whole === undefined) return undefined;
    if (part !== null && whole && !whole.parts) return undefined;
    const about = part === null ? whole : whole?.parts[part];
    if (about?.own) return about.own;
    for (const { index, key, clean } of about?.by ?? []) {
      const arg = call.arguments[index];
      const arrived = arg && !call.arguments.slice(0, index + 1).some((a) => a.type === 'SpreadElement') ? handover(arg) : null;
      const t = key ? arrived?.props?.[key] ?? (arrived?.whole ? { ...arrived.whole, from: extend(arrived.whole.from, key) } : null) : arrived?.whole ?? Object.values(arrived?.props ?? {})[0];
      if (t) return clean ? cleaned(t, clean) : t;
    }
    return null;
  }

  // What a call hands over in one place: { whole } for one value, { props } for an object that is written out.
  function handover(node) {
    const n = unwrap(node);
    if (!n || n.type === 'SpreadElement' || isFunction(n)) return null;
    if (n.type === 'ObjectExpression' && n.properties.length && n.properties.every((p) => p.type === 'Property' && keyName(p))) {
      const found = n.properties.map((p) => [keyName(p), open(p.value)]).filter(([, t]) => t);
      return found.length ? { props: Object.fromEntries(found) } : null;
    }
    const t = open(n);
    return t ? { whole: t } : null;
  }

  // What is known about one named part of a value. Undefined when its parts are not known one by one.
  function partOf(node, key) {
    let n = unwrap(node);
    if (n?.type === 'AwaitExpression') n = unwrap(n.argument);
    if (n?.type === 'CallExpression') return ofAnswer(n, key);
    const def = n?.type === 'Identifier' ? findVariable(n)?.defs[0] : null;
    if (def?.type === 'Parameter') {
      const param = def.node.params[paramOf(def)];
      const arrived = (param?.left ?? param) === def.name ? arrivesAt(def) : null;
      return arrived?.props && !arrived.whole ? arrived.props[key] ?? null : undefined;
    }
    let init = def?.type === 'Variable' && def.node.id.type === 'Identifier' ? unwrap(def.node.init) : null;
    if (init?.type === 'AwaitExpression') init = unwrap(init.argument);
    if (init?.type === 'CallExpression') return ofAnswer(init, key);
    if (init?.type !== 'ObjectExpression') return undefined;
    const prop = init.properties.find((p) => p.type === 'Property' && keyName(p) === key);
    return (prop ? taintOf(prop.value) : firstOf(init.properties.filter((p) => p.type === 'SpreadElement'))) ?? writtenTo(findVariable(n), key);
  }

  function variableNamed(fn, name) {
    let scope = sourceCode.getScope(fn)?.upper;
    while (scope) {
      const v = scope.set.get(name);
      if (v) return v;
      scope = scope.upper;
    }
    return null;
  }

  // A name that was never declared, as older code often has it: what the same function put in it last.
  let loose = null;
  function ofLooseName(id) {
    if (!loose) {
      loose = new Map();
      for (const r of sourceCode.scopeManager.globalScope?.through ?? []) if (r.isWrite() && r.writeExpr) loose.set(r.identifier.name, [...(loose.get(r.identifier.name) ?? []), r]);
    }
    const last = loose.get(id.name)?.filter((r) => r.identifier.range[0] < id.range[0] && enclosingFunction(r.identifier) === enclosingFunction(id)).at(-1);
    if (!last || active.has(last)) return null;
    active.add(last);
    const result = taintOf(last.writeExpr);
    active.delete(last);
    return result;
  }

  function ofVariable(v) {
    if (supposed?.has(v)) return supposed.get(v);
    if (cache.has(v)) return cache.get(v);
    if (active.has(v)) return null;
    active.add(v);
    let result = null;
    for (const def of v.defs) {
      if (def.type === 'Parameter') result = ofParameter(def);
      else if (def.type === 'Variable') {
        const declaration = def.node.parent;
        const loop = declaration?.parent;
        if (def.node.init) {
          result = taintOf(def.node.init);
          if (def.node.id.type === 'ObjectPattern') {
            const prop = def.node.id.properties.find((p) => p.type === 'Property' && p.range[0] <= def.name.range[0] && p.range[1] >= def.name.range[1]);
            const key = keyName(prop);
            const init = unwrap(def.node.init);
            const part = key ? partOf(init, key) : undefined;
            if (key && isRequest(init)) result = side !== 'browser' && PARTS[key] ? requestPart(init, key, `${init.name}.${key}`) : null;
            else if (part !== undefined) result = part;
            else if (result && key) result = { ...result, from: extend(result.from, key), clean: key === 'pathname' && isAddress(init) ? `${result.clean} path` : result.clean };
          }
        } else if ((loop?.type === 'ForOfStatement' || loop?.type === 'ForInStatement') && loop.left === declaration) {
          result = loop.await && side !== 'browser' && isRequest(loop.right) ? make('body', `the body of ${unwrap(loop.right).name}`) : taintOf(loop.right);
        }
      }
      if (result) break;
    }
    if (!result) {
      for (const ref of v.references) {
        if (!ref.isWrite() || ref.init || !ref.writeExpr) continue;
        result = taintOf(ref.writeExpr);
        if (result) break;
      }
    }
    result ??= addedTo(v);
    active.delete(v);
    cache.set(v, result);
    return result;
  }

  // What this line adds to a list or an object: list.push(value), options.name = value
  function putInto(id) {
    const part = id.parent;
    if (part?.type !== 'MemberExpression' || part.object !== id) return [];
    const use = part.parent;
    if (use.type === 'CallExpression' && use.callee === part) return ADDS.test(propName(part) ?? '') ? use.arguments.map((a) => (a.type === 'SpreadElement' ? a.argument : a)) : [];
    return use.type === 'AssignmentExpression' && use.left === part ? [use.right] : [];
  }

  // list.push(value), names.add(value). Not for lists that all visitors share: what one of them puts there does not come out where it went in.
  function addedTo(v) {
    if (v.defs[0]?.type !== 'Variable' || /^(?:global|module)$/.test(v.scope.type)) return null;
    for (const { identifier: id } of v.references) {
      const call = id.parent?.type === 'MemberExpression' && id.parent.object === id && ADDS.test(propName(id.parent) ?? '') ? id.parent.parent : null;
      const t = call?.type === 'CallExpression' && call.callee === id.parent ? firstOf(call.arguments.slice(/^(?:set|append)$/.test(propName(id.parent)) && call.arguments.length > 1 ? 1 : 0)) : null;
      if (t) return t;
    }
    return null;
  }

  // options.name = value
  let written = new Map(); // variable → Map(key → input)
  function writtenTo(v, key) {
    if (!written.has(v)) written.set(v, new Map());
    const known = written.get(v);
    if (known.has(key)) return known.get(key);
    known.set(key, null); // options.name = options.name || value
    for (const { identifier: id } of v.references) {
      const part = id.parent;
      if (part?.type !== 'MemberExpression' || part.object !== id || propName(part) !== key || part.parent.type !== 'AssignmentExpression' || part.parent.left !== part) continue;
      const t = part.parent.right === part ? null : taintOf(part.parent.right);
      if (!t) continue;
      known.set(key, t);
      return t;
    }
    return null;
  }

  function extend(from, name) {
    return from.length < 50 && !from.endsWith(')') ? `${from}.${name}` : from;
  }

  function firstOf(nodes) {
    for (const n of nodes) {
      const t = n && taintOf(n.type === 'SpreadElement' ? n.argument : n);
      if (t) return t;
    }
    return null;
  }

  function ofCall(n) {
    const direct = sourceCall(n);
    if (direct) return direct;
    const name = calleeName(n) ?? '';
    const on = receiverOf(n);
    if (TO_SAFE.test(name) || CLEANERS.test(name) || CLEANERS.test(pathOf(on)?.at(-1) ?? '')) return null;
    const answer = ofAnswer(n);
    if (answer !== undefined) return answer;
    if (name === 'basename') return cleaned(firstOf(n.arguments), 'path');
    if (VALIDATORS.test(name) && !(on?.type === 'Identifier' && /^(JSON|qs|querystring|url|path|Object|cookie)$/.test(on.name))) return cleaned(firstOf(n.arguments), 'nosql mass');
    if (DECODES.test(name)) {
      const t = firstOf(n.arguments);
      return t && { ...t, clean: 'nosql' };
    }
    if (name === 'parse' || (PASS_THROUGH.test(name) && (!on || on.type === 'Identifier'))) {
      const t = firstOf(n.arguments);
      if (t) return name === 'String' || name === 'join' || name === 'stringify' || name === 'format' ? cleaned(t, 'nosql') : t;
    }
    if (!on) return null;
    const t = taintOf(on);
    // text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') puts a backslash in front of every sign that means something in a pattern.
    if (t && /^replace(?:All)?$/.test(name) && /^\\+\$[&01]$/.test(staticString(n.arguments[1]) ?? '')) return cleaned(t, 'nosql pattern');
    if (t) return /^(trim|toString|toLowerCase|toUpperCase|replace|replaceAll|slice|substring|substr|padStart|normalize|split)$/.test(name) ? cleaned(t, 'nosql') : t;
    return name === 'concat' || name === 'replace' ? firstOf(n.arguments) : null;
  }

  function taintOf(node) {
    const n = unwrap(node);
    if (!n || ++steps > MOST_STEPS) return null;
    switch (n.type) {
      case 'Identifier': {
        const v = findVariable(n);
        return v ? ofVariable(v) : ofLooseName(n);
      }
      case 'MemberExpression': {
        const source = sourceOf(n);
        if (source) return source;
        const name = propName(n);
        if (name === 'length' || name === 'size') return null;
        const object = unwrap(n.object);
        if (graphql?.numbers.has(name) && isAnswerArguments(object)) return null;
        const tool = hasTools && name ? toolInput(object) : null;
        if (tool && isLimited(tool, name)) return null;
        const part = name ? partOf(object, name) : undefined;
        if (part !== undefined) return part;
        const t = taintOf(object);
        return t && name ? { ...t, from: extend(t.from, name), clean: name === 'pathname' && isAddress(object) ? `${t.clean} path` : t.clean } : t;
      }
      case 'TemplateLiteral':
        return cleaned(firstOf(n.expressions), startsFixed(n) ? 'nosql url' : 'nosql');
      case 'BinaryExpression':
        return n.operator === '+' ? cleaned(firstOf([n.left, n.right]), startsFixed(n) ? 'nosql url' : 'nosql') : null;
      case 'LogicalExpression': // a && b is b, or something empty
        return n.operator === '&&' ? taintOf(n.right) : firstOf([n.left, n.right]);
      case 'ConditionalExpression':
        return firstOf([n.consequent, n.alternate]);
      case 'AssignmentExpression':
        return taintOf(n.right);
      case 'AwaitExpression':
        return taintOf(n.argument);
      case 'SequenceExpression':
        return taintOf(n.expressions.at(-1));
      case 'ArrayExpression':
        return firstOf(n.elements);
      case 'ObjectExpression':
        return firstOf(n.properties.map((p) => (p.type === 'Property' ? p.value : p)));
      case 'NewExpression':
        return /^(URL|URLSearchParams|String|Array)$/.test(n.callee.name ?? '') ? firstOf(n.arguments) : null;
      case 'CallExpression': {
        if (found.has(n)) return found.get(n);
        const t = ofCall(n);
        if (t) found.set(n, t); // Nothing is only for now, while a variable is being worked out.
        return t;
      }
      default:
        return null;
    }
  }

  // Text and numbers that no visitor can influence.
  function isFixed(node, depth = 0) {
    const n = unwrap(node);
    if (!n || depth > 6) return false;
    switch (n.type) {
      case 'Literal':
        return true;
      case 'TemplateLiteral':
        return n.expressions.every((e) => isFixed(e, depth + 1));
      case 'BinaryExpression':
        return n.operator !== '+' || (isFixed(n.left, depth + 1) && isFixed(n.right, depth + 1));
      case 'UnaryExpression':
      case 'UpdateExpression':
        return true;
      case 'ConditionalExpression':
        return isFixed(n.consequent, depth + 1) && isFixed(n.alternate, depth + 1);
      case 'LogicalExpression':
        return (n.operator === '&&' || isFixed(n.left, depth + 1)) && isFixed(n.right, depth + 1);
      case 'MemberExpression': {
        const p = pathOf(n);
        if (p?.[0] === 'process' && p[1] === 'env') return true;
        if (p?.join('.').startsWith('import.meta.env')) return true;
        const name = propName(n);
        if (name === 'length' || name === 'size') return true;
        if (p && (/^[A-Z][A-Z0-9_]+$/.test(p[0]) || /^(config|constants|settings|styles|icons|colors|theme)$/i.test(p[0]))) return true;
        const table = unwrap(n.object);
        if (n.computed && table.type === 'Identifier') {
          const init = unwrap(findVariable(table)?.defs[0]?.node?.init);
          if (init?.type === 'ObjectExpression') return init.properties.every((q) => q.type === 'Property' && isFixed(q.value, depth + 1));
          if (init?.type === 'ArrayExpression') return init.elements.every((e) => isFixed(e, depth + 1));
        }
        return false;
      }
      case 'Identifier': {
        if (/^(undefined|NaN|Infinity)$/.test(n.name) || /^[A-Z][A-Z0-9_]+$/.test(n.name)) return true;
        const v = findVariable(n);
        if (!v || v.defs.length !== 1 || v.defs[0].type !== 'Variable' || active.has(v)) return false;
        const declarator = v.defs[0].node;
        if (declarator.id.type !== 'Identifier') return false;
        if (!declarator.init) return false;
        active.add(v);
        const ok = isFixed(declarator.init, depth + 1) && v.references.every((r) => (r.isWrite() ? r.init || isFixed(r.writeExpr, depth + 1) : putInto(r.identifier).every((a) => isFixed(a, depth + 1))));
        active.delete(v);
        return ok;
      }
      case 'CallExpression': {
        const name = calleeName(n) ?? '';
        if (/^(Number|parseInt|parseFloat|toFixed|now|getTime|getFullYear|getMonth|getDate|round|floor|ceil|random|randomUUID|uuidv4|nanoid|toLocaleDateString|toLocaleTimeString|toISOString|encodeURIComponent)$/.test(name)) return true;
        if (isCleaner(n)) return true;
        const on = receiverOf(n);
        if (name === 'join' && on) return isFixed(on, depth + 1);
        if ((name === 'map' || name === 'fill') && on) {
          const f = unwrap(n.arguments[0]);
          return isFunction(f) ? f.body.type !== 'BlockStatement' && isFixed(f.body, depth + 1) : isFixed(f, depth + 1);
        }
        if (/^(repeat|trim|toUpperCase|toLowerCase|toString|padStart|slice)$/.test(name) && on) return isFixed(on, depth + 1);
        return false;
      }
      case 'ArrayExpression':
        return n.elements.every((e) => e && isFixed(e, depth + 1));
      default:
        return false;
    }
  }

  // escapeHtml(name), DOMPurify.sanitize(text)
  const isCleaner = (n) => n.type === 'CallExpression' && [calleeName(n), pathOf(receiverOf(n))?.at(-1)].some((name) => CLEANERS.test(name ?? ''));

  // Whether a visitor can only choose what comes after the address: `https://api.example/users/${id}`, or `?page=${n}` of this page.
  function startsFixed(node) {
    const first = pieces(node).find((p) => p.node || p.text);
    return first?.node ? isFixed(first.node) : /^https?:\/\/[^/]+\/|^\/[^/]|^[?#]/.test(first?.text ?? '');
  }

  // Splits joined text into fixed pieces { text } and changing pieces { node }.
  function pieces(node, depth = 0, out = []) {
    const n = unwrap(node);
    if (!n) return out;
    if (n.type === 'Literal') out.push({ text: String(n.value) });
    else if (n.type === 'TemplateLiteral') {
      n.quasis.forEach((q, i) => {
        out.push({ text: q.value.cooked ?? q.value.raw });
        if (n.expressions[i]) pieces(n.expressions[i], depth + 1, out);
      });
    } else if (n.type === 'BinaryExpression' && n.operator === '+') {
      pieces(n.left, depth, out);
      pieces(n.right, depth, out);
    } else if (n.type === 'CallExpression' && /^(trim|replace)$/.test(calleeName(n) ?? '') && /^(TemplateLiteral|BinaryExpression)$/.test(receiverOf(n)?.type)) pieces(receiverOf(n), depth, out);
    else if (n.type === 'Identifier' && depth < 4) {
      const v = findVariable(n);
      const init = v?.defs.length === 1 && v.defs[0].type === 'Variable' && v.defs[0].node.id.type === 'Identifier' ? unwrap(v.defs[0].node.init) : null;
      if (init && v.references.every((r) => !r.isWrite() || r.init) && (staticString(init) !== null || init.type === 'TemplateLiteral' || (init.type === 'BinaryExpression' && init.operator === '+'))) pieces(init, depth + 1, out);
      else out.push({ node: n });
    } else out.push({ node: n });
    return out;
  }

  // Whether the outcome of a test decides if `use` is reached. In "if (url.match(x)) log(url)" it does not.
  function decides(index, use) {
    let child = sourceCode.getNodeByRangeIndex(index);
    if (child?.type === 'SwitchStatement') return isOneOfCases(child, use);
    for (let n = child?.parent; n && !isFunction(n); child = n, n = n.parent) {
      if (n.type === 'ExpressionStatement') return n.expression.type === 'LogicalExpression' || n.expression.type === 'ConditionalExpression';
      if (n.type !== 'IfStatement') continue;
      if (n.test !== child) return true;
      const holdsUse = (part) => part && part.range[0] <= use.range[0] && part.range[1] >= use.range[1];
      return holdsUse(n.consequent) || holdsUse(n.alternate) || /\b(return|throw|continue|break|next\(|res\.|reply\.)/.test(sourceCode.getText(n.consequent)) || Boolean(n.alternate);
    }
    return true;
  }

  // switch (name): in a case, name is the text that is written there. After it, only when "default" leaves.
  function isOneOfCases(n, use) {
    const rest = n.cases.find((c) => !c.test);
    const inside = n.cases.find((c) => c.range[0] <= use.range[0] && c.range[1] >= use.range[1]);
    return inside ? inside !== rest : Boolean(rest) && /\b(return|throw|next\(|res\.|reply\.)/.test(sourceCode.getText(rest));
  }

  // Where a function asks about a value: [index, …] for LIST.includes(name), /x/.test(name), isInt(req, name), name in LIST, switch (name) and name.match(…).
  // Looks the name up in the text. A pattern for each name would be easier to read, but thousands of patterns slow all others down.
  const openings = new WeakMap();
  function askedAbout(name, area, holder) {
    if (!openings.has(holder)) openings.set(holder, [...area.matchAll(ASKS)].map((m) => ({ at: m.index, ends: m[1] ? [m.index + m[0].length, m.index + m[0].length - m[1].length] : [m.index + m[0].length] })));
    const follows = (at, re) => re.test(area.slice(at + name.length, at + name.length + 12));
    const found = openings.get(holder).filter(({ ends }) => ends.some((at) => area.startsWith(name, at) && follows(at, /^\s*[,)]/))).map(({ at }) => at);
    for (let at = area.indexOf(name); at >= 0; at = area.indexOf(name, at + 1)) {
      if (follows(at, /^\s+in\s|^\.match\(/)) found.push(at);
      else if (follows(at, /^\s*\)/)) {
        const opens = /switch\s*\(\s*$/.exec(area.slice(Math.max(0, at - 12), at));
        if (opens) found.push(at - opens[0].length);
      }
    }
    return found;
  }
  function typeAsked(name, area) {
    const found = [];
    for (let at = area.indexOf(name); at >= 0; at = area.indexOf(name, at + 1)) {
      const before = /typeof\s+$/.exec(area.slice(Math.max(0, at - 12), at));
      if (before && !/[\w$]/.test(area[at + name.length] ?? '')) found.push(at - before[0].length);
    }
    return found;
  }

  // Whether the surrounding function compares the value with a list, a pattern or a type before using it. until: only what stands before this place counts.
  function isChecked(node, what = '', until = Infinity) {
    const fn = enclosingFunction(node);
    const holder = fn ?? sourceCode.ast;
    const area = codeOf(sourceCode, holder);
    const passes = (places) => places.some((at) => holder.range[0] + at < until && decides(holder.range[0] + at + Math.max(0, area.slice(at, at + 4).search(/\w/)), node));
    const names = new Set([sourceCode.getText(unwrap(node))]);
    const t = taintOf(node);
    if (t) names.add(t.from);
    for (const name of names) {
      if (!name || name.length > 80) continue;
      if (passes(askedAbout(name, area, holder))) return true;
      if (what === 'nosql' && passes(typeAsked(name, area))) return true;
      if (what === 'path' && KEPT_INSIDE.test(area)) return true;
      if ((what === 'url' || what === 'redirect') && KEPT_AMONG_KNOWN.test(area)) return true;
    }
    return false;
  }

  // How a value is called in a report, with the place it was sent from when that is somewhere else.
  const named = (t) => `${t.from}${t.by ? ` from ${t.by}` : ''}${t.via ? ` (sent ${t.via.file === path ? 'from' : `by ${t.via.file},`} line ${t.via.line})` : ''}`;

  // The variables of a function, in the order of its parameters. Nothing for one that is unpacked.
  const parametersOf = (fn) => fn.params.map((p) => (p.type === 'Identifier' ? sourceCode.getDeclaredVariables(fn).find((v) => v.name === p.name) ?? null : null));

  return { ownFunction: finder.ownFunction, parametersOf, taintOf, isFixed, isCleaner, isChecked, isClean, wordsOf, pieces, importOf, findVariable, isRequest, handover, answerOf, namesOf, putInto, isHanded: (name) => Boolean(given?.has(name)), named };
}
