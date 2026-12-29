// Looks at one HTML page or template. Used for files in the app and for pages of a live site.
import { parse, parseFragment } from 'parse5';
import { phpParts } from '../text/php-parts.js';
import { replaceParts } from '../text/reading.js';
import { noteOn, passwordsOnPage } from '../first-accounts/on-pages.js';
import { untoldFields } from './autofill.js';

const CLICKS = /^(onclick|@click(\..*)?|v-on:click(\..*)?|\(click\)|on:click(\|.*)?|ng-click|x-on:click(\..*)?)$/;
const DEFAULT_TITLES = /^(document|untitled( document)?|react app|vite app|vite \+ \w+(?: \+ \w+)?|next\.js|create next app|new page|page title|title|home( ?page)?|index|welcome|my app|app|test|website|web page|angular|svelte ?app|nuxt)$/i;
const FIXED_FILE_HOSTS = /^(https?:)?\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|(maxcdn|stackpath|netdna)\.bootstrapcdn\.com|code\.jquery\.com|ajax\.googleapis\.com|ajax\.aspnetcdn\.com|cdn\.datatables\.net|cdn\.plot\.ly|d3js\.org)\//i;
const ARIA = new Set('activedescendant atomic autocomplete braillelabel brailleroledescription busy checked colcount colindex colindextext colspan controls current describedby description details disabled dropeffect errormessage expanded flowto grabbed haspopup hidden invalid keyshortcuts label labelledby level live modal multiline multiselectable orientation owns placeholder posinset pressed readonly relevant required roledescription rowcount rowindex rowindextext rowspan selected setsize sort valuemax valuemin valuenow valuetext'.split(' '));
const ROLES = new Set('alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img image insertion link list listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript suggestion superscript switch tab table tablist tabpanel term text textbox time timer toolbar tooltip tree treegrid treeitem'.split(' '));

