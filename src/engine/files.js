// What each file in an app is: its language, whether it is a test, and which folders hold code nobody here wrote.
import { withoutComments } from '../checks/text/reading.js';
import { beginsAsLibrary } from './libraries.js';

const LANGUAGES = {
  javascript: 'js jsx mjs cjs',
  typescript: 'ts tsx mts cts',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  html: 'html htm xhtml',
  template: 'ejs hbs handlebars mustache pug jade njk twig jinja jinja2 j2 erb rhtml cshtml razor jsp jspx jspf aspx ascx master ftl ftlh gohtml liquid',
  php: 'php phtml php5',
  python: 'py pyw',
  ruby: 'rb rake',
  java: 'java',
  kotlin: 'kt kts',
  go: 'go',
  rust: 'rs',
  csharp: 'cs',
  swift: 'swift',
  dart: 'dart',
  c: 'c h cc cpp cxx hpp ino',
  scala: 'scala',
  css: 'css scss sass less styl',
  sql: 'sql',
  shell: 'sh bash zsh ps1 bat cmd',
  json: 'json jsonc json5 webmanifest',
  yaml: 'yml yaml',
  config: 'toml ini cfg conf config properties env editorconfig npmrc',
  xml: 'xml csproj fsproj vbproj props targets gradle plist',
  schema: 'prisma graphql gql proto',
  terraform: 'tf tfvars',
  docs: 'md mdx markdown rst txt adoc',
  keys: 'pem key crt cer p12 pfx jks keystore ppk',
  lock: 'lock lockb',
};
const BY_EXT = new Map(Object.entries(LANGUAGES).flatMap(([lang, exts]) => exts.split(' ').map((e) => [e, lang])));

export const LANGUAGE_NAMES = {
  javascript: 'JavaScript', typescript: 'TypeScript', vue: 'Vue', svelte: 'Svelte', astro: 'Astro', html: 'HTML',
  template: 'Templates', php: 'PHP', python: 'Python', ruby: 'Ruby', java: 'Java', kotlin: 'Kotlin', go: 'Go',
  rust: 'Rust', csharp: 'C#', swift: 'Swift', dart: 'Dart', c: 'C/C++', scala: 'Scala', css: 'CSS', sql: 'SQL',
  shell: 'Shell scripts',
};
// Languages that count as program code when sizes and tests are compared.
export const CODE_LANGUAGES = new Set([
  'javascript', 'typescript', 'vue', 'svelte', 'astro', 'php', 'python', 'ruby', 'java', 'kotlin', 'go', 'rust',
  'csharp', 'swift', 'dart', 'c', 'scala',
]);

// Languages SENTINEL cannot read. Their lines are counted, so that a report can say what was not checked.
const UNREAD = new Map(Object.entries({
  Perl: 'pl pm cgi', Elixir: 'ex exs', Erlang: 'erl hrl', Haskell: 'hs lhs', Clojure: 'clj cljs cljc', Lua: 'lua', R: 'r', Julia: 'jl', 'Objective-C': 'mm', 'F#': 'fs fsx',
  'Visual Basic': 'vb bas frm vbs', Groovy: 'groovy', Pascal: 'pas dpr lpr', COBOL: 'cbl cob cpy', Fortran: 'f f77 f90 f95 f03', Ada: 'adb ads', OCaml: 'ml mli', Nim: 'nim', Zig: 'zig',
  Crystal: 'cr', CoffeeScript: 'coffee', ColdFusion: 'cfm cfc', 'Classic ASP': 'asp', Solidity: 'sol', Assembly: 'asm s', Elm: 'elm', Haxe: 'hx', Tcl: 'tcl', GDScript: 'gd', Vala: 'vala',
  Lisp: 'lisp lsp', Scheme: 'scm rkt', ABAP: 'abap', FoxPro: 'prg', 'Jupyter notebooks': 'ipynb',
}).flatMap(([name, exts]) => exts.split(' ').map((e) => [e, name])));

