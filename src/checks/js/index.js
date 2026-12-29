// Runs every JavaScript and TypeScript check on every script in the app, including scripts inside HTML and Vue files.
import { createRequire } from 'node:module';
import { Linter } from 'eslint';
import globals from 'globals';
import { until } from '../../engine/time.js';
import { checkNesting, createGuard, TooDeep } from '../guard.js';
import { closing } from '../text/reading.js';
import { answersGraphql, numberArguments } from '../project/graphql.js';
import { NOT_SHOWN } from '../web/examine.js';
import { browserRules } from './browser.js';
import { browserLoginRules } from './browser-logins.js';
import { givenAwayRules } from './given-away.js';
import { bugRules, labelRules, reactRules } from './bugs.js';
import { contentRules } from './contents.js';
import { commonRules } from './common.js';
import { copyRules } from './copies.js';
import { CORE, NOT_FOR_TYPESCRIPT, noteFor } from './core.js';
import { factRules } from './facts.js';
import { habitRules } from './habits.js';
import { createLinks, handoverRules } from './handover.js';
import { integrityRules } from './integrity.js';
import { logicRules } from './logic.js';
import { patternRules } from './patterns.js';
import { randomRules, tellAcrossFiles } from './random.js';
import { reactSlipRules } from './react-slips.js';
import { earlyRules } from './early.js';
import { arrivalRules } from './arrival.js';
import { onceRules } from './answers-once.js';
import { handedOutRules } from './handed-out.js';
import { serverSlipRules } from './server-slips.js';
import { examRules, tellSplitExams } from './exams.js';
import { loopExitRules } from './loop-exits.js';
import { quizSlipRules } from './quiz-slips.js';
import { aboutStray, drawsStrays, strayIn, straySignRules } from './stray-signs.js';
import { pageSlipRules } from './page-slips.js';
import { serverRules } from './server.js';
import { sideOf, usesReact } from './side.js';
import { settingRules } from './settings.js';
import { slipRules } from './slips.js';
import { smallSlipRules } from './small-slips.js';
import { conditionRules } from './conditions.js';
import { createTaint } from './taint.js';
import { tooSoonRules } from './too-soon.js';
import { unansweredRules } from './unanswered.js';
import { wholeListRules } from './whole-lists.js';
import { scriptsIn } from './scripts.js';
import { unfinishedRules } from '../unfinished/react.js';
import { routeRules } from '../unfinished/routes.js';
import { pictureRules } from '../unfinished/pictures.js';
import { nextRules } from '../project/next-pages.js';
import { signInRules } from '../unfinished/sign-in.js';
import { noWiring, wiringRules } from '../unfinished/wiring.js';

const FILES = ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts'].map((e) => `**/*.${e}`);
// The other large parts are loaded when a script needs them for the first time. On a slow server that saves seconds.
const load = createRequire(import.meta.url);
const HAS_ELEMENTS = /<\s*\/|\/\s*>/; // Without one of these signs, there can be no <div>…</div> or <Item /> in a script.
const TIME_LIMIT = 150_000;
const LINK_TIME_LIMIT = 60_000;
const SCHEMA_PACKAGES = ['joi', '@hapi/joi', 'celebrate', 'zod', 'yup', 'ajv', 'express-validator', 'class-validator', 'superstruct', 'valibot', '@sinclair/typebox', 'fastify', 'express-openapi-validator'];
const KNOWN_GLOBALS = new Set(['browser', 'node', 'nodeBuiltin', 'es2025', 'es2026', 'worker', 'serviceworker', 'jest', 'mocha', 'jasmine', 'vitest', 'jquery', 'webextensions', 'amd', 'commonjs', 'greasemonkey', 'devtools', 'vue', 'bunBuiltin', 'denoBuiltin', 'chai', 'embertest', 'protractor', 'mongo', 'audioWorklet']
  .flatMap((env) => Object.keys(globals[env] ?? {}))
  .concat('google', 'gtag', 'dataLayer', 'ga', 'fbq', 'FB', 'gapi', 'grecaptcha', 'hcaptcha', 'turnstile', 'Stripe', 'PaystackPop', 'FlutterwaveCheckout', 'paypal', 'Razorpay', 'cy', 'Cypress', 'React', 'ReactDOM', 'Vue', 'axios', '_', 'moment', 'dayjs', 'bootstrap', 'Swal', 'Chart', 'L', 'firebase', 'gsap', 'ScrollTrigger', 'THREE', 'd3', 'io', 'Swiper', 'AOS', 'Popper', 'Livewire', 'Alpine', 'htmx', 'hljs', 'Prism', 'marked', 'DOMPurify', 'mapboxgl', 'emailjs', 'particlesJS', 'Typed', 'Splide', 'anime', 'p5', 'tf', 'cv', 'faceapi', '__DEV__', '__APP_VERSION__', 'define', 'chrome', 'browser', 'Deno', 'Bun', 'importScripts', 'workbox', 'SpreadsheetApp', 'DriveApp', 'Logger', 'Utilities', 'UrlFetchApp', 'wx', 'uni', 'getApp', 'Page', 'App', 'Component', 'Java', 'ObjC', 'Interceptor', 'webkit', 'Routing', 'Translator'));

