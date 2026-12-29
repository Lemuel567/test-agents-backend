// Looks names up in a Python app: which function, class or method of the app a piece of code means.
import { pythonFinder } from '../project/python-links.js';
import { makersIn } from '../code/name-lists.js';
import { functionsIn, importsIn, logicalLines, plain } from './python-code.js';
import { callsIn } from './reading.js';

export const ROUTE = /^@[\w.]+\.(route|get|post|put|patch|delete|api_route|websocket)\(\s*(?:[rf]?["']([^"']*)["'])?/;
// Bottle and Litestar write it without a name in front: @get('/orders'), @delete('/orders/{id:int}')
const BARE_ROUTE = /^@(route|get|post|put|patch|delete)\(\s*(?:[rf]?["']([^"']*)["'])?/;
const HAS_BARE = /^[ \t]*from[ \t]+(?:bottle|litestar|starlite)\b/m;
const NOT_INPUT = /^(request|req|response|db|session|current_user|user|background_tasks|self)$/;
// Names that belong to so many libraries that a call to one says nothing about the app's own function of that name.
const COMMON_NAME = /^(get|post|put|patch|delete|execute|executemany|run|query|filter\w*|find|all|first|one|add|save|update|create|insert|remove|close|open|read|write|send|commit|format|join|split|append|extend|pop|items|keys|values|loads?|dumps?|encode|decode|render|info|debug|error|warning|log|print|search|match|sub|compile|fetch\w*|count|index|replace|strip|set|clear|copy|sort|apply|map|start|stop|connect|login|logout|process|handle|validate|parse|call|exists|order_by|limit|group_by)$/;

export function readPython(file) {
  const { lines, unclosed, openText } = logicalLines(file.text);
  const { functions, classes } = functionsIn(lines);
  const tools = AI_TOOLS.test(file.text) ? toolsIn(file.text) : null;
  const hasBare = HAS_BARE.test(file.text);
  const hasQuestions = /\bgraphene\b|\bstrawberry\b|\bariadne\b/.test(file.text);
  for (const fn of functions) {
    const body = lines.slice(fn.start + 1, fn.end);
    const inner = functions.filter((f) => f.start > fn.start && f.end <= fn.end);
    fn.code = body.map((l) => l.code).join('\n');
    fn.own = body.filter((l) => !inner.some((f) => l.line >= f.line && l.line < (lines[f.end]?.line ?? Infinity)));
    fn.route = fn.decorators.map((d) => ROUTE.exec(d) ?? (hasBare ? BARE_ROUTE.exec(d) : null)).find(Boolean) ?? null;
    fn.entry = fn.route ? valuesInAddress(fn) : tools?.(fn) ? valuesForTool(fn) : hasQuestions ? valuesInQuestion(fn, file.text) : new Map();
  }
  return { file, path: file.path, lines, unclosed, openText, functions, classes };
}

// Values that a visitor puts in the address, for functions that answer one.
function valuesInAddress(fn) {
  const entry = new Map();
  for (const p of fn.params) {
    const [, name, type = ''] = /^(\w+)\s*(?::\s*([^=]+))?/.exec(p) ?? [];
    if (!name || NOT_INPUT.test(name) || /Depends\(|Security\(/.test(p)) continue;
    const inPath = new RegExp(`[<{](?:(\\w+):)?${name}[>}:]`).exec(fn.route[2] ?? '');
    if (/\b(int|float|bool|UUID|date|datetime|Session|Request|Response|BackgroundTasks)\b/.test(type) || /^(int|float|uuid)$/.test(inPath?.[1] ?? '')) continue;
    if (inPath || /[.@](get|post|put|patch|delete)\(/.test(fn.decorators.join(' '))) entry.set(name, { from: name });
  }
  return entry;
}

const AI_TOOLS = /^[ \t]*(?:from|import)\s+(?:langchain|langgraph|agents|mcp|fastmcp|pydantic_ai|smolagents|llama_index|crewai|autogen|semantic_kernel|anthropic|openai|google\.adk|strands)\b/m;

// Tells which functions an AI model may call: @tool above it, or Tool(func=name).
function toolsIn(text) {
  const names = new Set(callsIn(text, /^(?:\w+\.)*(?:Tool|StructuredTool|FunctionTool)(?:\.\w+)?$/).flatMap((c) => c.args.map((a) => /^(?:func|fn|coroutine)\s*=\s*(\w+)$/.exec(a.trim())?.[1]).filter(Boolean)));
  return (fn) => names.has(fn.name) || fn.decorators.some((d) => /^@(?:\w+\.)*(?:tool|tool_plain|function_tool|beta_tool|kernel_function)\b/.test(d)) || (/^_a?run$/.test(fn.name) && /\bBaseTool\b/.test(text));
}

// Values that the AI model fills in when it uses a tool. People steer them with what they type.
function valuesForTool(fn) {
  const names = fn.params.filter((p) => !/:\s*(?:Optional\[)?(?:int|float|bool|UUID|date|datetime|Literal|RunContext|ToolContext|RunnableConfig)\b/.test(p)).map((p) => /^(\w+)/.exec(p)?.[1]);
  return new Map(names.filter((name) => name && !/^(self|cls|ctx|context|config|state|runtime|run_manager)$/.test(name)).map((name) => [name, { from: name, by: 'the AI model' }]));
}

// Values that a visitor puts in a GraphQL question: def mutate(self, info, title), def resolve_user(self, info, id).
function valuesInQuestion(fn, text) {
  const names = fn.params.map((p) => /^\*{0,2}(\w+)/.exec(p)?.[1] ?? '');
  const info = names.indexOf('info');
  const isAnswer = (info >= 0 && info < 2 && /^(mutate(_and_get_payload)?|resolve(_\w+)?)$/.test(fn.name)) || /strawberry\.(field|mutation)|\b\w+\.field\(/.test(fn.decorators.join(' '));
  if (!isAnswer) return new Map();
  return new Map(fn.params.map((p, i) => [names[i], p]).filter(([name, p], i) => name && i > info && !/^(self|cls|root|parent|obj|_|info|kwargs)$/.test(name) && !/:\s*(int|float|bool|UUID|date)/.test(p) && !new RegExp(`\\b${name}\\s*=\\s*(?:graphene\\.)?(?:Int|Float|Boolean|UUID|Date\\w*)\\(`).test(text)).map(([name]) => [name, { from: name }]));
}

// Everything the other files need to look something up. files: path → what readPython() found.
export function createPythonApp(project, files) {
  const find = pythonFinder(project);
  const byName = new Map();
  for (const info of files.values()) {
    info.imports = new Map();
    info.stars = [];
    info.outside = new Set();
    for (const i of importsIn(info.file.text)) {
      const target = find(info.file, i.module, i.name === '*' ? null : i.name);
      if (!target) info.outside.add(i.local.split('.')[0]);
      else if (i.name === '*') info.stars.push(target.path);
      else info.imports.set(i.local, target);
    }
    for (const fn of info.functions) byName.set(fn.name, [...(byName.get(fn.name) ?? []), { info, fn }]);
  }

  // Values that can only be one of a list, or that have to match a pattern, are no input.
  for (const info of files.values()) for (const fn of info.functions) for (const p of fn.entry.size ? fn.params : []) {
    const [, name, type = ''] = /^(\w+)\s*(?::\s*([^=]+))?/.exec(p) ?? [];
    if (fn.entry.has(name) && (/\b(?:pattern|regex)\s*=\s*r?["']/.test(p) || isChoice(info, type))) fn.entry.delete(name);
  }
  function isChoice(info, type) {
    const name = type.match(/[\w.]+/g)?.find((x) => !/^(?:(?:typing\.)?(?:Optional|Annotated|Union|List|Sequence|Set|Final)|list|set|tuple|None)$/.test(x));
    if (!name || /^(?:typing\.)?Literal$/.test(name)) return Boolean(name);
    if (classNamed(info, name)?.cls.bases.some((b) => /Enum$/.test(b))) return true;
    let own = info;
    let alias = name;
    for (let n = 0, target; n < 5 && own && (target = own.imports.get(alias)); n++) [own, alias] = [files.get(target.path), target.name ?? alias]; // It can go through several files.
    return Boolean(own) && new RegExp(`^(?:type[ \\t]+)?${plain(alias)}[ \\t]*(?::[^=\\n]+)?=[ \\t]*(?:\\w+\\.)?(?:Literal\\[|Annotated\\[\\s*(?:int|float|bool|UUID)\\b|(?:Str|Int)?Enum\\()`, 'm').test(own.file.text);
  }

  // "Class.method", "function" or a name that this file only passes on.
  function inFile(path, names, depth = 0) {
    const info = files.get(path);
    if (!info || !names.length || depth > 5) return null;
    const [first, second] = names;
    const cls = info.classes.find((c) => c.name === first);
    if (cls) return second ? methodOf(info, cls, second) : methodOf(info, cls, '__init__');
    if (names.length === 1) {
      const fn = info.functions.find((f) => f.name === first && !f.owner);
      if (fn) return { info, fn };
    }
    const passedOn = info.imports.get(first);
    if (passedOn) return inFile(passedOn.path, [passedOn.name, ...names.slice(1)].filter(Boolean), depth + 1);
    for (const star of info.stars) {
      const found = inFile(star, names, depth + 1);
      if (found) return found;
    }
    return null;
  }

  function classNamed(info, name, depth = 0) {
    if (!name || depth > 5) return null;
    const own = info.classes.find((c) => c.name === name);
    if (own) return { info, cls: own };
    const parts = name.split('.');
    for (let n = parts.length; n > 0; n--) {
      const target = info.imports.get(parts.slice(0, n).join('.'));
      const next = target && files.get(target.path);
      if (next) return classNamed(next, [target.name, ...parts.slice(n)].filter(Boolean).join('.'), depth + 1);
    }
    for (const star of info.stars) {
      const found = files.has(star) && classNamed(files.get(star), name, depth + 1);
      if (found) return found;
    }
    return null;
  }

  function methodOf(info, cls, name, depth = 0) {
    const own = cls.methods.get(name);
    if (own) return { info, fn: own };
    for (const base of depth < 5 ? cls.bases : []) {
      const parent = classNamed(info, base);
      const found = parent && parent.cls !== cls && methodOf(parent.info, parent.cls, name, depth + 1);
      if (found) return found;
    }
    return null;
  }

  const typeOf = (fn, variable) => {
    const p = fn?.params.find((x) => x.startsWith(variable) && /^\s*[:=]/.test(x.slice(variable.length))) ?? '';
    return /^\w+\s*:\s*(?:Annotated\[\s*)?["']?([\w.]+)/.exec(p)?.[1] ?? /Depends\(\s*([\w.]+)/.exec(p)?.[1] ?? null;
  };

  // The class behind a variable or a field: repo = UserRepo(), or def __init__(self, repo: UserRepo): self.repo = repo
  // There can be several when a function of the app picks one: repo = make_repo()
  function classesBehind(info, fn, variable) {
    const typed = classNamed(info, typeOf(fn, variable));
    if (typed) return [typed];
    for (const { type, value, isCall } of (info.makers ??= makersIn(info.file.text)).get(variable) ?? []) {
      const found = classNamed(info, type) ?? classNamed(info, isCall ? value : typeOf(fn.owner?.methods.get('__init__'), value));
      if (found) return [found];
      const maker = isCall && fn ? resolve(info, fn, value) : null;
      const made = maker && maker.fn !== fn && maker.fn.name !== '__init__' ? madeBy(maker) : [];
      if (made.length) return made;
    }
    return [];
  }
  // def make_repo(): return UserRepo()
  function madeBy({ info, fn }) {
    const names = new Set([...fn.code.matchAll(/^[ \t]*return[ \t]+([\w.]+)\(/gm)].map((m) => m[1]));
    return [...names].map((name) => classNamed(info, name)).filter(Boolean).slice(0, 4);
  }
  const methodsOf = (kinds, name) => kinds.map((k) => methodOf(k.info, k.cls, name)).filter(Boolean);

  // Methods of the same name in classes that can stand in for each other: they share a base class, or stand in one file.
  function alike(list) {
    if (list.length > 4 || list.some((x) => !x.fn.owner || x.fn.params.length !== list[0].fn.params.length)) return [];
    const [first] = list;
    const isShared = first.fn.owner.bases.some((b) => b !== 'object' && list.every((x) => x.fn.owner.bases.includes(b)));
    return isShared || list.every((x) => x.info === first.info) ? list : [];
  }

  const known = new Map(); // Function → name → what it means there
  const resolve = (info, fn, name) => resolveAll(info, fn, name)[0] ?? null;
  function resolveAll(info, fn, name) {
    const at = fn ?? info; // Without a function, the name stands outside of all functions.
    if (!known.has(at)) known.set(at, new Map());
    const names = known.get(at);
    if (!names.has(name)) {
      names.set(name, []); // Also stops names that explain each other: file = file.open()
      names.set(name, lookUp(info, fn, name));
    }
    return names.get(name);
  }

  function lookUp(info, fn, name) {
    const parts = name.split('.');
    if (/^(self|cls|super)$/.test(parts[0])) {
      if (!fn) return [];
      if (parts.length === 2 && fn.owner) return [methodOf(info, fn.owner, parts[1])].filter(Boolean);
      const kinds = parts.length === 3 ? classesBehind(info, fn, parts.slice(0, 2).join('.')) : [];
      if (kinds.length) return methodsOf(kinds, parts[2]);
    } else {
      const nested = fn && parts.length === 1 && info.functions.find((f) => f.isNested && f.name === name && f.start > fn.start && f.end <= fn.end);
      if (nested) return [{ info, fn: nested }];
      for (let n = parts.length; n > 0; n--) {
        const target = info.imports.get(parts.slice(0, n).join('.'));
        if (target) return [inFile(target.path, [target.name, ...parts.slice(n)].filter(Boolean))].filter(Boolean);
      }
      const local = inFile(info.path, parts);
      if (local) return [local];
      const kinds = fn && parts.length === 2 ? classesBehind(info, fn, parts[0]) : [];
      if (kinds.length) return methodsOf(kinds, parts[1]);
    }
    // user_repo.find_by_mail(…), when only one function in the whole app has that name.
    const last = parts.at(-1);
    const only = parts.length > 1 && last.length > 5 && !COMMON_NAME.test(last) && !info.outside.has(parts[0]) ? byName.get(last) : null;
    return (only?.length === 1 ? only : only ? alike(only) : []).map((x) => ({ ...x, isGuess: true }));
  }

  return { files, find, inFile, classNamed, classesBehind, methodOf, resolve, resolveAll };
}