// The name of a language that is not read, or null.
export function unreadLanguage(path, text) {
  const ext = /\.(\w+)$/.exec(path)?.[1].toLowerCase();
  if (ext === 'm') return /^[ \t]*(#import|@interface|@implementation|@import|@protocol)\b/m.test(text) ? 'Objective-C' : 'MATLAB';
  if (ext === 'cls' || ext === 'trigger') return /\b(public|private|global)\s[\w\s]{0,80}\bclass\s+\w+|\btrigger\s+\w+\s+on\b/i.test(text) ? 'Apex' : null;
  if (!ext) return /^#!.*\bperl\b/.test(text) ? 'Perl' : /^#!.*\blua\b/.test(text) ? 'Lua' : null;
  return UNREAD.get(ext) ?? null;
}

// Programs without an ending in their name say in their first line what runs them, such as #!/usr/bin/env node.
export function languageOfFirstLine(text) {
  const by = /^#![^\n]*?\b(node|bun|deno|tsx|ts-node|python|ruby|php|bash|zsh|sh)(?:[\d.]*)\b/.exec(text)?.[1];
  return { node: 'javascript', bun: 'javascript', deno: 'typescript', tsx: 'typescript', 'ts-node': 'typescript', python: 'python', ruby: 'ruby', php: 'php', bash: 'shell', zsh: 'shell', sh: 'shell' }[by] ?? 'other';
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|ico|svg|heic)$/i;
const MEDIA = /\.(mp4|webm|mov|avi|mkv|mp3|wav|ogg|flac|m4a)$/i;
const OTHER_BINARY = /\.(woff2?|ttf|otf|eot|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|war|class|exe|dll|so|dylib|o|a|pyc|pyo|wasm|sqlite3?|db|mdb|psd|ai|sketch|fig|docx?|xlsx?|pptx?|bin|dat|iso|apk|aab|ipa)$/i;

export function languageOf(path) {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (/^(dockerfile|containerfile)(\.|$)|\.dockerfile$/.test(name) && !/\.(pm|py|js|ts|go|rb|php|java|rs|md|txt|tmpl|json|ya?ml)$/.test(name)) return 'docker';
  if (/^\.env(\.|$)|\.env$/.test(name)) return 'env';
  if (/^(gemfile|rakefile)$/.test(name)) return 'ruby';
  if (/^(pipfile|procfile|makefile|\.htaccess|\.gitignore|\.dockerignore|\.npmrc|\.babelrc|\.eslintrc|\.prettierrc|go\.mod|go\.sum)$/.test(name)) return 'config';
  if (/^(license|licence|copying|readme|changelog|authors|notice)(\.|$)/.test(name) && !/\.(js|ts|py|php)$/.test(name)) return 'docs';
  const dot = name.lastIndexOf('.');
  return (dot >= 0 && BY_EXT.get(name.slice(dot + 1))) || 'other';
}

export function assetKind(path) {
  if (IMAGE.test(path) && !/\.svg$/i.test(path)) return 'image';
  if (MEDIA.test(path)) return 'media';
  if (OTHER_BINARY.test(path)) return 'binary';
  return null;
}

// In Java and Kotlin, the folders below the source folder are the name of the package, such as com/example/demo. They say nothing about the code.
const PACKAGE = /(^|\/)(src\/[^/]+\/(?:java|kotlin|scala|groovy)|src(?=\/(?:com|org|net|io|edu|gov|info|dev|me|co|[a-z]{2})\/))\/(?:[^/]+\/)*/i;
const withoutPackage = (path) => (/\.(java|kt|scala|groovy)$/i.test(path) ? path.replace(PACKAGE, '$1$2/') : path);

export function isTestPath(fullPath) {
  const path = withoutPackage(fullPath);
  return /(^|\/)(tests?|__tests__|specs?|e2e|cypress|playwright|__mocks__|mocks?|__fixtures__|fixtures|testdata|testing|test-utils|benchmarks?|\.storybook|\.maestro)\//i.test(path)
    || /(^|\/)(\w+[-_.])?fixtures?\.[a-z]+$|[a-z]Fixtures?\.[a-z]+$/.test(path)
    || /(^|\/)[a-z]+test\/[^/]+\.go$/.test(path) // Go keeps helpers for tests in folders such as "httptest"
    || /(^|\/)(test_[^/]+|tests?|conftest)\.py$/i.test(path)
    || /[._-](test|spec|cy|e2e|stories|mock)\.[a-z]+$/i.test(path)
    || /(^|\/)mock[-_.]?([sS]erver|[aA]pi|[bB]ackend)\.[a-z]+$/.test(path) // MockServer.ts can be a part of the app that people use.
    || /(Test|Tests|Spec|IT)\.(java|kt|cs|php|scala|swift)$/.test(path)
    || /(^|\/)src\/(\w+Test|test\w+)\//.test(path);
}

export function isExamplePath(path) {
  return /(^|\/)(examples?|samples?|demos?|docs?|documentation|templates?-?examples?)\//i.test(withoutPackage(path));
}

// Sample records that fill an empty database.
export function isSampleData(path) {
  return /(^|\/)_?(seed(er)?s?|fixtures?|dummy|mock|fake|sample)([-_.][^/]*)?(\/|\.\w+$)|(^|\/)_data\/|[-_.]test[-_]?(db|database|data|users?)\.\w+$/i.test(path);
}

export const LOCK_FILES = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|poetry\.lock|pipfile\.lock|uv\.lock|pdm\.lock|gemfile\.lock|cargo\.lock|go\.sum|packages\.lock\.json|pubspec\.lock|podfile\.lock|gradle\.lockfile|mix\.lock|flake\.lock|deno\.lock)$/i;