// ESLint calls are synchronous, so the file being read can be shared this way.
let current = null;

function mergeVisitors(parts) {
  const merged = {};
  for (const part of parts) {
    for (const [selector, fn] of Object.entries(part)) {
      const before = merged[selector];
      merged[selector] = before ? (node) => { before(node); fn(node); } : fn;
    }
  }
  return merged;
}

const plugin = {
  rules: {
    all: {
      meta: { type: 'problem', schema: [] },
      create({ sourceCode }) {
        const { file, project, side, hit, facts, asyncExports } = current;
        const taint = createTaint(sourceCode, { side, project, path: file.path, hasSchemas: current.hasSchemas, graphql: current.graphql, ...current.links?.of(file.path) });
        const env = { src: sourceCode, taint, hit, file, project, side, facts, asyncExports, text: sourceCode.text };
        const parts = [factRules(env), {
          'Program:exit'(program) {
            const isStrict = program.sourceType === 'module' || program.body[0]?.directive === 'use strict';
            const all = isStrict || sourceCode.parserServices?.isTypeScript ? [] : sourceCode.scopeManager.globalScope.through;
            for (const ref of all) {
              const name = ref.identifier.name;
              if (!ref.isWrite() || KNOWN_GLOBALS.has(name) || current.implied.has(name) || sourceCode.scopeManager.globalScope.set.has(name)) continue;
              current.implied.add(name);
              if (!current.isPart) hit('shared-variable', ref.identifier, side === 'browser' ? 'potential' : 'confirmed', `"${name}"`);
            }
          },
          'TSEnumMember'(node) { current.declared.add(`${node.loc.start.line}:${node.id.name}`); },
          'TSParameterProperty'(node) { current.declared.add(`${node.loc.start.line}:${(node.parameter.left ?? node.parameter).name}`); },
          'TSModuleDeclaration'(node) { current.declaredRanges.push([node.loc.start.line, node.loc.end.line]); },
        }];
        if (!file.isTest) {
          parts.push(commonRules(env), randomRules(env), bugRules(env), integrityRules(env), copyRules(env), patternRules(env), slipRules(env), earlyRules(env), arrivalRules(env), serverSlipRules(env), conditionRules(env), tooSoonRules(env));
          parts.push(handoverRules(env), routeRules(env), handedOutRules(env), wholeListRules(env), smallSlipRules(env), nextRules(env), examRules(env), loopExitRules(env));
          if (side !== 'browser') parts.push(serverRules(env), logicRules(env), habitRules(env), onceRules(env));
          if (usesReact(file, project)) parts.push(reactSlipRules(env));
          if (side !== 'server') parts.push(browserRules(env), reactRules(env), labelRules(env), contentRules(env), settingRules(env), unansweredRules(env), wiringRules(env), unfinishedRules(env), signInRules(env), pictureRules(env), givenAwayRules(env), browserLoginRules(env), pageSlipRules(env), quizSlipRules(env), straySignRules(env));
        }
        return mergeVisitors(parts);
      },
    },
  },
};

