// HTML pages, templates and stylesheets inside the app.
import { TYPED } from '../typed-by-people.js';
import { handedOver } from '../hand-over.js';
import { closer, closing, replaceComments, replaceParts } from '../text/reading.js';
import { examineParts, findScript, whyEmpty, whyNothingAdded, wiringOf } from '../unfinished/pages.js';
import { findMissingPages, linksInTemplate } from '../unfinished/routes.js';
import { findMissingPictures } from '../unfinished/pictures.js';
import { findStranded } from '../unfinished/one-browser.js';
import { findOpenSignIns } from '../unfinished/sign-in.js';
import { examineAttributes, findOwnDisk } from './attributes.js';
import { examineContents, findSameTitles } from './contents.js';
import { examineTemplate, findNeverShown, isPythonTemplate } from './frames.js';
import { findMissingLibraries } from './libraries.js';
import { examineLooks } from './looks.js';
import { isShell } from './shell.js';
import { comparePages, scriptsOf } from './page-scripts.js';
import { examinePage, parsePage, phonePages, textOf, withoutTemplateCode } from './examine.js';

const PAGE_LANGS = /^(html|template|php|vue|svelte|astro)$/;
// Templates that make another kind of file: for search engines, news readers or pictures.
// site.conf.j2, tables.sql.erb: templates of other files
const OTHER_FILE = /\.(?:conf|ya?ml|json|ini|cfg|service|sh|env|toml|xml|sql|txt|properties|md|csv|js|ts|css|py|rb|php)\.(?:j2|jinja2?|erb|ejs|hbs|mustache|twig|tmpl|tpl)$/i;
const NO_PAGE = /^(?:OpenSearchDescription|rss|feed|urlset|sitemapindex|svg)$/;
const IS_MAIL = /(^|\/)(e?mails?|newsletters?|mjml|notifications?)[\w-]*(\/|\.)/i;
const TRACKERS = [
  [/google-analytics\.com|googletagmanager\.com|\bgtag\(\s*['"]config|react-ga4?['"]|(?<![\w-])G-[A-Z0-9]{8,12}\b|(?<![\w-])UA-\d{6,}-\d/, 'Google Analytics'],
  [/connect\.facebook\.net|\bfbq\(\s*['"]init/, 'Meta (Facebook) Pixel'],
  [/static\.hotjar\.com|\bhjid\b|react-hotjar/, 'Hotjar'],
  [/clarity\.ms\/tag/, 'Microsoft Clarity'],
  [/analytics\.tiktok\.com/, 'TikTok Pixel'],
  [/cdn\.segment\.com|@segment\/analytics/, 'Segment'],
  [/cdn\.mxpnl\.com|mixpanel-browser/, 'Mixpanel'],
  [/fullstory\.com\/s\/fs|@fullstory\/browser/, 'FullStory'],
  [/snap\.licdn\.com/, 'LinkedIn Insight'],
  [/sc-static\.net\/scevent/, 'Snapchat Pixel'],
];
const CONSENT = /cookie-?consent|cookie-?banner|cookiebot|onetrust|osano|usercentrics|klaro|tarteaucitron|iubenda|termly|consent[_-]?(mode|manager|banner)|\bgtag\(\s*['"]consent|react-cookie-consent|GDPR/i;
// Ways to switch off cleaning in template languages: [languages, pattern, how it is written]
const RAW = [
  [/\.(ejs)$/, /<%-(?!\s*(?:include|partial|contentFor|body|-?%>|JSON\.stringify|await include))([^%]{1,500}?)-?%>/g, '<%- %>'],
  [/\.(hbs|handlebars|mustache)$/, /\{\{\{(?!\s*(?:body|>|content|yield))([^{}]{1,500})\}\}\}/g, '{{{ }}}'],
  [/\.(njk|twig|jinja2?|j2|html|htm|swig)$/, /\{\{([^{}]{1,500}?)\|\s*(?:safe|raw)\b[^{}]{0,300}\}\}/g, '|safe'],
  [/\.blade\.php$/, /\{!!((?:(?!\{!!|!!\})[\s\S]){1,1000})!!\}/g, '{!! !!}'],
  [/\.vue$/, /\bv-html\s*=\s*"([^"]+)"/g, 'v-html'],
  [/\.svelte$/, /\{@html\s([^}]{1,500})\}/g, '{@html}'],
  [/\.(pug|jade)$/, /(?:!\{([^{}]{1,500})\}|^[ \t]*[\w.#-]*!=(.+)$)/gm, '!='],
  [/\.(cshtml|razor)$/, /@\(?Html\.Raw\(((?:[^()]|\([^()]*\)){1,500})\)|\(MarkupString\)\s*\(?([\w.@?[\]"]+)/g, 'Html.Raw'],
  [/\.(erb|rhtml)$/, /<%==([^%]{1,500})%>|<%=\s*raw[\s(]([^%]{1,500})%>|<%=([^%"']{1,500}?)(?<!\.(?:to_json|inspect))\.html_safe\s*-?%>/g, 'raw'],
  [/\.html$/, /\bth:utext\s*=\s*"([^"]+)"/g, 'th:utext'],
  [/\.html$/, /\[\(\s*\$\{([^{}\n]{1,300})\}\s*\)\]/g, '[(${ })]'],
  [/\.html$/, /\bng-bind-html\s*=\s*"([^"]+)"/g, 'ng-bind-html'],
  [/\.ftl$/, /\$\{([^{}!?\n]{1,300})(?:![^{}?\n]{0,200})?\}/g, '${ } and without ?html'],
  [/\.jsp[xf]?$/, /<%=(?=[^%"]*\w\.get\w+\(\))([^%"]{1,500}?);?\s*%>/g, '<%= %>'],
  [/\.(?:aspx|ascx|master)$/, /<%=\s*([\w.[\]]+\.\w+)\s*;?\s*%>|<%#\s*((?:Eval|Bind|DataBinder\.Eval)\([^%]*?\))\s*%>/g, '<%= %>'],
];
// What JSP, ASPX and older FreeMarker pages show is never cleaned. Only words that people typed matter there: names, comments, messages.
const NOT_CLEANED = /\.(?:jsp[xf]?|aspx|ascx|master|ftl)$/;
// FreeMarker cleans the values when the page or the app says that it makes HTML. The login pages of Keycloak always do.
const FREEMARKER_CLEANS = /<#escape\b|output_format\s*=|<#outputformat\b|<#autoesc\b|HTMLOutputFormat|setAutoEscapingPolicy|\bkcSanitize\b|@layout\.registrationLayout\b|\bproperties\.kc[A-Z]/;
// msg("welcomeText") shows a text of the app itself.
const OWN_TEXT = /^[\w.@]+\(\s*(?:"[^"]*"|'[^']*')\s*\)$/;
// {{ price|floatformat|safe }}: filters that leave nothing dangerous.
const CLEANED = /\|\s*(?:e|bleach\w*|striptags|int|float\w*|length|urlencode|date|time\w*|number_format|intcomma|slugify)\b/;
// {{ _('Set to <b>0</b> (off)')|safe }}: the app's own text. Values with a name, as in _('%(n)s days', n=days), are cleaned while they are put in.
const isTranslated = (value) => /^(?:_|\w*gettext)\(\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*(?:,\s*\w+\s*=(?!=)[^()]*)?\)$/s.test(value);
// Input that a template reads by itself: {{ request.args.q|safe }}, {!! request('q') !!}
const OWN_INPUT = /\brequest\.(?:args|form|values|GET|POST|cookies|query|params|get\(|query_params)|\breq\.(?:query|body|params)\b|\$_(?:GET|POST|REQUEST|COOKIE)\b|\brequest\(\s*["']|\bRequest(?:::(?:input|get|query)|\.(?:Query|Form|QueryString|Params)\b)|\bapp\.request\b|\$\{\s*param\b|\bparams\[/;

// Names of the pages that other pages take over: {% extends "store/main.html" %}
const takenOver = (project) => project.ask('pages that others take over', () => new Set(project.files.flatMap((f) => (/^(?:html|template)$/.test(f.lang) ? [...f.text.matchAll(/\{%[-+]?\s*extends\s+["']([^"'\n]+)["']/g)].map((m) => m[1].split('/').at(-1)) : []))));

// Pages that a framework works through before anybody sees them
const WOVEN = /\.(?:component|page|dialog|modal|directive|tpl|tmpl|partial|template|view)\.html?$/i;
const WOVEN_IN = /<[^<>]*\s(?:th:\w+|ng-\w+|uib-\w+|\*ng\w+|\(\w+\)|\[\(?\w[\w.]*\)?\]|v-\w+|x-data|hx-\w+|data-ng-\w+)\s*(?:=|>|\s)|^[ \t]*@(?:if|for|switch) \(/im;

// Flutter adds these files, and the setting for small screens, when it builds the web version.
const MADE_BY_FLUTTER = /(^|\/)(flutter|flutter_bootstrap|flutter_service_worker|main\.dart)\.js$/;

export default {
  id: 'pages',
  surface: 'Web pages, templates and styles',
  fields: ['accessibility', 'web', 'completeness', 'privacy', 'security', 'performance'],
  notApplicable: 'The app has no web pages, templates or styles.',
  applies: (project) => project.files.some((f) => PAGE_LANGS.test(f.lang) || f.lang === 'css' || /\.(jsx|tsx)$/.test(f.path)),

  async run({ project, report }) {
    const pages = project.files.filter((f) => PAGE_LANGS.test(f.lang) && !f.isTest && !f.isLive).sort((a, b) => Boolean(a.isExample) - Boolean(b.isExample)); // Another check reads the live pages.
    const hasIconFile = [...project.paths].some((p) => /(^|\/)(favicon|icon|apple-icon|apple-touch-icon)[\w.-]*\.(ico|png|svg|tsx?|jsx?)$/i.test(p));
    const inApp = pagesInApps(project);
    const onPhones = phonePages(report);
    const hasServer = answersForms(project);
    const answers = (target, method, file) => isAnswered(project, target, method, file, hasServer);
    const links = new Map(); // The links in templates, by file
    const withScripts = [];
    const repeated = createRepeated();
    let hasTop = false;
    for (const file of pages) {
      const hit = (rule, where, certainty, note, secrets, more) => {
        const finding = { rule, file: file.path, line: typeof where === 'number' ? where : where.line, certainty, note, secrets, ...more };
        if (!repeated.take(finding)) onPhones.report(finding);
      };
      findRawHtml(file, project, report);
      if (IS_MAIL.test(file.path) || OTHER_FILE.test(file.path) || /\.(pug|jade|cshtml|razor|liquid)$/.test(file.path) || NO_PAGE.test(/<([A-Za-z][\w:-]*)/.exec(file.text)?.[1] ?? '')) continue;
      const isTemplate = file.lang !== 'html' || /\{\{|\{%|<%/.test(file.text);
      let source = isTemplate ? withoutTemplateCode(file.text) : file.text;
      if (file.lang === 'vue') source = onlyMarkup(source);
      if (file.lang === 'svelte' || file.lang === 'astro') source = quoteValues(onlyMarkup(source.replace(/^---[\s\S]*?\n---/, (m) => m.replace(/[^\n]/g, ' ')), true));
      const page = parsePage(source, file.text);
      links.set(file.path, linksInTemplate(page, textOf));
      const isSpa = /<(div|main)\s+id=["'](root|app|__next|___gatsby|q-app|svelte)["']|<app-root|<div id="?mount/i.test(source);
      const isWoven = isTemplate || WOVEN.test(file.path) || WOVEN_IN.test(file.text);
      const wiring = wiringOf(file, project, { isTemplate: isWoven });
      const parts = examineParts(page, hit, { file, project, wiring, isTemplate: isWoven, hasServer, answers });
      if (/^(?:html|template|php)$/.test(file.lang)) {
        examineAttributes(page, hit, { isTemplate });
        examineContents(page, hit, { isTemplate, isWoven: isWoven && WOVEN_IN.test(file.text), usesScripts: /<script\b/i.test(file.text) });
      }
      if (isPythonTemplate(file, project)) examineTemplate(file, project, hit);
      if (/^(?:html|template|php)$/.test(file.lang)) withScripts.push({ project, file, page, isTemplate: isWoven || file.lang !== 'html', isUnsure: wiring.isUnsure, hasOthers: wiring.others.length > 0, hasImportMap: /<script\b[^>]*\bimportmap\b/i.test(file.text), scripts: scriptsOf(file, project, (source) => findScript(source, file, project)) });
      examinePage(page, hit, { isTemplate, isSpa, hasIconFile, isInApp: inApp(file), path: file.path, isDeadLink: parts.isDeadLink });
      const empty = (file.lang === 'html' ? whyEmpty(file.text, page, { hasScripts: project.packages.length > 0 }) : null) ?? (isTemplate ? whyNothingAdded(file.text, { isFrame: takenOver(project).has(file.name) }) : null);
      if (empty && !isMeantToBeEmpty(file)) hit('empty-page', 1, 'confirmed', empty);
      onPhones.count(page);
      if (page.isFull && page.hasHead) hasTop = true;
      if (isSpa && !/<h1[\s>]|(component|as|variant)=["']h1["']|level=\{1\}|createElement\(\s*['"]h1/.test(project.codeText)) hit('no-main-heading', 1, 'likely', 'No h1 was found in the whole app');
      if (file.lang === 'html' && !isTemplate) findBrokenLinks(page, file, project, hit);
    }
    repeated.finish(report);
    onPhones.finish();
    if (!hasTop && project.hasPackage('next')) checkNext(project, report);
    for (const file of project.files) if (!file.isTest) findHiddenFocus(file, report);
    findTrackers(project, report);
    findPrivacyPage(project, report);
    findMissingPages(project, report, links);
    findOpenSignIns(project, report);
    findStranded(project, report);
    findMissingPictures(project, report);
    findOwnDisk(project, report);
    comparePages(project, withScripts, report);
    findNeverShown(project, report);
    // Another check reads what live pages say. How they look and what they load belongs to their styles and scripts.
    const live = project.files.filter((f) => f.isLive && f.lang === 'html').map((file) => ({ project, file, page: parsePage(file.text), isTemplate: false, isUnsure: false, scripts: scriptsOf(file, project, (source) => findScript(source, file, project)) }));
    const all = [...withScripts, ...live];
    findMissingLibraries(project, all, report);
    findSameTitles(project, [...withScripts, ...live.filter((p) => isShell(p.file.text))], report);
    examineLooks(project, all, report);
  },
};

// The top and the bottom of a site stand in every page. A gap in there is told once, with the number of pages.
const ON_EVERY_PAGE = new Set(['broken-import', 'broken-link', 'dead-button', 'dead-form', 'dead-link', 'missing-image', 'placeholder-image', 'placeholder-text']);
function createRepeated() {
  const known = new Map(); // What was found → { file, findings, others }
  return {
    take(finding) {
      if (!ON_EVERY_PAGE.has(finding.rule) || !finding.note) return false;
      const key = [finding.rule, finding.certainty, finding.title ?? '', finding.note].join('|');
      const same = known.get(key);
      if (!same) known.set(key, { file: finding.file, findings: [finding], others: new Set() });
      else if (same.file === finding.file) same.findings.push(finding);
      else same.others.add(finding.file);
      return true;
    },
    finish(report) {
      for (const { findings, others } of known.values()) for (const [i, f] of findings.entries()) report(i || !others.size ? f : { ...f, note: `${f.note}. ${others.size === 1 ? 'One more page has' : `${others.size} more pages have`} the same gap` });
    },
  };
}

// google1234.html proves to a search engine who owns the site, and _blank.html is a frame for something else.
const isMeantToBeEmpty = (file) => /(^|\/)(?:google[\da-f]{8,}|[\da-f]{16,}|pinterest-\w+|yandex_\w+|BingSiteAuth|_?blank|empty|index)\.html?$/i.test(file.path) && !/(^|\/)index\.html?$/i.test(file.path);

// Whether something in the app could take what a form sends.
function answersForms(project) {
  return Boolean(project.endpoints?.length) || project.files.some((f) => !f.isTest && (/^(?:php|python|ruby|java|kotlin|csharp|go|rust|scala)$/.test(f.lang) || /\.(?:jspx?|aspx?|cshtml|erb)$/.test(f.path)))
    || project.hasPackage('express', 'koa', 'fastify', 'hono', '@nestjs/core', 'next', 'nuxt', '@sveltejs/kit', '@remix-run/node', 'astro', 'gatsby');
}

// Whether the address in action="…" exists: true, false, 'elsewhere' without a server in the project, or null when that cannot be told.
function isAnswered(project, target, method, file, hasServer) {
  if (project.incomplete || !target || /[{}$<%]/.test(target)) return null;
  const path = normalise((target.startsWith('/') || !file.dir ? '' : `${file.dir}/`) + target.replace(/^\//, ''));
  if (path === null) return null;
  if ([path, `public/${path}`, `static/${path}`, `${path}.html`, `${path}/index.html`, `${path}/index.php`].some((p) => project.paths.has(p)) || [...project.paths].some((p) => p.endsWith(`/${path}`))) return true;
  if (!target.startsWith('/') && loadersOf(project, file).some((dir) => project.paths.has(normalise((dir ? `${dir}/` : '') + target)))) return true;
  if (/\.(?:php\d?|aspx?|jspx?|cgi|pl|py|rb|html?)$/i.test(path)) return isRewritten(project) ? null : false;
  return hasServer ? null : 'elsewhere';
}

// The folders of the pages that load a part, such as parts/menu.php: the browser looks for the addresses in it from there.
function loadersOf(project, file, seen = new Set()) {
  if (!/^(?:php|template)$/.test(file.lang) || seen.has(file)) return [];
  seen.add(file);
  if (!loads.has(project)) {
    const byName = new Map();
    for (const f of project.files) if (/^(?:php|template|html)$/.test(f.lang)) for (const m of f.text.matchAll(LOADS)) (byName.get(m[1]) ?? byName.set(m[1], new Set()).get(m[1])).add(f);
    loads.set(project, byName);
  }
  return [...loads.get(project).get(file.name) ?? []].flatMap((f) => [f.dir, ...loadersOf(project, f, seen)]);
}
const loads = new WeakMap(); // For each app: the name of a part → the files that load it
const LOADS = /\b(?:include|require)(?:_once)?\b[^;\n]{0,200}?([\w.-]+\.(?:php|phtml|inc|tpl|html?))['"]/g;

const isRewritten = (project) => project.all.some((f) => /(^|\/)(?:\.htaccess|nginx\.conf|web\.xml|web\.config|vercel\.json|netlify\.toml|_redirects|firebase\.json)$/.test(f.path) && /rewrite|servlet-mapping|url-pattern|redirect/i.test(f.text));

// Pages that a phone app brings along and shows itself. No search engine ever sees them.
function pagesInApps(project) {
  const xcode = project.all.filter((f) => f.name === 'project.pbxproj').map((f) => ({ top: f.path.replace(/(^|\/)[^/]+\.xcodeproj\/project\.pbxproj$/, '$1'), text: f.text }));
  const isCordova = project.hasPackage('cordova-android', 'cordova-ios', '@capacitor/core') || project.all.some((f) => f.name === 'config.xml' && /cordova\.apache\.org/.test(f.text));
  return (file) => /(^|\/)src\/main\/assets\//.test(file.path) || (isCordova && /(^|\/)www\//.test(file.path)) || xcode.some((x) => file.path.startsWith(x.top) && x.text.includes(file.name));
}

// Keeps the markup of a component file. Scripts and styles become spaces.
function onlyMarkup(text, whole = false) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  const out = replaceParts(replaceParts(text, /<script\b/gi, /<\/script>/gi, blank), /<style\b/gi, /<\/style>/gi, blank);
  if (whole) return out;
  const start = out.search(/<template\b/i);
  const end = out.lastIndexOf('</template>');
  if (start < 0 || end < 0) return blank(out);
  const open = out.indexOf('>', start) + 1;
  return blank(out.slice(0, open)) + out.slice(open, end);
}

// onclick={() => close()} and role={isBad ? 'alert' : 'status'}, as Svelte and Astro write them: with quotation marks around the values, the page can be read as HTML.
function quoteValues(text) {
  let out = '';
  let done = 0;
  const take = (from, to, mark) => {
    out += text.slice(done, from) + mark + text.slice(from, to).replace(/"/g, "'") + mark;
    done = to;
  };
  for (const tag of text.matchAll(/<[A-Za-z][\w:.-]*/g)) {
    let i = tag.index + tag[0].length;
    let quote = null;
    if (tag.index < done) continue;
    for (; i < text.length && (quote || text[i] !== '>'); i++) {
      if (text[i] === quote) quote = null;
      else if (!quote && /["']/.test(text[i])) quote = text[i];
      else if (text[i] === '{') {
        const end = closing(text, i);
        if (end < 0) break;
        take(i, end + 1, !quote && text[i - 1] === '=' ? '"' : '');
        i = end;
      }
    }
  }
  return out + text.slice(done);
}

function findRawHtml(file, project, report) {
  if (file.path.endsWith('.ftl') && (IS_MAIL.test(file.path) || FREEMARKER_CLEANS.test(file.text) || project.ask('freemarker cleans', (code) => FREEMARKER_CLEANS.test(code)))) return;
  for (const [name, pattern, how] of RAW) {
    if (!name.test(file.path)) continue;
    for (const m of file.text.matchAll(pattern)) {
      const value = (m[1] ?? m[2] ?? m[3] ?? '').trim();
      if (!value || CLEANED.test(value) || isTranslated(value) || /sanitize|purify|escape|JSON|csrf|asset|url\(|icon|svg|i18n|translate|\bt\(|csp|nonce|messages?\.\w*html/i.test(value)) continue;
      if (NOT_CLEANED.test(file.path) && (!TYPED.test(value) || (file.path.endsWith('.ftl') && OWN_TEXT.test(value)))) continue;
      const shown = value.replace(/\s+/g, ' ').slice(0, 60);
      const line = file.lineAt(m.index);
      const given = handedOver(project, file, value);
      if (OWN_INPUT.test(value)) report({ rule: 'xss-from-input', file: file.path, line, certainty: 'likely', note: `${shown} is shown with ${how}` });
      else if (given) report({ rule: 'xss-from-input', file: file.path, line, certainty: 'likely', note: `${given.from} (sent by ${given.file}, line ${given.line}) is shown with ${how}` });
      else report({ rule: 'html-from-variable', file: file.path, line, certainty: 'potential', note: `${shown} is shown with ${how}` });
    }
  }
}

function findBrokenLinks(page, file, project, hit) {
  const usesRouter = project.hasPackage('react-router-dom', 'react-router', 'vue-router', '@angular/router', 'next', 'nuxt', '@sveltejs/kit', 'gatsby');
  for (const el of page.elements) {
    const value = el.tag === 'a' || el.tag === 'link' ? el.attrs.href : /^(img|script|iframe|video|audio|source)$/.test(el.tag) ? el.attrs.src : null;
    if (!value || /^(#|[a-z][a-z0-9+.-]*:|\/\/|%|\{|\$)/i.test(value.trim()) || /[{}$<%]/.test(value)) continue;
    let path;
    try {
      path = decodeURIComponent(value.split(/[?#]/)[0]);
    } catch {
      continue;
    }
    if (!path || path === '/' || path === './' || MADE_BY_FLUTTER.test(path)) continue;
    const isPage = el.tag === 'a';
    if (isPage && (usesRouter || (path.startsWith('/') && !/\.html?$/.test(path)))) continue;
    if (/^\/?(src|@vite|node_modules|build|dist)\//.test(path) && !isPage && !project.paths.has(path.replace(/^\//, ''))) {
      if (!path.includes('src/')) continue;
    }
    const here = file.dir ? `${file.dir}/` : '';
    const roots = path.startsWith('/') ? ['', here].flatMap((base) => ['', 'public/', 'static/', 'src/', 'app/', 'www/', 'assets/'].map((r) => base + r)) : [here, 'public/', 'static/', `${here}public/`];
    const exists = roots.some((root) => {
      const full = normalise(root + path.replace(/^\//, ''));
      return full !== null && (project.paths.has(full) || project.paths.has(`${full}.html`) || project.paths.has(`${full.replace(/\/$/, '')}/index.html`) || project.paths.has(`${full.replace(/\/$/, '')}/index.php`) || [...['.php']].some((e) => project.paths.has(full + e)));
    });
    // Tools such as Angular put the page of a part into index.html, so its addresses begin there: ../assets/tea.png lies in src/assets.
    const fromAssets = !isPage && /(?:^|\/)(assets\/.+)$/.exec(path)?.[1];
    const isElsewhere = (path.startsWith('/') && [...project.paths].some((p) => p.endsWith(path))) || (fromAssets && project.packages.length > 0 && [...project.paths].some((p) => p.endsWith(`/${fromAssets}`)));
    if (exists || isElsewhere || project.incomplete || isLeftOut(project, file, path) || BUILT.test(path)) continue;
    const folded = normalise((path.startsWith('/') || !file.dir ? '' : `${file.dir}/`) + path.replace(/^\//, ''))?.toLowerCase();
    const other = [...project.paths].find((p) => p.toLowerCase() === folded);
    if (other) hit('wrong-case-import', el, 'confirmed', `It says "${value}", but the file is "${other.split('/').at(-1)}"`);
    else hit(isPage ? 'broken-link' : /^(script|link)$/.test(el.tag) && !/icon/i.test(el.attrs.rel ?? '') ? 'broken-import' : 'missing-image', el, 'likely', `"${value.slice(0, 80)}" is not in the project`);
  }
}

// Pages that a build tool made: the files beside them get a new name each time, and are often not kept with the code.
const BUILT = /^\/?(?:\w+\/)?(?:_app\/immutable|_next\/static|_nuxt|_astro)\/|[.-](?=[\w-]*\d)[\w-]{8,20}\.(?:m?js|css)$/;

// In a folder that was not read, such as vendor/. The page may name it from the folder that the server shows: /static/vendor/x.css
function isLeftOut(project, file, path) {
  const full = normalise((file.dir ? `${file.dir}/` : '') + path);
  const shown = path.replace(/^\//, '');
  return project.skippedFolders.some((f) => {
    if (full?.startsWith(f.path)) return true;
    const parts = f.path.split('/');
    return path.startsWith('/') && parts.some((_, i) => shown.startsWith(`${parts.slice(i).join('/')}/`));
  });
}

function normalise(path) {
  const out = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

function checkNext(project, report) {
  const layout = project.files.find((f) => /(^|\/)(app\/layout|pages\/_app|pages\/_document|pages\/index)\.\w+$/.test(f.path));
  if (!layout) return;
  const code = project.codeText;
  if (!/<title|\bmetadata\b|generateMetadata|NextSeo/.test(code)) report({ rule: 'no-page-title', file: layout.path, line: 1, certainty: 'likely' });
  if (!/description['"]?\s*[:=]|NextSeo/.test(code)) report({ rule: 'no-description', file: layout.path, line: 1, certainty: 'likely' });
}

function stylesIn(text) {
  const next = closer(text, /<\/style>/gi);
  const out = [];
  let after = 0;
  for (const m of text.matchAll(/<style\b[^<>]*>/gi)) {
    const from = m.index + m[0].length;
    const end = m.index >= after ? next(from) : null;
    if (end) out.push({ css: text.slice(from, end.index), from });
    after = end?.stop ?? after;
  }
  return out;
}

function findHiddenFocus(file, report) {
  const sheets = file.lang === 'css' ? [{ css: file.text, from: 0 }] : /^(html|vue|svelte|astro|template|php)$/.test(file.lang) ? stylesIn(file.text) : [];
  for (const { css, from } of sheets) {
    const clean = replaceComments(css, /(?<![:\w"'(/])\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
    if (!/outline(-style|-width)?\s*:\s*(none|0)\b/.test(clean) || /:focus-visible[^{}]{0,400}\{[^}]{0,1000}(outline(?!\s*:\s*(none|0))|box-shadow|border|ring)/.test(clean)) continue;
    const blocks = [...clean.matchAll(/(?<![^{}])([^{}]+)\{([^{}]*)\}/g)];
    for (const m of blocks) {
      const selector = m[1].split(';').at(-1).trim(); // In SCSS, the lines of the outer block stand before it.
      const outer = selector.startsWith('&') ? clean.slice(Math.max(0, m.index - 300), m.index + m[0].indexOf(selector)).split('}').at(-1) : '';
      if (/^a:not\(\[href\]\)/.test(selector) || /(?:^|[\s,;{])a:not\(\[href\]\)[^{};]*\{[^{}]*$/.test(outer)) continue; // Not a link, so the keyboard never gets there.
      if (!/outline(-style|-width)?\s*:\s*(none|0)\b/.test(m[2])) continue;
      const isFocus = /:focus(?!-within)/.test(selector);
      const isControl = /(^|[\s,>+~])(\*|a|button|input|select|textarea|:root|html|body)(?=[\s,:.[]|$)/.test(selector);
      if ((!isFocus && !isControl) || /:focus:not\(:focus-visible\)|:active|:hover/.test(selector)) continue;
      if (/box-shadow\s*:(?!\s*none)|border(-\w+)?\s*:(?!\s*(?:none|0))|background(-color)?\s*:|text-decoration\s*:\s*underline|@apply/.test(m[2]) && isFocus) continue;
      // The same selector may get another style further on.
      const name = selector.split(',')[0].replace(/:focus.*$/, '').trim().split(/\s+/).at(-1);
      if (name && blocks.some((o) => o.index !== m.index && /:focus/.test(o[1]) && (o[1].includes(name) || /^\s*(\*|:focus)/.test(o[1])) && /box-shadow\s*:(?!\s*none)|border(-\w+)?\s*:(?!\s*(?:none|0))|outline\s*:(?!\s*(?:none|0))|background/.test(o[2]))) continue;
      report({ rule: 'focus-hidden', file: file.path, line: file.lineAt(from + m.index + m[1].lastIndexOf(selector)), certainty: isFocus ? 'confirmed' : 'likely', note: selector.replace(/\s+/g, ' ').slice(0, 80) });
    }
  }
  if (file.isBuilt || /\.(jsx|tsx|vue|svelte|astro|html|php|ejs|hbs|erb)$/.test(file.path)) {
    for (const m of file.text.matchAll(/\bclass(?:Name)?\s*=\s*\{?\s*["'`]([^"'`]*\boutline-none\b[^"'`]*)["'`]/g)) {
      if (/focus(-visible|-within)?:(ring|border|bg|shadow|outline(?!-none)|underline|text)|data-\[|peer-focus|group-focus/.test(m[1])) continue;
      report({ rule: 'focus-hidden', file: file.path, line: file.lineAt(m.index), certainty: 'likely', note: 'outline-none without another focus style' });
    }
  }
}

// The settings of Firebase always hold a number for Google Analytics. It only counts visitors when the app also starts that part.
const COUNTS_BY_FIREBASE = /@?firebase\/analytics|\bgetAnalytics\b|\binitializeAnalytics\b|\.analytics\(/;
function findTrackers(project, report) {
  const counts = (m, f) => !/measurementId\W{1,6}$/.test(f.text.slice(Math.max(0, m.index - 24), m.index)) || texts.some((t) => COUNTS_BY_FIREBASE.test(t.text));
  const texts = [...project.files.filter((f) => !f.isTest && !f.isExample && !f.isLive && (f.isCode || PAGE_LANGS.test(f.lang))), ...project.all.filter((f) => f.isPacked)];
  if (texts.some((f) => CONSENT.test(f.text)) || project.packages.some((p) => CONSENT.test(Object.keys(project.dependenciesOf(p)).join(' ')))) return;
  const seen = new Set();
  for (const f of texts) {
    for (const [pattern, name] of TRACKERS) {
      const m = pattern.exec(f.text);
      if (!m || seen.has(name) || (/^G-/.test(m[0]) && !counts(m, f))) continue;
      seen.add(name);
      report({ rule: 'trackers', file: f.path, line: f.lineAt(m.index), certainty: 'likely', note: name });
    }
  }
}

function findPrivacyPage(project, report) {
  const all = project.files.filter((f) => !f.isTest && f.lang !== 'docs');
  if (all.some((f) => /privacy[\s_-]?(policy|notice|statement|page)?/i.test(f.path) || /privacy[\s_-]*(policy|notice|statement)|\/privacy\b|datenschutz|confidentialit/i.test(f.text))) return;
  for (const f of all) {
    if (!PAGE_LANGS.test(f.lang) && !/\.(jsx|tsx|js)$/.test(f.path)) continue;
    const isSignUp = /sign[\s_-]?up|register|create[\s_-]?(an[\s_-])?account/i.test(f.path + f.text);
    const m = /<(?:input|TextField|Input|Form\.Control|Field)\b[^>]{0,500}?\btype=["'](email|tel)["']/i.exec(f.text);
    if (m && isSignUp) {
      report({ rule: 'no-privacy-page', file: f.path, line: f.lineAt(m.index), certainty: 'likely' });
      return;
    }
  }
}