const INSTALLED = new Set(['node_modules', 'bower_components', 'jspm_packages', 'site-packages', 'pods', '.gradle', '.m2', '.bundle', '.yarn', '.pnpm-store', 'vendor', 'third_party', 'third-party', 'thirdparty', '3rdparty', 'carthage']);
const TOOL_FOLDERS = new Set(['.git', '.svn', '.hg', '.idea', '.vs', '__macosx']);
const OUTPUT = new Set(['.next', '.nuxt', '.output', '.svelte-kit', '.angular', '.turbo', '.cache', '.parcel-cache', '.cxx', '.vercel', '.netlify', '.serverless', '.expo', '.dart_tool', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.nyc_output', 'coverage', 'htmlcov', 'storybook-static', 'deriveddata', '.cxx', '.externalnativebuild', 'xcuserdata']);
// These names are only build output when they sit next to a file that produces them.
const OUTPUT_NEXT_TO = {
  dist: /^(package\.json|setup\.py|pyproject\.toml|angular\.json|build\.xml)$/,
  build: /^(package\.json|setup\.py|pyproject\.toml|build\.gradle(\.kts)?|build\.xml|cmakelists\.txt|pubspec\.yaml)$/,
  out: /^(package\.json|next\.config\.\w+)$/,
  target: /^(pom\.xml|cargo\.toml|build\.sbt)$/,
  bin: /\.(cs|fs|vb)proj$/,
  obj: /\.(cs|fs|vb)proj$/,
};

// Decides which folders to leave out, from the list of all paths. copied: folders that hold a well-known library or system, see copied.js.
export function foldersToSkip(paths, copied = new Set()) {
  const siblings = new Map();
  const venvs = new Set();
  for (const p of paths) {
    const cut = p.lastIndexOf('/');
    const dir = cut < 0 ? '' : p.slice(0, cut);
    const name = p.slice(cut + 1).toLowerCase();
    if (name === 'pyvenv.cfg') venvs.add(dir);
    if (!siblings.has(dir)) siblings.set(dir, []);
    siblings.get(dir).push(name);
  }
  const cache = new Map();
  const classify = (dir) => {
    if (cache.has(dir)) return cache.get(dir);
    const cut = dir.lastIndexOf('/');
    const parent = cut < 0 ? '' : dir.slice(0, cut);
    const above = dir === '' ? null : parent === '' ? null : classify(parent);
    const name = dir.slice(cut + 1).toLowerCase();
    let result = above;
    if (!above && dir) {
      if (TOOL_FOLDERS.has(name)) result = { dir, kind: 'tool' };
      else if (INSTALLED.has(name) || /\.(?:xc)?framework$/.test(name) || venvs.has(dir)) result = { dir, kind: 'installed' };
      else if (copied.has(dir)) result = { dir, kind: 'copied' };
      else if (OUTPUT.has(name)) result = { dir, kind: 'output' };
      else if (OUTPUT_NEXT_TO[name] && (siblings.get(parent) ?? []).some((s) => OUTPUT_NEXT_TO[name].test(s))) result = { dir, kind: 'output' };
    }
    cache.set(dir, result);
    return result;
  };
  return (path) => {
    const cut = path.lastIndexOf('/');
    return cut < 0 ? null : classify(path.slice(0, cut));
  };
}

const LIBRARY_NAME = /(^|\/)(jquery|bootstrap|popper|angular|vue|react|react-dom|lodash|underscore|backbone|moment|dayjs|d3|chart|three|leaflet|swiper|slick|owl[.-]?carousel|aos|gsap|tweenmax|select2|datatables?|sweetalert2?|toastr|modernizr|normalize|reset|font-?awesome|all|animate|materialize|bulma|foundation|semantic|codemirror|tinymce|ckeditor|quill|highlight|prism|socket\.io|axios|handlebars|knockout|require|zepto|hammer|isotope|masonry|lightbox|magnific-popup|wow|typed|particles|parallax|waypoints|counterup|html5shiv|respond|fullcalendar|flatpickr|pikaday|cropper|dropzone|plyr|video)([.-][\w.-]*)?\.(js|css)$/i;

// What tools write at the top of the files they make. "The id is auto-generated" in somebody's own code does not count, and neither does @GeneratedValue.
const MADE_BY_TOOL = [
  /^[^\w\n]*(?:@generated\b|<auto-?generated)/im,
  /^[ \t]*@(?:\w+\.)*Generated\b/m,
  /^[^\w\n]*(?:(?:(?:this|the) )?(?:file|code|class|module|source|commands|mocks)\b[^.\n]{0,60}?\b)?(?:auto(?:matically)?[- ]?)?generated (?:by (?!hand)|from |with |using |code\b|file\b)/im,
  /^[^\w\n]*(?:this|the) (?:file|code|class|module|source)\b.{0,60}\bauto(?:matically)?[- ]?generated\b/im,
  /^[^\w\n]*auto(?:matically)?[- ]?generated[^\w\n]*$/im,
  /\bDO NOT (?:EDIT|MODIFY)\b/,
  /\bdo not (?:edit|modify) (?:(?:this|the) (?:file|code|class)\b|(?:it )?(?:manually|directly|by hand)\b)/i,
];
// The first files of a new app come from a tool, too, but from then on people write in them. The settings of every Django app begin with "Generated by 'django-admin startproject'".
const ONLY_STARTED = /\bgenerated (?:by|with|using|from) (?:the )?["'`]?(?:django-admin|python3? manage|manage\.py|startproject|startapp|rails (?:new|generate)|composer create|laravel new|(?:(?:npx|npm|yarn|pnpm) )?(?:create|init)[- ]\w|nest new|express[- ]generator|ng new|angular cli|vue cli|flutter create|cookiecutter|spring initiali[sz]r|start\.spring|yeoman|visual studio)/i;
function isMadeByTool(head) {
  return MADE_BY_TOOL.some((pattern) => {
    const m = pattern.exec(head);
    if (!m) return false;
    const before = head.slice(0, m.index);
    const line = head.slice(before.lastIndexOf('\n') + 1, m.index + m[0].length);
    if (/^[^\n]*["'`=(][^\n]*(?:\/\/|\/\*|#|\bDO NOT\b)/i.test(line) && !/^\s*(?:\/\/|\/?\*|#|"""|''')/.test(line)) return false; // A script that writes this line into other files
    if (/not (?:edit|modify)/i.test(m[0]) && /\.env\b|environment variables?\b/i.test(head)) return false; // Settings that are meant to be changed in another place
    // Below the first lines of code, "Generated by …" is about one function.
    if (/^[^\w\n]*(?:auto(?:matically)?[- ]?)?generated\b/i.test(line) && before.replace(/\/\*[^]*?(?:\*\/|$)|(?:\/\/|#).*|(?:"""[^]*?(?:"""|$))|<\?php|(['"])use strict\1;?/g, '').trim()) return false;
    // "… the compiled file\n generated by the artisan command" goes on with a sentence about something else.
    return !(/^[^\w\n]*generated\b/i.test(line) && /(?:\b[a-z']+[ ,]+){3,}[a-z']+,?[ \t]*\r?\n$/i.test(before) && !/\b(?:file|code|class|module|source)\b[^.\n]*\b(?:is|was|are|were|been|automatically)[ \t]*\r?\n$/i.test(before));
  });
}

// Says why a file is not somebody's own work, or null when it is.
// Libraries say in their first comment which version they are, under which licence and where they come from. With /*! that comment even stays when the file is made smaller.
// "main.js" and the like come with many page templates too, but people go on writing in those.
const OWN_NAME = /(^|\/)(?:main|apps?|index|scripts?|custom[\w-]*|site|styles?|theme|global|common|functions|dashboard|admin|login|home)\.(?:js|css)$/i;
// The usual words about a licence name a version and an address too, but those are of the licence.
const LICENCE_WORDS = /https?:\/\/(?:www\.)?(?:apache|opensource|gnu|mozilla|creativecommons|spdx|eclipse|unlicense)\.org\S*|\bLicen[cs]e,?\s+(?:version|v\.?)\s*\d[\d.]*|\bversion\s+\d[\d.]*\s+of\s+the\b|\b(?:A?GPL|LGPL|MPL|EPL|Apache|BSD|CC[ -]BY)\S*[ -]v?\d[\d.]*/gi;
const GIVEN_FOLDER = /(^|\/)(?:assets?|public|static|resources|webapp|webcontent|wwwroot|webroot|libs?|vendors?|plugins?|third-?party|js|javascripts?|scripts|css|dist)\//i;
// hasTools: a package.json stands above the file. Then its own code can carry such a comment too.
export function saysItIsLibrary(path, text, hasTools = false) {
  if (OWN_NAME.test(path) || (hasTools && (/(^|\/)src\//.test(path) || !GIVEN_FOLDER.test(path)))) return false;
  // The first lines of many libraries ask how the page loads its scripts. Nobody does that in the scripts of an app.
  if (GIVEN_FOLDER.test(path) && /\bdefine\.amd\b/.test(text.slice(0, 1500))) return true;
  const [, mark, written] = /^[\s;]*(?:(?:['"]use strict['"]|@charset "[\w-]+");?\s*)?\/\*([!*]?)([\s\S]{15,1800}?)\*\//.exec(text.slice(0, 2600)) ?? [];
  if (!written || /\b(?:Theme|Plugin) Name\s*:/.test(written)) return false;
  const comment = written.replace(LICENCE_WORDS, ' licence ');
  const hasVersion = /\bv(?:er(?:sion)?)?[.:\s]*\d+\.\d+|\b\d+\.\d+\.\d+\b/i.test(comment);
  const hasLicence = /licen[cs]e|copyright|\(c\)|©|\bMIT\b|\bGPL\b/i.test(comment);
  const hasPage = /https?:\/\/(?!localhost|127\.)|\b[\w-]+\.(?:com|net|org|io|dev)\/\w/i.test(comment);
  return hasLicence && (mark === '!' ? hasVersion || hasPage : hasVersion && hasPage);
}

const PUT_TOGETHER = /\(function(?:\s+\w+)?\(\w,\s*\w,\s*\w\)\s*\{\s*function\s+\w\(\w,\s*\w\)|\{\s*(?:\d+|"[^"\n]{1,80}")\s*:\s*\[function\s*\(require,\s*module,\s*exports\)/;

export const TRANSLATIONS = 'translated texts';
// resources/lang/de/orders.php: a list of texts and nothing else. An app in fifty languages has thousands of them.
const TRANSLATED = /(?:^|\/)(?:lang|languages?|locales?|translations?|i18n)\/(?:[\w.@-]+\/)*[\w.@-]+\.php$/i;
const ONLY_TEXTS = /^\s*<\?php\s+(?:declare\([\w=\s]*\);\s*)?return\s*(?:\[|array\s*\()[\w\s'=>,.()[\]-]*;?\s*(?:\?>\s*)?$/;
const isTranslated = (path, text) => TRANSLATED.test(path) && ONLY_TEXTS.test(withoutComments(text, 'php').replace(/'(?:[^'\\]|\\[^])*'|"(?:[^"\\$]|\\[^]|\$(?![\w{]))*"/g, "''"));

// public/plugins/wangeditor-5.1.23/index.js
const VERSIONED_FOLDER = /(^|\/)(?:assets?|public|static|resources|webapp|webcontent|wwwroot|webroot|web)\/(?:[^/]+\/)*[a-z][\w.]*(?:-[a-z]\w*)*[-_@]v?\d+\.\d+(?:\.\d+)*\/(?:[^/]+\/)*[^/]+\.(?:m?js|cjs|css)$/i;

export function notHandWritten(path, text, hasTools = false) {
  if (/[.-]min\.(js|css|mjs)$/i.test(path) || /\.(bundle|chunk)\.(js|css)$/i.test(path) || /\.map$/i.test(path)) return 'compressed file';
  if (/\.html?$/i.test(path) && text.length < 1000 && /<title>\s*403 Forbidden\s*<\/title>|Directory access is forbidden/i.test(text)) return 'only hides the list of files';
  if (/(^|\/)(windows|linux)\/(runner|flutter)\/[^/]+\.(cc|cpp|h)$/.test(path)) return 'made by Flutter';
  if (!/\.(js|mjs|cjs|css|ts|jsx|tsx|py|php|java|go|cs|rb|kt|dart|rs|c|h|cc|cpp|cxx|hpp|swift|scala)$/i.test(path)) return null;
  const head = text.slice(0, 1500);
  if (isMadeByTool(head) && !ONLY_STARTED.test(head) && !/create[- ]react[- ]app|bootstrapped/i.test(head)) return 'generated file';
  if (/\bmoduleOverrides\b/.test(text) && /\bHEAPU8\b/.test(text)) return 'generated file'; // C++ that Emscripten turned into JavaScript
  if (/\.(js|mjs|cjs)$/i.test(path) && PUT_TOGETHER.test(text.slice(0, 4000))) return 'generated file'; // Browserify
  if (isTranslated(path, text)) return TRANSLATIONS;
  if (/service-?worker\.[jt]s$/i.test(path) && /This optional code is used to register a service worker|In production, we register a service worker to serve assets/.test(head)) return 'made by Create React App';
  if (/(?:^|\/)(?:ace|(?:mode|theme|worker|ext|keybinding|snippets?)-[\w-]+)\.js$/.test(path) && /\bace\.(?:define|require)\(|\bdefine\(\s*["']ace\//.test(text)) return 'copy of a library'; // The Ace editor
  if (LIBRARY_NAME.test(path) && (text.length > 30000 || /@license|\(c\)|copyright|licensed under|^\s*\/\*!/i.test(head))) return 'copy of a library';
  if (/\.(js|mjs|cjs|css)$/i.test(path) && (beginsAsLibrary(text) || saysItIsLibrary(path, text, hasTools) || VERSIONED_FOLDER.test(path))) return 'copy of a library';
  if (/\.(js|mjs|cjs|css)$/i.test(path) && text.length > 4000) {
    let newlines = 0;
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) newlines++;
    if (text.length / (newlines + 1) > 350) return 'compressed file';
  }
  return null;
}