const coreRules = Object.fromEntries(Object.entries(CORE).map(([id, [, options = []]]) => [id, ['error', ...options]]));

function configFor({ typescript, jsx, sourceType, isTest, side, isPart, hasElements, isReact, isBuilt }) {
  // What a build tool has written needs no good names or habits. Only what it does counts.
  const rules = isTest ? {} : isBuilt ? Object.fromEntries(Object.entries(coreRules).filter(([id]) => id.startsWith('jsx-a11y/'))) : { ...coreRules };
  if (typescript) for (const id of NOT_FOR_TYPESCRIPT) delete rules[id];
  const plugins = { sentinel: plugin };
  for (const [name, isNeeded] of [['jsx-a11y', hasElements && side !== 'server' && !isTest], ['react-hooks', isReact && !isTest && !isBuilt]]) {
    if (isNeeded) plugins[name] = load(`eslint-plugin-${name}`);
    else for (const id of Object.keys(rules)) if (id.startsWith(`${name}/`)) delete rules[id];
  }
  if (isPart) {
    delete rules['no-unused-vars'];
    delete rules['no-unused-expressions'];
    delete rules['no-undef'];
  } else if (sourceType === 'script' && rules['no-unused-vars']) rules['no-unused-vars'] = ['error', { ...CORE['no-unused-vars'][1][0], vars: 'local' }];
  return [{
    files: FILES,
    plugins,
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType,
      ...(typescript ? { parser: load('@typescript-eslint/parser'), parserOptions: { ecmaFeatures: { jsx }, warnOnUnsupportedTypeScriptVersion: false } } : { parserOptions: { ecmaFeatures: { jsx: true } } }),
    },
    rules: { 'sentinel/all': 'error', ...rules },
  }];
}

const linter = new Linter({ configType: 'flat' });
const noFacts = () => ({ imports: [], exports: {}, routes: [], uses: [], prefixes: [], calls: [], passedOn: [], functions: [], inside: new Map(), asks: new Map(), gives: {}, randoms: {}, codesFrom: [], wiring: null, pages: null, signIns: null, pictures: null, exam: null });

// Reads one script. When a rule cannot handle the code, it is left out, so that the others still do their work.
function verify(code, options, filename, start) {
  const list = config(options);
  const print = console.error;
  console.error = () => {}; // A library prints a message for each part of a page that it does not know, and then goes on without it.
  try {
    let rules = list[0].rules;
    for (;;) {
      start();
      try {
        return linter.verify(code, rules === list[0].rules ? list : [{ ...list[0], rules }], { filename, allowInlineConfig: false });
      } catch (err) {
        if (!(err?.ruleId in rules) || err.ruleId === 'sentinel/all') throw err;
        rules = Object.fromEntries(Object.entries(rules).filter(([id]) => id !== err.ruleId));
      }
    }
  } finally {
    console.error = print;
  }
}

// import 'autosize' adds autosize(), and import 'TomSelect_remove_button' adds remove_button.
function addsName({ source, names }, name) {
  const last = source.split('/').at(-1).replace(/\.\w+$/, '').toLowerCase();
  return last === name.toLowerCase() || (!names?.length && name.length > 4 && last.endsWith(`_${name.toLowerCase()}`));
}
const isNamedLike = (pkg, name) => name.length > 4 && !/^@types\//.test(pkg) && pkg.split('/').at(-1).split(/[-.]/).includes(name.toLowerCase());

const configs = new Map();
function config(options) {
  const key = JSON.stringify(options);
  if (!configs.has(key)) configs.set(key, configFor(options));
  return configs.get(key);
}