// Replaces template code, so that what is left can be read as HTML. Line breaks stay where they are.
export function withoutTemplateCode(text) {
  const blank = (m, mark) => mark + m.slice(mark.length).replace(/[^\n]/g, ' ');
  let out = '';
  let at = 0;
  for (const { from, to } of phpParts(text, { any: true })) {
    const code = text.slice(from, to);
    out += text.slice(at, from) + blank(code, /^<\?=|echo|print/.test(code) ? 'x' : '');
    at = to;
  }
  out += text.slice(at);
  out = replaceParts(out, /\{\{!?--/g, /--\}\}/g, (m) => blank(m, '')); // {{-- a comment --}}
  out = replaceParts(out, /<%/g, /%>/g, (m) => blank(m, /^<%[=-]/.test(m) ? 'x' : ''));
  out = replaceParts(out, /\{#/g, /#\}/g, (m) => blank(m, ''));
  return replaceParts(out, /\{%/g, /%\}/g, (m) => blank(m, /trans|_\(|url/.test(m) ? 'x' : ''));
}

const DEEPEST = 512; // Browsers stop there as well.

// `written` is the text before template code was taken out.
export function parsePage(text, written = text) {
  const isFull = /<(html|head|body)[\s>]|<!doctype html/i.test(text);
  const root = (isFull ? parse : parseFragment)(text, { sourceCodeLocationInfo: true });
  const elements = [];
  const visit = (node, parent, depth) => {
    if (node.tagName && node.sourceCodeLocation) {
      const attrs = Object.create(null);
      for (const a of node.attrs) attrs[a.name] = a.value;
      const el = { tag: node.tagName, attrs, node, parent, line: node.sourceCodeLocation.startLine, children: [] };
      parent?.children.push(el);
      elements.push(el);
      parent = el;
    }
    const children = node.content?.childNodes ?? node.childNodes ?? [];
    if (depth > DEEPEST) children.length = 0;
    for (const child of children) visit(child, parent, depth + 1);
  };
  visit(root, null, 0);
  return { isFull, elements, hasHead: /<head[\s>]/i.test(text), text: written, source: text };
}

export function textOf(node) {
  if (node.nodeName === '#text') return node.value;
  if (/^(script|style|template|noscript)$/.test(node.nodeName)) return '';
  return (node.childNodes ?? []).map(textOf).join('');
}

// A short look at the element itself, for reports about live pages.
export function snippet(el) {
  const attrs = Object.entries(el.attrs).filter(([k]) => !/^(style|d|srcset|integrity|nonce)$|^data-/.test(k)).slice(0, 5).map(([k, v]) => (v ? ` ${k}="${v.length > 50 ? `${v.slice(0, 49)}…` : v}"` : ` ${k}`)).join('');
  return `<${el.tag}${attrs}>`;
}

// Attributes can be set by a framework: alt, :alt, v-bind:alt, [alt], [attr.alt], bind:alt or {alt}.
const has = (el, name) => [name, `:${name}`, `v-bind:${name}`, `[${name}]`, `[attr.${name}]`, `bind:${name}`, `{${name}}`, `x-bind:${name}`, `ng-attr-${name}`].some((k) => k in el.attrs);
// Classes of Bootstrap, Tailwind and Bulma that take something off the page
export const NOT_SHOWN = /(?:^|\s)(?:d-none|hidden|invisible|is-hidden|hide|ng-hide|visually-gone)(?=\s|$)/;
const isNotShown = (attrs) => 'hidden' in attrs || NOT_SHOWN.test(attrs.class ?? '') || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style ?? '');
const spreads = (el) => Object.keys(el.attrs).some((k) => k === 'v-bind' || k.startsWith('{...') || k === 'ng-bind-html');
const isDynamic = (value) => /\{\{|\{[^{}]*\}|\$\{|<%|<\?|^x\s/.test(value ?? '');
const inside = (el, test) => {
  for (let p = el.parent; p; p = p.parent) if (test(p)) return true;
  return false;
};
const named = (el) => has(el, 'aria-label') || has(el, 'aria-labelledby') || has(el, 'title');

function hasName(el) {
  if (named(el) || spreads(el)) return true;
  if (textOf(el.node).trim()) return true;
  const search = (e) => e.children.some((c) => (c.tag === 'img' && (has(c, 'alt') && c.attrs.alt !== '')) || c.tag === 'slot' || c.tag.includes('-') || c.tag === 'title' || (c.tag === 'input') || named(c) || search(c));
  return search(el) || ['v-text', 'v-html', '[innertext]', '[textcontent]', 'x-text', 'data-i18n'].some((k) => k in el.attrs);
}

// One page that is not set up for phones says little about the others. When all of them are like that, the app does not work on a phone.
export function phonePages(report) {
  const missing = [];
  let count = 0;
  return {
    report: (hit) => void (hit.rule === 'no-viewport' ? missing.push(hit) : report(hit)),
    count: (page) => void (page.isFull && page.hasHead && count++),
    finish: () => missing.forEach((hit) => report({ ...hit, ...(missing.length >= count && { atMost: 60 }) })),
  };
}

// `hit(rule, element or line, certainty, note)`. path: where the page is, because its name says what it is for.
export function examinePage(page, hit, { isLive = false, isTemplate = false, isSpa = false, hasIconFile = false, isInApp = false, path = '', isDeadLink = () => false } = {}) {
  const { elements } = page;
  const byTag = (tag) => elements.filter((e) => e.tag === tag);
  const labels = new Set(byTag('label').flatMap((l) => [l.attrs.for, l.attrs[':for'], l.attrs['v-bind:for'], l.attrs['[for]'], l.attrs['th:for']]).filter(Boolean));
  // <app-setting labelId="city">: this part of the app makes the label for the field with that id.
  for (const el of elements) if (/[-:]/.test(el.tag)) for (const [key, value] of Object.entries(el.attrs)) if (/label|^\W*(?:html-?)?for\W*$|(?:input|field|control)-?id/i.test(key) && value) labels.add(value.replace(/^'([\w-]+)'$/, '$1'));
  // Thymeleaf gives a field its name as id: th:field="*{city}". With th:replace, another file takes the place of the element.
  const idOf = ({ attrs }) => attrs.id ?? attrs[':id'] ?? attrs['v-bind:id'] ?? attrs['[id]'] ?? attrs['th:id'] ?? /^\*\{([\w.]+)\}$/.exec(attrs['th:field'] ?? '')?.[1];
  const isReplaced = ({ attrs }) => ['th:replace', 'th:insert', 'th:include', 'data-th-replace', 'data-th-insert'].some((a) => a in attrs);

  for (const el of elements) {
    const { tag, attrs } = el;
    if (isReplaced(el)) continue;
    const isHidden = attrs['aria-hidden'] === 'true' || 'hidden' in attrs;
    if (tag === 'img' && !has(el, 'alt') && !isHidden && !spreads(el) && !/^(presentation|none)$/.test(attrs.role ?? '') && !named(el)) hit('image-no-alt', el, 'confirmed');
    if (/^(input|select|textarea)$/.test(tag) && !/^(hidden|submit|button|reset|image)$/i.test(attrs.type ?? '') && !isHidden && !spreads(el)) {
      const id = idOf(el);
      const labelled = named(el) || (id && labels.has(id)) || inside(el, (p) => p.tag === 'label' || /label|field|form-?item|input-group/.test(p.tag.includes('-') ? p.tag : '')) || isDynamic(id) || (/__\$\{/.test(attrs['th:field'] ?? '') && byTag('label').some((l) => l.attrs['th:for']));
      if (!labelled) hit('input-no-label', el, 'confirmed', attrs.placeholder ? `Only has the hint "${attrs.placeholder.slice(0, 40)}"` : undefined);
    }
    if ((tag === 'button' || (tag === 'a' && has(el, 'href'))) && !isHidden && !hasName(el)) hit('control-no-name', el, isTemplate ? 'likely' : 'confirmed');
    if (/^(div|span|li|p|section|article|td|tr|img|i|svg|h[1-6]|ul|figure)$/.test(tag) && Object.keys(attrs).some((k) => CLICKS.test(k)) && !has(el, 'tabindex') && !isHidden && !/stopPropagation|^\s*$/.test(attrs.onclick ?? 'x')) hit('click-no-keyboard', el, 'confirmed');
    if (tag === 'a' && !isDeadLink(el) && /^(#|javascript:.*)$/i.test((attrs.href ?? 'x').trim()) && attrs.role !== 'button' && !('data-toggle' in attrs) && !('data-bs-toggle' in attrs)) hit('fake-link', el, /^javascript/i.test(attrs.href) || Object.keys(attrs).some((k) => CLICKS.test(k)) ? 'confirmed' : 'likely');
    if (Number(attrs.tabindex) > 0) hit('tab-order', el, 'confirmed', `tabindex="${attrs.tabindex}"`);
    if (/^(video|audio)$/.test(tag) && 'autoplay' in attrs && !('muted' in attrs) && !has(el, 'muted')) hit('media-access', el, 'confirmed', 'It starts to play by itself, with sound');
    else if (tag === 'video' && !('muted' in attrs) && !el.children.some((c) => c.tag === 'track') && ('controls' in attrs)) hit('media-access', el, 'potential', 'No captions were found');
    if (tag === 'iframe' && !has(el, 'title') && !isHidden && !spreads(el) && !named(el)) hit('frame-no-title', el, 'confirmed');
    if (isHidden && attrs['aria-hidden'] === 'true' && !isNotShown(attrs) && (/^(button|input|select|textarea)$/.test(tag) || (tag === 'a' && attrs.href)) && attrs.tabindex !== '-1' && attrs.type !== 'hidden' && !('disabled' in attrs)) hit('aria-misuse', el, 'confirmed', 'It is hidden from screen readers but can still be reached with the Tab key');
    for (const [name, value] of Object.entries(attrs)) {
      if (name.startsWith('aria-') && !ARIA.has(name.slice(5))) hit('aria-misuse', el, 'confirmed', `There is no attribute called ${name.slice(0, 40)}`);
      if (name === 'role' && value.trim() && !isDynamic(value) && !value.trim().split(/\s+/).some((r) => ROLES.has(r) || r.startsWith('doc-') || r.startsWith('graphics-'))) hit('aria-misuse', el, 'confirmed', `There is no role called "${value.slice(0, 40)}"`);
    }

    const source = attrs.src ?? (tag === 'link' && /stylesheet|preload|modulepreload/i.test(attrs.rel ?? '') ? attrs.href : null);
    if (source && /^(script|link|img|iframe|video|audio|source|embed)$/.test(tag)) {
      if (/^http:\/\/(?!localhost|127\.|0\.0\.0\.0|\[)/i.test(source)) hit('site-mixed-content', el, 'confirmed', source.slice(0, 100));
      if (/^(script|link)$/.test(tag) && FIXED_FILE_HOSTS.test(source) && !attrs.integrity) hit('script-no-integrity', el, 'confirmed', source.slice(0, 100));
      const development = tag === 'script' || (tag === 'link' && /less/.test(attrs.rel ?? '')) ? developmentBuild(source) : null;
      if (development) hit('development-build', el, 'confirmed', development);
      if (tag === 'script' && /cdn\.tailwindcss\.com|@tailwindcss\/browser/.test(source)) hit('whole-library', el, 'confirmed', 'This version of Tailwind is only meant for trying things out. It builds the styles on every visit');
    }
    if (tag === 'form') examineForm(el, hit);
  }

  findUntoldFields(page, path, hit);
  for (const { el, value, name, where } of passwordsOnPage(page)) hit('password-on-page', el, 'likely', noteOn(name, where), [value]);

  if (!page.isFull || !page.hasHead) return;
  examineHead(page, hit, { isLive, isSpa, hasIconFile, isInApp });
}

// Libraries that come in two versions, and what the servers of the tools for developers put into a page
const DEVELOPMENT = [
  [/\/@vite\/client\b/, 'This is the server of Vite for developers, not the finished site'],
  [/\/_next\/static\/(?:development\/|chunks\/react-refresh)|\/_next\/static\/chunks\/main(?:-app)?\.js\?v=/, 'This is the server of Next.js for developers, not the finished site'],
  [/\/__(?:nuxt_devtools|webpack_dev_server)__\/|\/webpack-dev-server(?:\.js)?\b/, 'This is a server for developers, not the finished site'],
  [/\breact(?:-dom)?\b[\w./@^~-]*\.development\.js/, 'The version of React for developers'],
  [/\/vue(?:@[\w.^~-]+)?(?:\/dist)?\/vue(?:\.runtime)?(?:\.(?:global|esm-browser|esm-bundler|esm|common))?\.js(?:$|\?)|(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/vue(?:@[\w.^~-]+)?\/?$|(?:^|\/)vue\.(?:global|esm-browser)\.js(?:$|\?)/, 'The version of Vue for developers'],
  [/@babel\/standalone|babel-standalone|\/browser\.min\.js.*babel|babel-core[\w./@-]*browser/, 'Babel translates the code of the app again on every visit'],
  [/\/less(?:@[\w.^~-]+)?(?:\/dist)?\/less(?:\.min)?\.js|(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/less(?:@[\w.^~-]+)?\/?$/, 'The browser has to work out the styles again on every visit'],
];
export const developmentBuild = (source) => DEVELOPMENT.find(([pattern]) => pattern.test(source))?.[1] ?? null;
// What the scripts of such servers hold
export const FOR_DEVELOPERS = /\bwebpackHotUpdate\w*|webpack-internal:\/\/\/|\/node_modules\/react-dom\/cjs\/react-dom(?:-client)?\.development\.js/;

// The ways in which templates and frameworks name a field
const NAMES = ['name', 'id', 'asp-for', 'th:field', 'formcontrolname', 'v-model', 'v-model.trim', '[(ngmodel)]', 'ng-model', 'x-model', 'wire:model', 'bind:value', 'placeholder'];
function findUntoldFields({ elements }, path, hit) {
  const forms = new Map();
  for (const el of elements) {
    if (el.tag !== 'input' || spreads(el) || 'readonly' in el.attrs || 'disabled' in el.attrs) continue;
    let form = el.parent;
    while (form && form.tag !== 'form') form = form.parent;
    (forms.get(form) ?? forms.set(form, []).get(form)).push({ type: (el.attrs.type ?? '').toLowerCase(), names: NAMES.map((n) => el.attrs[n]).filter(Boolean), isTold: has(el, 'autocomplete'), at: el });
  }
  for (const [form, fields] of forms) {
    const said = form ? [...['id', 'class', 'name', 'action'].map((a) => form.attrs[a] ?? ''), textOf(form.node).slice(0, 3000), ...fields.flatMap((f) => f.names)] : [];
    for (const { at, word } of untoldFields(fields, path, said.join(' ').replace(/\s+/g, ' '))) hit('no-autofill', at, 'likely', `It needs autocomplete="${word}"`);
  }
}

function examineForm(form, hit) {
  const fields = [];
  const collect = (e) => e.children.forEach((c) => {
    if (c.tag === 'input') fields.push(c);
    collect(c);
  });
  collect(form);
  if (!fields.some((f) => /^password$/i.test(f.attrs.type ?? ''))) return;
  const { action = '', method } = form.attrs;
  if (/^http:\/\/(?!localhost|127\.|\[)/i.test(action)) hit('password-over-http', form, 'confirmed');
  const byScript = Object.keys(form.attrs).some((k) => /submit/i.test(k)) || has(form, 'ref');
  if (/^get$/i.test(method ?? '')) hit('password-in-address', form, 'confirmed');
  else if (method === undefined && action && !/^(#|javascript:)/i.test(action) && !byScript && !isDynamic(action)) hit('password-in-address', form, 'likely', 'The form has no method, so the browser puts everything in the address');
}

function examineHead({ elements, text }, hit, { isLive, isSpa, hasIconFile, isInApp }) {
  const find = (tag, test = () => true) => elements.find((e) => e.tag === tag && test(e.attrs));
  const meta = (name) => find('meta', (a) => (a.name ?? a.property ?? '').toLowerCase() === name);
  const html = find('html');
  const top = html ?? find('head') ?? 1;
  const headText = /<head[\s>][\s\S]*?<\/head>/i.exec(text)?.[0] ?? '';
  // Parts of the head may come from another file.
  const isPartial = /\{%-?\s*(block|include|extends)|<%[-=]?\s*(include|yield|render|partial)|<\?php[^?]*\b(include|require|yield|wp_head|get_header)|@(yield|include|stack|section|head)\b|\{\{\s*>|\{\{\{|<slot|%sveltekit\.head%|<app-root|\{\{\s*(head|content_for_header)/i.test(headText);

  if (html && !html.attrs.lang?.trim() && !has(html, 'lang')) hit('no-page-language', html, 'confirmed');
  const viewport = meta('viewport');
  if (!viewport) {
    if (!isPartial && !/flutter_bootstrap\.js|main\.dart\.js|_flutter\.loader/.test(text)) hit('no-viewport', top, 'confirmed'); // Flutter adds it by itself.
  } else {
    const content = viewport.attrs.content ?? '';
    const max = /maximum-scale\s*=\s*([\d.]+)/i.exec(content)?.[1];
    if (/user-scalable\s*=\s*(no|0)/i.test(content) || (max && Number(max) < 2)) hit('zoom-disabled', viewport, 'confirmed');
  }
  const title = elements.find((e) => e.tag === 'title' && !inside(e, (p) => p.tag === 'svg'));
  const words = title ? textOf(title.node).trim() : '';
  if (!title && !isPartial) hit('no-page-title', top, 'confirmed');
  else if (title && !words && !isPartial) hit('no-page-title', title, 'confirmed', 'The title is empty');
  else if (title && DEFAULT_TITLES.test(words) && !isPartial) hit('no-page-title', title, 'confirmed', `The title is still "${words}"`);
  const robots = meta('robots') ?? meta('googlebot');
  const isHidden = /noindex|none/i.test(robots?.attrs.content ?? '');
  if (isHidden) hit('hidden-from-search', robots, isLive ? 'confirmed' : 'potential');
  if (!isPartial && !isHidden && !isInApp) {
    if (!meta('description')?.attrs.content?.trim()) hit('no-description', top, 'confirmed');
    if (!meta('og:title') && !meta('og:image') && !meta('twitter:card')) hit('no-link-preview', top, 'confirmed');
    if (!find('link', (a) => /icon/i.test(a.rel ?? '')) && !hasIconFile) hit('no-icon', top, 'confirmed');
  }

  const headings = elements.filter((e) => /^h[1-6]$/.test(e.tag) && e.attrs['aria-hidden'] !== 'true');
  if (!isSpa) {
    if (!headings.some((h) => h.tag === 'h1') && !elements.some((e) => e.attrs.role === 'heading' && e.attrs['aria-level'] === '1') && !isPartial && elements.length > 15) hit('no-main-heading', find('body') ?? top, 'confirmed');
    for (let i = 1; i < headings.length; i++) {
      const [before, now] = [Number(headings[i - 1].tag[1]), Number(headings[i].tag[1])];
      if (now > before + 1) hit('heading-order', headings[i], 'confirmed', `h${before} is followed by h${now}`);
    }
  }
  const ids = new Map();
  for (const e of elements) {
    const id = e.attrs.id?.trim();
    if (!id || isDynamic(id) || inside(e, (p) => /^(svg|template)$/.test(p.tag))) continue;
    if (ids.has(id)) hit('duplicate-id', e, 'confirmed', `id="${id.slice(0, 50)}" is also on line ${ids.get(id)}`);
    else ids.set(id, e.line);
  }
  const waiting = elements.filter((e) => e.tag === 'script' && e.attrs.src && !('defer' in e.attrs) && !('async' in e.attrs) && e.attrs.type !== 'module' && inside(e, (p) => p.tag === 'head'));
  // A small script that sets dark or light colours has to run first, or the page flashes.
  for (const s of waiting) if (!/(?:theme|dark-?mode|colou?r-?(?:mode|scheme)|no-?fl(?:ash|icker)|fouc|modernizr)[\w.-]*\.js/i.test(s.attrs.src)) hit('site-render-blocking', s, 'confirmed', s.attrs.src.slice(0, 100));
}
