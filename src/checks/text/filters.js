// Filters that only work halfway, in every language: they stop after the first sign, take dangerous text out once, or refuse only some dangerous links.
import { createGuard } from '../guard.js';
import { scriptsIn } from '../js/scripts.js';
import { functionAround } from './around.js';
import { closing, splitArguments, textOf, withoutComments } from './reading.js';

const CODE = /^(?:javascript|typescript|python|php|java|kotlin|csharp|go|ruby|dart|swift)$/;
const PAGE = /^(?:html|vue|svelte|template|astro|php)$/;
const FILTERS = /\.(?:replace(?:All|First)?|Replace(?:All|First)?|g?sub!?|replacingOccurrences)\s*\(|\b(?:str_i?replace|preg_replace|re\.sub)\s*\(|javascript|DefinePlugin|EnvironmentPlugin|\bdefine\s*:/i;
const CALLS = /(?:(?<![\w$])(strings|re|Regex|regexp))?\.(replace|replaceAll|replaceFirst|Replace|ReplaceAll|ReplaceFirst|sub|gsub|sub!|gsub!|replacingOccurrences)\s*\(|(?<![\w$>.])(str_i?replace|preg_replace)\s*\(/g;
const CLEANS = /sanit|clean|safe|secur|escape|encode|valid|filter|purif|strip|allow|block|forbid|xss/i;
const FROM_REQUEST = /\breq(?:uest)?\.(?:body|query|params|args|form|url|path|values|GET|POST)\b|\$_(?:GET|POST|REQUEST|COOKIE|SERVER)\b|\bparams\[|getParameter\(|Request\.(?:Query|Form)|\br\.(?:FormValue|URL)/;
const BUILD = /(?:^|\/)(?:scripts?|build|tools?|config|bin|gulp|webpack|rollup|tasks)\/|\.config\.[cm]?[jt]s$|(?:gulp|grunt|rake|jake)file/i;
const TRIES = /karma|jest|vitest|cypress|playwright|storybook|\.(?:test|spec|e2e)\./i; // What only runs on the developer's computer

export default {
  id: 'filters',
  surface: 'Filters for dangerous text and links',
  fields: ['security', 'reliability'],
  notApplicable: 'The code does not take dangerous signs, texts or links out of anything.',
  applies: (project) => project.files.some(reads),

  async run({ project, report, note }) {
    const guard = createGuard();
    for (const file of project.files.filter(reads)) guard.run(file.path, () => {
      for (const { code, lang } of partsOf(file)) {
        const last = {};
        // like: a rule whose example shows the cure
        const hit = (rule, index, certainty, text, like) => {
          const line = file.lineAt(index);
          // Several filters in a row are one flaw.
          if (last[rule] !== undefined && line - last[rule] <= 10) return void (last[rule] = line);
          last[rule] = line;
          report({ rule, file: file.path, line, certainty, note: text, ...(like ? { like } : {}) });
        };
        checkReplacements({ file, code, lang }, hit);
        checkLinks({ file, code }, hit);
        if (/script$/.test(lang) && !TRIES.test(file.path)) checkSettings(code, hit);
      }
    });
    guard.tell(note);
  },
};

const reads = (f) => (CODE.test(f.lang) || PAGE.test(f.lang)) && !f.isTest && !f.isExample && f.text.length < 600_000 && FILTERS.test(f.text);

// The code of a file, with every sign where it stands in the file. A page may hold scripts, and a PHP file both.
function partsOf(file) {
  const parts = CODE.test(file.lang) ? [{ code: withoutComments(file.text, file.lang), lang: file.lang }] : [];
  if (!PAGE.test(file.lang)) return parts;
  for (const script of scriptsIn(file)) {
    const own = script.code.replace(/^\n+/, '');
    const from = file.text.indexOf(own);
    if (from >= 0) parts.push({ code: ' '.repeat(from) + withoutComments(own, 'javascript'), lang: 'javascript' });
  }
  return parts;
}

// --- Replacements ---

// name.replace("a", "b") in any language: { what: { text } or { pattern, flags }, by, isAll, index, end }
function* replacementsIn(code, lang) {
  for (const m of code.matchAll(CALLS)) {
    const open = m.index + m[0].length;
    const [, on, method, php] = m;
    const name = (php ?? method).toLowerCase().replace('!', '');
    const isScript = /script$/.test(lang);
    const args = argumentsAt(code, open, isScript || lang === 'ruby');
    if (!args) continue;
    let [what, by, , limit] = args.list;
    let isAll = !/^(?:replacefirst|sub)$/.test(name);
    if (on === 'strings') {
      [, what, by, limit] = args.list; // Go: strings.Replace(name, "a", "b", 1)
      isAll = name === 'replaceall' || !/^[1-9]\d*$/.test(limit ?? '');
    } else if (on === 're') isAll = !/^(?:count\s*=\s*)?1$/.test(limit ?? '');
    else if (on === 'Regex' || on === 'regexp') [, what, by] = args.list;
    else if (lang === 'python') isAll = !/^(?:count\s*=\s*)?1$/.test(args.list[2] ?? '');
    else if (lang === 'swift') [what, by] = args.list.map((a) => a.replace(/^\w+\s*:\s*/, ''));
    if (what === undefined || by === undefined) continue;
    const isPattern = on === 're' || on === 'Regex' || on === 'regexp' || name === 'preg_replace' || (/^(?:java|kotlin)$/.test(lang) && name !== 'replace');
    const found = wanted(code, what, { isPattern, lang });
    if (!found) continue;
    if (isScript && name === 'replace') isAll = found.pattern !== undefined && /g/.test(found.flags);
    yield { what: found, by: textOf(by, lang), isAll, index: m.index, end: args.end };
  }
}

// Splits the arguments of a call. In JavaScript and Ruby a pattern such as /["(]/g may come first, whose signs mean nothing outside of it.
function argumentsAt(code, open, hasPatterns) {
  const start = open + /^\s*/.exec(code.slice(open, open + 200))[0].length;
  const pattern = hasPatterns && code[start] === '/' ? patternAt(code, start) : null;
  const rest = pattern ? start + pattern.length : open;
  const close = closing(`(${code.slice(rest, rest + 3000)}`, 0);
  if (close < 0) return null;
  const list = splitArguments(code.slice(rest, rest + close - 1));
  if (pattern) {
    if (!/^\s*,/.test(code.slice(rest, rest + 50))) return null;
    list.shift(); // Nothing stands between the pattern and the comma.
    list.unshift(pattern);
  }
  return { list, end: rest + close };
}

function patternAt(code, start) {
  let isInClass = false;
  for (let i = start + 1; i < code.length && code[i] !== '\n'; i++) {
    if (code[i] === '\\') i++;
    else if (code[i] === '[') isInClass = true;
    else if (code[i] === ']') isInClass = false;
    else if (code[i] === '/' && !isInClass) return code.slice(start, i + 1) + /^[a-z]*/.exec(code.slice(i + 1, i + 10))[0];
  }
  return null;
}

// What is looked for: a text, a pattern, or a name that stands for one of them in the same file.
function wanted(code, arg, { isPattern, lang }, depth = 0) {
  const literal = /^\/(.*)\/([a-z]*)$/s.exec(arg);
  if (literal && /^(?:javascript|typescript|ruby)$/.test(lang)) return { pattern: literal[1], flags: `${literal[2]}${lang === 'ruby' ? 'g' : ''}` };
  const list = /^(?:array\s*\(|\[)([\s\S]*)[)\]]$/.exec(arg);
  if (list && lang === 'php') {
    const texts = splitArguments(list[1]).map((a) => textOf(a, lang)).filter((t) => t !== null);
    return texts.length ? { text: texts.find((t) => t.includes('../')) ?? texts[0] } : null;
  }
  const text = textOf(arg, lang);
  if (text !== null) {
    if (!isPattern) return { text };
    const php = lang === 'php' ? /^([/#~@%])([\s\S]*)\1([a-z]*)$/.exec(text) : null;
    if (lang === 'php') return php && { pattern: php[2], flags: `${php[3].replace(/[^ims]/g, '')}g` };
    return { pattern: text, flags: 'g' };
  }
  if (depth || !/^[A-Za-z_$][\w$]*$/.test(arg)) return null;
  const at = code.search(new RegExp(`(?:^|[\\s(,;])(?:const|let|var|final|static|val)?\\s*${arg.replace(/\$/g, '\\$')}\\s*=\\s*(?=["'\`/])`));
  if (at < 0) return null;
  const from = code.indexOf('=', at + arg.length) + 1;
  const start = from + /^\s*/.exec(code.slice(from, from + 100))[0].length;
  const value = code[start] === '/' ? patternAt(code, start) : /^(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\$])*`)/.exec(code.slice(start, start + 500))?.[0];
  return value ? wanted(code, value, { isPattern, lang }, 1) : null;
}

// The one text that a pattern stands for: \[ is "[". Null when it can match different texts.
function onlyText({ text, pattern, flags = '' }) {
  if (text !== undefined) return text;
  if (/i/.test(flags) || /[\^$*+?.()[\]{}|]/.test(pattern.replace(/\\[^\w]/g, ''))) return null;
  return /\\\w/.test(pattern) ? null : pattern.replace(/\\(.)/g, '$1');
}

// Signs that end a text or start something new in pages, queries and scripts.
const SIGNS = /^['"`<>&\\]$/;
const isSign = (what) => {
  const text = onlyText(what);
  if (text !== null) return SIGNS.test(text);
  const signs = /^\[((?:\\['"`<>&\\]|['"`<>&])+)\]$/.exec(what.pattern);
  return Boolean(signs);
};
// '' for ', \' for ', &lt; for <, %27 for '
const isEscape = (what, by) => /^&#?\w+;$|^\\+['"`<>&\\]$|^\\+$|^%[\da-f]{2}$|^\\+(?:u[\da-f]{4}|x[\da-f]{2})$/i.test(by) || (by.length === 2 && by[0] === by[1] && SIGNS.test(by[0]));

function checkReplacements({ file, code, lang }, hit) {
  for (const { what, by, isAll, index, end } of replacementsIn(code, lang)) {
    if (by === null) continue;
    const text = onlyText(what);
    if (text !== null && text !== '' && text === by) hit('replaced-with-itself', index, 'confirmed', `"${text.slice(0, 20)}" is replaced with "${by.slice(0, 20)}"`);
    else if (!isAll && isSign(what) && isEscape(what, by)) hit('replaced-once', index, 'likely', `Only the first ${text ?? what.pattern} becomes ${by}`);
    else if (by === '' && !BUILD.test(file.path)) checkRemoval({ file, code, what, isAll, index, end }, hit);
  }
}

// --- Dangerous text that is taken out once ---

const KEEPS_INSIDE = /basename|GetFileName|\bgetName\(|filepath\.(?:Base|Clean|Rel)|normalize|\bresolve\(|realpath|startsWith|startswith|StartsWith|start_with|HasPrefix|getCanonical|GetFullPath|secure_filename|expand_path|safe_join/;
const CLEANS_HTML = /purif|sanitize-?_?html|HtmlSanitizer|\bbleach\b|\bnh3\b|Jsoup|wp_kses|escape|htmlspecialchars|htmlentities|textContent|innerText|createTextNode|HtmlEncode|encodeForHTML/i;
const OPENS_FILES = /readFile|sendFile|createReadStream|\bopen\(|\bopen_|new\s+(?:java\.io\.)?File\(|Path\.Combine|path\.join|os\.path\.join|readfile|file_get_contents|fopen|include|require|send_file|File\.(?:read|open|join)|os\.Open|ReadFile|download|['"`][\w./-]+\/['"`]\s*(?:\+|\.)|\$\{/;
const MAKES_PAGES = /innerHTML|outerHTML|dangerouslySetInnerHTML|insertAdjacentHTML|v-html|\{@html|document\.write|\.html\(|\becho\b|res(?:ponse)?\.(?:send|write|end)\(|HttpResponse|Markup\(|mark_safe|html_safe|raw\(/;

function checkRemoval({ file, code, what, isAll, index, end }, hit) {
  const kind = removes(what, isAll);
  if (!kind) return;
  const { name, body } = functionAround(code, index);
  const lines = code.slice(Math.max(0, index - 400), end + 200);
  if (/\b(?:while|until|do)\b|\bfor\s*\(\s*;\s*;/.test(lines) && /\b(?:while|until|do\s*\{|for\s*\(\s*;)/.test(body)) return; // It goes on until nothing is left.
  if ((kind === 'folder' ? KEEPS_INSIDE : CLEANS_HTML).test(body)) return;
  const matters = CLEANS.test(name) || FROM_REQUEST.test(body) || (kind === 'folder' ? OPENS_FILES : MAKES_PAGES).test(body);
  hit('removed-once', index, matters ? 'likely' : 'potential', kind === 'folder' ? 'What is left can form "../" again' : `Only ${kind} is taken out, and what is left can form it again`,
    kind === 'folder' ? 'path-traversal' : kind === 'one kind of link' ? 'link-blocklist' : 'html-from-variable');
}

// What kind of dangerous text a filter takes out, when some of it can be left: 'folder', 'a script tag', …
function removes(what, isAll) {
  if (what.text !== undefined && what.text.length < 3 && what.text !== '..') return null;
  if (what.pattern?.startsWith('^')) return null; // Only what a text begins with
  if (what.pattern !== undefined && !/\\\.\\\.|\\\.\{2|\.\.\/|script|\\bon|on\\w|on\[/i.test(what.pattern)) return null;
  const change = replacer(what, isAll);
  if (!change) return null;
  for (const [text, kind] of [['../', 'folder'], ['..\\', 'folder'], ['<script>', 'a script tag'], ['<script>a</script>', 'a script tag'], ['javascript:', 'one kind of link'], [' onclick="a"', 'one kind of attribute']]) {
    if (change(text) !== '' && !(kind === 'one kind of attribute' && change(text).trim() === '')) continue;
    // Puts the text into itself, and looks if the filter leaves one behind.
    const isBack = (t) => (kind === 'folder' ? /(?:^|[\\/])\.\.[\\/]/.test(t) : t.includes(text));
    for (let i = 1; i < text.length; i++) if (isBack(change(text.slice(0, i) + text + text.slice(i)))) return kind;
    return kind === 'a script tag' ? kind : null;
  }
  return null;
}

function replacer({ text, pattern, flags = '' }, isAll) {
  if (text !== undefined) return (t) => (isAll ? t.replaceAll(text, '') : t.replace(text, () => ''));
  try {
    const re = new RegExp(pattern.replace(/^\(\?i\)/, ''), [...new Set(`${flags.replace(/[^gims]/g, '').replace('g', '')}${isAll ? 'g' : ''}`)].join(''));
    return (t) => t.replace(re, '');
  } catch {
    return null; // Written for another language
  }
}

// --- Links ---

const ASKS_BEFORE = /(?:indexOf|startsWith|startswith|StartsWith|includes|contains|Contains|HasPrefix|str_starts_with|strn?i?(?:case)?(?:pos|cmp|str)|start_with\?|match\w*|test|search|compile|RegExp|==|!=|\bin|\bnot)\W{0,8}$|(?:strpos|stripos|strncasecmp|HasPrefix|str_starts_with|preg_match|re\.\w+)\s*\([^()\n]{0,60}(?:\([^()\n]{0,60}\)[^()\n]{0,20})?,\s*\W{0,6}$/;
const ASKS_AFTER = /^[^\n'"`]{0,12}['"`/][a-z]{0,4}\)?\s*(?:\.test\(|\.search\(|\.match|\.exec\(|in\b)/;
const BAD_LIST = /(?:bad|block|deny|forbid|unsafe|danger|black|disallow|invalid|evil|illegal|script)\w*\s*(?::\s*[\w[\]<>]+\s*)?=\s*(?:new\s+Set\(|array\(|re\.compile\()?\s*[[({]?[^\][(){};]{0,80}$/i;

function checkLinks({ code }, hit) {
  for (const m of code.matchAll(/(["'`/|(^])((?:\\s\*|\^|\s)*)javascript(\\?:)?(?=["'`/|)\\([])/gi)) {
    const before = code.slice(Math.max(0, m.index - 160), m.index);
    const after = code.slice(m.index + m[0].length, m.index + m[0].length + 60);
    const isAsked = ASKS_BEFORE.test(before) || ASKS_AFTER.test(after) || BAD_LIST.test(before);
    if (!isAsked) continue;
    const { name, body } = functionAround(code, m.index);
    if (!m[3] && !/vbscript/i.test(body)) continue; // A kind of file, such as text/javascript
    // Other kinds of links, or a list of what is allowed
    if (/["'`/|(^]\s*(?:\\s\*|\^)*data\b\\?:?|\bdata\s*\\?:(?=[|)/'"`])/i.test(body) || /https?\b/i.test(body.replace(/\bhttps?:\/\/[\w.-]+/g, ''))) continue;
    // Which links to follow or to change is no question of safety.
    if (/mailto|\btel\\?:|(?:with\??|indexOf|charAt|Prefix|includes|[!=]=)\W{0,4}#["'`]/i.test(body)) continue;
    hit('link-blocklist', m.index, CLEANS.test(name) || /sanit|xss|unsafe/i.test(body) ? 'likely' : 'potential', 'Links that start with "data:" are not refused');
  }
}

// --- Settings ---

// define: { 'process.env': process.env } writes every setting of the building computer into the pages.
function checkSettings(code, hit) {
  if (!/DefinePlugin|EnvironmentPlugin|\bdefine\s*:/.test(code)) return;
  const holdsAll = (value) => {
    if (/^process\.env$|\.\.\.\s*process\.env\b(?!\s*[.[])|Object\.(?:keys|assign|entries)\([^()]*process\.env\s*[,)]/.test(value)) return true;
    const own = /^[A-Za-z_$][\w$]*$/.test(value) ? new RegExp(`\\b${value.replace(/\$/g, '\\$')}\\s*=\\s*([^;\\n]{1,300})`).exec(code)?.[1] ?? '' : value;
    return /\bloadEnv\([^()]*(?:\([^()]*\)[^()]*)?,\s*(?:""|'')\s*\)|\.\.\.\s*process\.env\b(?!\s*[.[])|^process\.env\b(?!\s*[.[])/.test(own);
  };
  for (const m of code.matchAll(/['"]?(?:process\.env|import\.meta\.env)['"]?\s*:\s*(?:JSON\.stringify\(\s*)?((?:process\.env|\{\s*\.\.\.[^{}]{1,200}\}|[A-Za-z_$][\w$]*(?:\([^()]*(?:\([^()]*\)[^()]*)?\))?))(?!\s*[.[])/g)) if (holdsAll(m[1])) hit('settings-in-pages', m.index, 'likely', 'All settings are copied, also those with passwords and keys');
  for (const m of code.matchAll(/EnvironmentPlugin\(\s*((?:Object\.\w+\(\s*process\.env\s*\)|process\.env\b(?!\s*[.[])|\{\s*\.\.\.\s*process\.env\b))/g)) hit('settings-in-pages', m.index, 'likely', 'All settings are copied, also those with passwords and keys');
}