function attempts(file, script) {
  const isTs = script.typescript;
  const isModule = /^[ \t]*(?:import(?:\s+\w|\s*[{*'"])|export\s+(?:default|const|let|var|function|class|async|\{|\*|type|interface|enum|abstract)|import\.meta)/m.test(script.code) || /\bimport\.meta\b/.test(script.code);
  const type = script.isModule || isModule || /\.m[jt]s$/.test(file.path) ? 'module' : /\brequire\(|module\.exports|\bexports\.\w+\s*=/.test(script.code) ? 'commonjs' : 'script';
  const first = { typescript: isTs, jsx: !isTs || /\.tsx$/.test(file.path) || Boolean(script.isPart), sourceType: isTs ? 'module' : type };
  if (isTs) return [first, { ...first, jsx: !first.jsx }];
  const others = ['module', 'commonjs', 'script'].filter((t) => t !== type && !(isModule && t !== 'module'));
  return [first, ...others.map((sourceType) => ({ ...first, sourceType })), { typescript: true, jsx: true, sourceType: 'module' }];
}

// Old proposals that only Babel understands: ::this.save, list::first(), export Note from './Note'. Every line stays where it is.
function withoutProposals(code) {
  return code.replace(/(^|[\s({[,=:>&|?;!])::(?=[A-Za-z_$])/gm, '$1  ').replace(/([\w$)\]])::(?=[A-Za-z_$])/g, '$1||')
    .replace(/^([ \t]*export\s+)([A-Za-z_$][\w$]*)(\s*,\s*\{[^{}]*\})?(\s+from\s*['"])/gm, (_, start, name, others = '', end) => `${start}{ default as ${name}${others.replace(/^\s*,\s*\{/, ', ')}${others ? '' : ' }'}${end}`);
}

function definesNames(text) {
  return new Set([...text.matchAll(/^(?:var|let|const|function\*?|async function|class)\s+([A-Za-z_$][\w$]*)|^window\.([A-Za-z_$][\w$]*)\s*=/gm)].map((m) => m[1] ?? m[2]));
}

// Packages that add a name to the window by themselves. Rails lists them in config/importmap.rb.
const ADDED_BY = [['Turbo', /@hotwired\/turbo|\bturbo-rails\b/], ['Rails', /@rails\/ujs|\brails-ujs\b/]];
const LISTS_PACKAGES = /^(?:importmap\.rb|Gemfile|package\.json)$/;

// window.Current = …, global.onlineUsers = …, Object.assign(window, { Current }): from then on every file knows the name.
function addedNames(text) {
  if (!/\b(?:window|global|globalThis|self)\b/.test(text)) return [];
  return [
    ...[...text.matchAll(/(?<![\w$.])(?:window|global|globalThis|self)\.([A-Za-z_$][\w$]*)\s*(?:\?\?|\|\|)?=(?![=>])/g)].map((m) => m[1]),
    ...[...text.matchAll(/\bObject\.assign\(\s*(?:window|global|globalThis|self)\s*,\s*\{([^{}]{1,2000})/g)].flatMap((m) => [...m[1].matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)/g)].map((x) => x[1])),
  ];
}

// Whether pages load scripts that are not part of the upload. Those may define any name.
function usesUnknownScripts(project) {
  const known = new Set(project.files.map((f) => f.name));
  return project.files.some((f) => /^(html|php|template)$/.test(f.lang)
    && [...f.text.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].some(([, src]) => /^(https?:)?\/\//.test(src) || !known.has(src.split(/[?#]/)[0].split('/').at(-1))));
}

// The part of the code that a message is about.
// while (day <= end) { day.setDate(day.getDate() + 1); }: the call changes the value.
const ONLY_READS = /^(?:get|to(?=[A-Z])|is|has|includes|indexOf|slice|map|filter|forEach|format|valueOf|diff|clone|join|concat|split|trim|char|startsWith|endsWith|substr|match|replace|test|at$|keys|values|entries|every|some|find|reduce|equals|compare|before|after)/;
function changesByCall(m, lines) {
  const text = lines.slice(m.line - 1, m.line + 80).join('\n');
  const open = text.indexOf('{', m.column - 1);
  if (open < 0) return false;
  const end = closing(text, open);
  const body = text.slice(open, end < 0 ? undefined : end);
  const from = Math.max(0, text.slice(0, m.column).search(/\b(?:while|for)\b(?!.*\b(?:while|for)\b)/)); // Only the names that the loop looks at
  return (text.slice(from, open).match(/[A-Za-z_$][\w$]*/g) ?? []).some((name) => [...body.matchAll(new RegExp(`(?<![\\w$.])${name.replaceAll('$', '\\$')}\\.(\\w+)\\(`, 'g'))].some((c) => !ONLY_READS.test(c[1])));
}

function textOf({ line, column, endLine = line, endColumn = Infinity }, lines) {
  const part = lines.slice(line - 1, endLine);
  const after = part.at(-1).length - (endColumn - 1);
  return part.join('\n').slice(column - 1, after > 0 ? -after : undefined);
}

// '__API_HOST__' || other: the build puts a value there. false || other is the same as other.
function isHarmlessConstant(m, lines) {
  const text = textOf(m, lines);
  return /(['"`])_{2}\w+_{2}\1$/.test(text) || (/^(?:false|null|undefined|''|""|0)$/.test(text) && /^\s*\|\|/.test(lines[m.endLine - 1]?.slice(m.endColumn - 1) ?? ''));
}

// (list || [])?.map(…) always has something before ?. and so has data?.items after if (!data?.items) return
function isNeverMissing(m, lines) {
  const text = textOf(m, lines);
  if (/^\([^()]{1,200}(?:\|\||\?\?)\s*(?:\[[^[\]]{0,80}\]|\{[^{}]{0,80}\}|["'`][^"'`]{0,80}["'`]|\d+)\s*\)\?\.[^?]*$/.test(text)) return true;
  const asked = /^[\w$]+(?:(?:\?\.|\.)[\w$]+)+$/.test(text) ? text : null;
  return Boolean(asked) && lines.slice(Math.max(0, m.line - 13), m.line).some((l) => /\b(?:return|throw|continue)\b/.test(l) && l.includes(`!${asked}`) && !/[\w$.?[(]/.test(l.split(`!${asked}`)[1][0] ?? ''));
}

const worksWithKeys = (element) => /\btabIndex=/.test(element) && /\bonKey(?:Down|Up|Press)=/.test(element);

// class Keys { useHeld() { const [held] = useState(…) } } is a hook in a class that is no part of a page.
function isHookOfClass(m, lines) {
  for (let i = m.line - 1; i >= Math.max(0, m.line - 40); i--) {
    const method = /^\s+(?:(?:public|static|readonly)\s+){0,3}([\w$]+)\s*(?:<[^<>]*>)?(?:\(|=\s*(?:<[^<>]*>)?\()/.exec(lines[i])?.[1];
    if (method && /\{\s*$/.test(lines[i]) && !/^(?:if|for|while|switch|catch)$/.test(method)) return /^use[A-Z]/.test(method);
  }
  return false;
}

const drawsPages = (project) => project.hasPackage('react', 'preact') || project.files.some((f) => /\.[jt]sx$/.test(f.path));

// What a template fills in later: PHP, ERB, Twig and Vue, Blade, Thymeleaf, and Go with its own signs
const OWN_TAG = /<\/?[a-z]\w*:[a-z]\w*[\s/>]/i; // <fmt:message key="sorry"/>
const PLACEHOLDER = /<\?|<%|\{\{|\{%|\{!!|\[\[[@$#*~]\{|\[\(\$\{|\[\{\[[^\n]{0,300}?\]\}\]/;
const BLADE = /(?:^|[^\w.@])@(?:json|js|if|elseif|else|endif|unless|isset|empty|foreach|forelse|for|while|switch|case|auth|guest|can|cannot|env|production|php|lang|include\w*|yield|section|stack|push|once|vite|route)\b/;

export default {
  id: 'code-js',
  isEssential: true,
  surface: 'JavaScript and TypeScript code',
  // Accessibility is only looked at in elements that are written in the code, as React does.
  fields: (project) => ['security', 'privacy', 'reliability', 'performance', 'quality', ...(drawsPages(project) ? ['accessibility'] : [])],
  notApplicable: 'The app has no JavaScript or TypeScript code.',
  applies: (project) => project.files.some((f) => scriptsIn(f, { quick: true })),

  async run({ project, report, note, progress }) {
    const files = project.files.filter((f) => scriptsIn(f, { quick: true }));
    const facts = new Map();
    const waiting = [];
    const end = until(TIME_LIMIT);
    const autoImports = project.hasPackage('nuxt', 'unplugin-auto-import', '@nuxt/kit');
    const outsideScripts = usesUnknownScripts(project);
    const shared = new Set();
    for (const f of files) if (!/^[ \t]*(import|export)\s/m.test(f.text)) for (const n of definesNames(f.text)) shared.add(n);
    const added = new Set(files.flatMap((f) => (f.isTest ? [] : addedNames(f.text))));
    for (const [name, by] of ADDED_BY) if (project.files.some((f) => (files.includes(f) || LISTS_PACKAGES.test(f.name)) && by.test(f.text))) added.add(name);

    const asyncNames = new Map();
    const asyncExports = (from, module, name) => {
      if (!module.startsWith('.')) return false;
      const target = project.resolveImport(from, module);
      if (!target) return false;
      if (!asyncNames.has(target.path)) asyncNames.set(target.path, new Set([...target.text.matchAll(/export\s+(default\s+)?async\s+function\s*(\w*)|export\s+const\s+(\w+)\s*=\s*async\b|exports\.(\w+)\s*=\s*async\b/g)].map((m) => (m[1] ? 'default' : (m[2] || m[3] || m[4])))));
      return asyncNames.get(target.path).has(name);
    };

    const hasSchemas = project.hasPackage(...SCHEMA_PACKAGES);
    const graphql = answersGraphql(project) ? { numbers: numberArguments(project) } : null;
    const results = new Map();
    let links = null;
    const check = (file) => {
      const side = sideOf(file, project);
      const isReact = usesReact(file, project);
      const fileFacts = { path: file.path, side, ...noFacts() };
      const found = { items: [], waiting: [] };
      facts.set(file.path, fileFacts);
      const wiring = noWiring(); // Of all scripts in a page together
      for (const script of scriptsIn(file)) {
        const hits = [];
        const hit = (rule, node, certainty, text, secrets, more) => hits.push({ rule, line: node.loc.start.line, certainty, note: text, secrets, ...more });
        const hasElements = HAS_ELEMENTS.test(script.code);
        let messages = [];
        let failure = null;
        let code = script.code; // Without the signs that do not belong there
        const strays = [];
        const read = () => {
          failure = null;
          const tries = attempts(file, script).map((a) => ({ ...a, code }));
          const plainer = withoutProposals(code);
          for (const attempt of plainer === code ? tries : [...tries, ...tries.map((a) => ({ ...a, code: plainer }))]) {
            const start = () => {
              hits.length = 0;
              Object.assign(fileFacts, noFacts());
              current = { file, project, side, hit, facts: fileFacts, asyncExports, hasSchemas, graphql, links, declared: new Set(), declaredRanges: [], implied: new Set(), isPart: Boolean(script.isPart) };
            };
            const name = attempt.typescript ? `file.${attempt.jsx ? 'tsx' : 'ts'}` : 'file.jsx';
            messages = verify(attempt.code, { ...attempt, isTest: file.isTest, side, isPart: Boolean(script.isPart), hasElements, isReact, isBuilt: Boolean(file.isBuilt) }, name, start);
            const fatal = messages.find((m) => m.fatal);
            if (!fatal) {
              failure = null;
              break;
            }
            failure ??= fatal;
          }
        };
        read();
        const first = failure;
        for (let stray; failure && strays.length < 20 && (stray = strayIn(failure, code)); read()) {
          strays.push(stray);
          code = `${code.slice(0, stray.at)} ${code.slice(stray.at + 1)}`;
        }
        if (failure) failure = first; // Something else is wrong with it.
        if (/call stack|too much recursion/i.test(failure?.message ?? '')) throw new TooDeep();
        if (failure) {
          const flow = /@flow\b/.test(script.code.slice(0, 500));
          // A page that a program puts together is only complete once it runs. In PHP, \" and ' . $x . ' and '; echo ' give that away.
          const templated = script.isPart ? (script.isText && (file.isTest || /\$\w/.test(script.code))) || PLACEHOLDER.test(script.code) || (file.lang === 'template' && OWN_TAG.test(script.code)) || (/\.blade\.php$/.test(file.path) && BLADE.test(script.code)) || (file.lang === 'php' && /\\["']|["']\s*\.\s*[$\w]|["']\s*;\s*(?:echo|print)\b/.test(script.code)) : /<%|\{%|\{\{[^{}]+\}\}/.test(script.code) && !/\.(tsx|jsx)$/.test(file.path);
          if (!flow && !templated) found.items.push({ rule: 'syntax-error', file: file.path, line: failure.line, certainty: 'confirmed', note: failure.message.replace(/^Parsing error:\s*/, '').split('\n')[0] });
          wiring.unread += `${script.code.trim()}\n`;
          fileFacts.wiring = wiring;
          continue;
        }
        const isDrawn = strays.length > 0 && drawsStrays(file, project);
        for (const stray of strays) {
          const about = aboutStray(stray, script.code, isDrawn);
          if (about) found.items.push({ ...about, file: file.path, certainty: 'confirmed' });
        }
        if (fileFacts.wiring) {
          wiring.listeners.push(...fileFacts.wiring.listeners);
          wiring.lookups.push(...fileFacts.wiring.lookups);
          Object.assign(wiring.functions, fileFacts.wiring.functions);
          fileFacts.wiring = wiring;
        }
        for (const h of hits) found.items.push({ ...h, file: file.path });
        for (const m of messages) {
          const entry = CORE[m.ruleId];
          if (!entry) continue;
          const lines = file.lines;
          if (/eslint-disable/.test(lines[m.line - 1] ?? '') || /eslint-disable-next-line/.test(lines[m.line - 2] ?? '')) continue;
          const name = /['"`]([^'"`]+)['"`]/.exec(m.message)?.[1];
          if (m.ruleId === 'no-alert' && !/alert/.test(m.message)) continue;
          if (m.ruleId === 'no-unsafe-optional-chaining' && isNeverMissing(m, lines)) continue;
          if (m.ruleId === 'no-loss-of-precision' && /^\d*\.\d/.test(lines[m.line - 1]?.slice(m.column - 1) ?? '')) continue; // A fraction such as 0.33333333333333333333 is only rounded.
          if (m.ruleId === 'react-hooks/rules-of-hooks' && /in a class component/.test(m.message) && isHookOfClass(m, lines)) continue;
          if (m.ruleId === 'no-unmodified-loop-condition' && lines.slice(Math.max(0, m.line - 6), m.line + 1).join('\n').split(/\b(?:while|for)\s*\(/).at(-1).includes('&&')) continue; // The other part ends the loop.
          if (m.ruleId === 'no-unmodified-loop-condition' && changesByCall(m, lines)) continue;
          if (m.ruleId === 'no-unused-expressions' && /^[!+~-]\s*(?:async\s+)?(?:function\b|\()[\s\S]*\)\s*;?$/.test(textOf(m, lines))) continue; // !function ($) { … }(jQuery)
          // Several steps on one line, such as: i--, ready && start();
          if (m.ruleId === 'no-unused-expressions' && m.line === m.endLine && /,/.test(lines[m.line - 1]) && /\+\+|--|[^=!<>]=(?![=>])|\w\(/.test(lines[m.line - 1].slice(m.column - 1, m.endColumn))) continue;
          if (m.ruleId === 'no-unused-expressions' && m.line !== m.endLine && /^[\w$.[\]'"]+\s*[-+*/|&]?=(?![=>])/.test(textOf(m, lines))) continue; // a.name = b.name, followed by more of them
          if (m.ruleId === 'no-unused-expressions' && /\.(?:(?:offset|client|scroll)(?:Width|Height|Top|Left)|getBoundingClientRect\(\))\s*;?$/.test(textOf(m, lines))) continue; // Asking for a size makes the browser draw at once.
          const written = /^no-constant-/.test(m.ruleId) && /^(?:true|false)\b(?=$|\s*&&)/.exec(textOf(m, lines))?.[0]; // {false && <Banner />}
          if (m.ruleId === 'no-constant-binary-expression' && isHarmlessConstant(m, lines)) continue;
          // <div tabIndex={0} onClick={…} onKeyDown={…}> does work with the keyboard.
          if (/element-interactions$/.test(m.ruleId) && worksWithKeys(textOf(m, lines))) continue;
          if (/aria-hidden-on-focusable$/.test(m.ruleId) && NOT_SHOWN.test(/\bclassName=["'{`]+([^"'`}]*)/.exec(textOf(m, lines))?.[1] ?? '')) continue;
          if (/-has-content$/.test(m.ruleId) && lines.slice(m.line - 1, m.line + 25).join('\n').split('>')[0].includes('{...')) continue;
          if (m.ruleId === 'no-unused-vars' && (current.declared.has(`${m.line}:${name}`) || current.declaredRanges.some(([a, b]) => m.line >= a && m.line <= b) || /\.d\.ts$/.test(file.path))) continue;
          const item = { rule: entry[0], file: file.path, line: m.line, certainty: written ? 'potential' : entry[2] ?? (/neither a React function/.test(m.message) ? 'likely' : 'confirmed'), note: written ? `"${written}" is written out here, so this always goes the same way` : noteFor(m.ruleId, m.message) ?? undefined };
          if (m.ruleId === 'no-import-assign' && new RegExp(`\\bas\\s+[^\\]},=]*\\b${name.replace(/\W/g, '')}\\b`).test(textOf(m, lines))) continue; // [, first as TextNode] = parts;
          if (m.ruleId === 'no-undef') {
            if (autoImports || KNOWN_GLOBALS.has(name) || current.implied.has(name) || added.has(name)) continue;
            // importScripts('engine.js') can add any name. So can import 'autosize', which adds one with its own name.
            if (/\bimportScripts\w*\s*\(/.test(script.code) || fileFacts.imports.some((i) => addsName(i, name))) continue;
            if (project.packages.some((p) => Object.keys(project.dependenciesOf(p)).some((x) => isNamedLike(x, name)))) continue; // "canvas-confetti" adds confetti()
            const isModule = fileFacts.imports.length || /^[ \t]*export\s/m.test(script.code);
            if (!isModule) {
              found.waiting.push({ item, name });
              continue;
            }
          }
          found.items.push(item);
        }
      }
      results.set(file.path, found);
    };

    const guard = createGuard();
    const tryFile = (file) => guard.run(file.path, () => {
      results.set(file.path, { items: [], waiting: [] });
      facts.set(file.path, { path: file.path, side: sideOf(file, project), ...noFacts() });
      checkNesting(file.text);
      check(file);
    });
    let done = 0;
    for (const file of files) {
      if (Date.now() > end) {
        note(`Reading the JavaScript took too long, so the last ${files.length - done} files were not checked.`, { incomplete: true });
        break;
      }
      tryFile(file);
      if (++done % 25 === 0) await progress((done / files.length) * 0.9);
    }

    // Follow input from file to file: a file that receives some is read again, knowing where it came from.
    links = createLinks(project, facts);
    const linkEnd = until(LINK_TIME_LIMIT);
    const again = (paths) => {
      for (const path of paths) if (Date.now() < linkEnd) tryFile(project.byPath.get(path));
    };
    if (hasSchemas) again(new Set([...facts.keys()].flatMap((path) => [...links.addChecked(path)])));
    let changed = links.next(facts.keys());
    for (let round = 0; changed.size && round < 6; round++) {
      again(changed);
      changed = links.next(changed);
    }

    for (const { items, waiting: unsure } of results.values()) {
      for (const item of items) report(item);
      waiting.push(...unsure);
    }
    for (const { item, name } of waiting) if (!shared.has(name) && !outsideScripts) report(item);
    tellAcrossFiles(facts, links.locate, report);
    if (project.origin !== 'site') tellSplitExams(facts, project, report);
    guard.tell(note);
    project.facts = facts;
  },
};
