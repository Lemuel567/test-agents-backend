// What the styles give away: colours that are too close to each other, boxes that are wider than a phone, menus that only open under a mouse, and fonts that come from Google.
import { closer, replaceComments } from '../text/reading.js';
import { isMeant, parseSelector } from '../unfinished/selectors.js';
import { shortened } from '../unfinished/words.js';
import { colourOf, contrast, tailwindColour } from './colours.js';

const PAGES = /^(?:html|vue|svelte|astro|template|php)$/;
const blank = (m) => m.replace(/[^\n]/g, ' ');

function sheetsOf(file) {
  if (file.lang === 'css') return [{ css: file.text, from: 0 }];
  if (!PAGES.test(file.lang)) return [];
  const next = closer(file.text, /<\/style>/gi);
  const out = [];
  let after = 0;
  for (const m of file.text.matchAll(/<style\b[^<>]*>/gi)) {
    const from = m.index + m[0].length;
    const end = m.index >= after ? next(from) : null;
    if (end) out.push({ css: file.text.slice(from, end.index), from });
    after = end?.stop ?? after;
  }
  return out;
}

// Every rule of a style sheet: { selector, says: Map(property → { value, at }), media: ['@media (…)'], at }. Rules inside rules, as SCSS and LESS write them, get their whole selector.
export function rulesIn(css) {
  const clean = replaceComments(css, /(?<![:\w"'(/])\/\/[^\n]*/g, blank);
  const out = [];
  const open = [];
  let from = 0;
  for (const m of clean.matchAll(/[{};]/g)) {
    const part = clean.slice(from, m.index);
    const at = from + Math.max(0, part.search(/\S/));
    from = m.index + 1;
    if (m[0] === '{') {
      const head = part.trim().replace(/\s+/g, ' ');
      const outer = open.at(-1);
      const isAt = head.startsWith('@');
      const inside = outer?.selector ?? '';
      open.push({
        at, says: new Map(), media: isAt ? [...(outer?.media ?? []), head] : outer?.media ?? [],
        selector: isAt || !head ? inside : !inside ? head : inside.includes(',') && head.includes(',') ? null : head.split(',').map((s) => (s.includes('&') ? s.replace(/&/g, inside) : inside.split(',').map((i) => `${i.trim()} ${s.trim()}`).join(', '))).join(', '),
      });
      if (open.length > 40) return out;
      continue;
    }
    const colon = part.indexOf(':');
    if (open.length && colon > 0) open.at(-1).says.set(part.slice(0, colon).trim().toLowerCase(), { value: part.slice(colon + 1).replace(/!\s*important/i, '').trim(), at });
    if (m[0] !== '}') continue;
    const done = open.pop();
    if (done?.selector && done.says.size) out.push(done);
  }
  return out;
}

export function examineLooks(project, pages, report) {
  const sheets = [];
  for (const file of project.files) {
    if (file.isTest || file.isBuilt || file.isPacked || file.isExample) continue;
    for (const { css, from } of sheetsOf(file)) sheets.push({ file, rules: rulesIn(css).map((r) => ({ ...r, line: (at) => file.lineAt(from + at) })) });
  }
  const all = sheets.flatMap(({ file, rules }) => rules.map((rule) => ({ ...rule, file })));
  const values = variablesIn(all, project);
  // Only what the pages use counts, not every class of a copied design.
  const used = usedNames(project);
  const isUsed = (selector) => [...selector.matchAll(/[.#]([\w-]+)/g)].every((m) => used.has(m[1]));
  findPaleText(all, { values, isUsed, report });
  findPaleClasses(project, report);
  for (const p of pages) findPaleAttributes(p, report);
  findWideBoxes(all, { isUsed, report, isInRow: rowsOf(all, pages, project) });
  findMouseMenus(all, pages, project, report);
  findGoogleFonts(project, report);
}

// --accent: #e91e63, or $accent: #e91e63. A name with two values depends on the theme, so nobody knows it here.
function variablesIn(all, project) {
  const known = new Map();
  const add = (name, value) => (known.get(name) ?? known.set(name, new Set()).get(name)).add(value.trim().toLowerCase());
  for (const { says } of all) for (const [name, { value }] of says) if (name.startsWith('--')) add(name, value);
  for (const f of project.files) if (/\.(?:scss|sass|less)$/.test(f.path)) for (const m of f.text.matchAll(/^[ \t]*([$@][\w-]+)\s*:\s*([^;\n{}]{1,60})/gm)) add(m[1], m[2].replace(/!default/i, ''));
  return (text) => {
    let value = text;
    for (let i = 0; i < 4; i++) {
      const m = /^(?:var\(\s*(--[\w-]+)\s*(?:,[^()]*)?\)|([$@][\w-]+))$/.exec(value.trim());
      if (!m) return value;
      const found = known.get(m[1] ?? m[2]);
      if (found?.size !== 1) return null;
      [value] = found;
    }
    return value;
  };
}

function usedNames(project) {
  const names = new Set();
  for (const f of project.files) if (f.lang !== 'css' && (f.isCode || PAGES.test(f.lang))) for (const m of (PAGES.test(f.lang) ? f.text.replace(/<style\b[^]*?<\/style>/gi, '') : f.text).matchAll(/[A-Za-z_][\w-]*/g)) names.add(m[0]);
  return names;
}

// ---- Colours
const NO_TEXT = /:(?:hover|active|disabled|focus|visited|checked|before|after|:before|:after|:placeholder|:selection|:marker|:-\w)|\[disabled|disabled|placeholder|spinner|loader|skeleton|icon|logo|overlay|print/i;
const pixels = (value) => { const m = /^([\d.]+)(px|rem|em|pt)$/.exec(value ?? ''); return m ? Number(m[1]) * { px: 1, rem: 16, em: 16, pt: 4 / 3 }[m[2]] : null; };
const isBold = (value) => /^(?:bold|bolder|[7-9]00)$/.test(value ?? '');
const needed = (size, bold, isHeading) => (isHeading || size >= 24 || (size >= 18.6 && bold) ? 3 : 4.5);
const saysHow = (ratio, least) => `The contrast is ${ratio.toFixed(1)}, it should be at least ${least}`;
const howBad = (ratio) => (ratio < 3 ? 'medium' : 'low');

function findPaleText(all, { values, isUsed, report }) {
  for (const r of all) {
    const text = r.says.get('color');
    const back = r.says.get('background-color') ?? r.says.get('background');
    if (!text || !back || r.selector.length > 300 || NO_TEXT.test(r.selector) || r.media.some((m) => /print|forced-colors|contrast/.test(m)) || r.says.has('background-image') || r.says.has('opacity') || /^0/.test(r.says.get('font-size')?.value ?? '')) continue;
    const [front, behind] = [values(text.value) ?? '', values(back.value) ?? ''];
    const [a, b] = [colourOf(front), colourOf(behind)];
    if (!a || !b || !isUsed(r.selector)) continue;
    const least = needed(pixels(r.says.get('font-size')?.value), isBold(r.says.get('font-weight')?.value), /(?:^|[\s>])h[1-3]$/.test(r.selector.trim()));
    const ratio = contrast(a, b);
    if (ratio < 1.02 || ratio >= least - 0.05) continue; // The same colour twice: there is no text, or another rule changes one of them.
    report({ rule: 'low-contrast', file: r.file.path, line: r.line(text.at), certainty: 'likely', severity: howBad(ratio), note: `${shortened(r.selector.replace(/\s+/g, ' '), 60)}: ${front} on ${behind}. ${saysHow(ratio, least)}` });
  }
}

// class="bg-green-500 text-white", with the colours of Tailwind CSS
function findPaleClasses(project, report) {
  const isOutside = project.files.some((f) => f.url);
  const isTailwind = (isOutside && project.all.some((f) => f.lang === 'css' && /--tw-|tailwindcss v\d/.test(f.text))) || project.hasPackage('tailwindcss', '@tailwindcss/vite', '@tailwindcss/postcss', '@nuxtjs/tailwindcss') || /cdn\.tailwindcss\.com|@tailwindcss\/browser/.test(project.codeText) || project.files.some((f) => PAGES.test(f.lang) && /cdn\.tailwindcss\.com|@tailwindcss\/browser/.test(f.text));
  if (!isTailwind) return;
  const settings = project.all.filter((f) => /(^|\/)tailwind\.config\.\w+$/.test(f.path) || (f.lang === 'css' && /@theme\b/.test(f.text))).map((f) => f.text).join('\n');
  const isOwn = (name) => new RegExp(`\\b${name}\\s*:|--color-${name}-`).test(settings);
  for (const f of project.files) {
    if (f.isTest || f.isExample || (f.isBuilt && !isOutside) || !/\bbg-/.test(f.text) || !(PAGES.test(f.lang) || /\.m?[jt]sx?$/.test(f.path))) continue;
    for (const m of f.text.matchAll(/(["'`])((?:(?!\1)[^\\\n<>]){0,600}?\bbg-(?:(?!\1)[^\\\n<>]){0,600})\1/g)) {
      const words = m[2].replace(/\$\{[^}]*\}/g, ' ').split(/\s+/);
      const back = words.filter((w) => /^bg-(?:white|black|[a-z]+-\d{2,3})$/.test(w));
      const text = words.filter((w) => /^text-(?:white|black|[a-z]+-\d{2,3})$/.test(w));
      if (back.length !== 1 || text.length !== 1 || words.some((w) => /^(?:bg-(?:gradient|clip|opacity|linear)|from-|via-|opacity-|text-opacity-|cursor-not-allowed$|pointer-events-none$|animate-)/.test(w))) continue;
      const names = [back[0].slice(3), text[0].slice(5)];
      const [b, a] = names.map(tailwindColour);
      if (!a || !b || names.some((n) => isOwn(n.split('-')[0]))) continue;
      const size = words.find((w) => /^text-(?:xs|sm|base|lg|xl|\dxl)$/.test(w));
      const least = needed(/^text-[2-9]xl$/.test(size) ? 24 : size === 'text-xl' ? 20 : 16, words.some((w) => /^font-(?:bold|extrabold|black)$/.test(w)), false);
      const ratio = contrast(a, b);
      if (ratio < 1.02 || ratio >= least - 0.05) continue;
      report({ rule: 'low-contrast', file: f.path, line: f.lineAt(m.index), certainty: 'likely', severity: howBad(ratio), note: `${text[0]} on ${back[0]}. ${saysHow(ratio, least)}`, fix: 'Use a darker shade, such as 600 or 700 instead of 400 or 500, or a dark text on a light colour.', example: 'class="bg-green-700 text-white"' });
    }
  }
}

function findPaleAttributes({ page, file, isTemplate }, report) {
  for (const el of page.elements) {
    const style = el.attrs.style ?? '';
    if (!/(?:^|;)\s*color\s*:/i.test(style) || !/background/i.test(style) || (isTemplate && /\{\{|\{%|<\?|<%/.test(style))) continue;
    const says = new Map(style.split(';').map((p) => [p.slice(0, Math.max(0, p.indexOf(':'))).trim().toLowerCase(), p.slice(p.indexOf(':') + 1).trim()]));
    const [a, b] = [colourOf(says.get('color') ?? ''), colourOf(says.get('background-color') ?? says.get('background') ?? '')];
    if (!a || !b || says.has('opacity') || says.has('background-image')) continue;
    const least = needed(pixels(says.get('font-size')), isBold(says.get('font-weight')), /^h[1-3]$/.test(el.tag));
    const ratio = contrast(a, b);
    if (ratio >= 1.02 && ratio < least - 0.05) report({ rule: 'low-contrast', file: file.path, line: el.line, certainty: 'likely', severity: howBad(ratio), note: `${says.get('color')} on ${says.get('background-color') ?? says.get('background')}. ${saysHow(ratio, least)}` });
  }
}

// ---- Widths
const BOX = /(?:^|[\s>.#_-])(?:body|html|main|form|section|header|footer|nav|navbar|container|wrapper|wrap|content|page|box|card|login|register|signup|sidebar|hero|banner|row|modal|popup|dialog|panel)(?:$|[\s>:._-])/i;
function findWideBoxes(all, { isUsed, report, isInRow }) {
  const nameOf = (r) => r.selector.replace(/\s+/g, ' ').trim();
  for (const r of all) {
    if (r.media.length || !BOX.test(nameOf(r)) || !isUsed(r.selector) || /print|slider|track|carousel|swiper|marquee|scroll|::?(?:before|after)/i.test(r.selector)) continue;
    for (const property of ['width', 'min-width']) {
      if (property === 'width' && isInRow(r)) continue;
      const said = r.says.get(property);
      const wide = /^([\d.]+)px$/.exec(said?.value ?? '')?.[1];
      if (!wide || Number(wide) < 420 || (property === 'width' && r.says.has('max-width')) || /fixed|absolute/.test(r.says.get('position')?.value ?? '') || /auto|scroll/.test(`${r.says.get('overflow')?.value} ${r.says.get('overflow-x')?.value}`)) continue;
      // The same box may get another width on small screens, or everywhere.
      if (all.some((o) => o !== r && (nameOf(o) === nameOf(r) || nameOf(o).split(', ').includes(nameOf(r)) || nameOf(o).endsWith(` ${nameOf(r)}`)) && ((o.says.get(property)?.value ?? said.value) !== said.value || o.says.has('max-width') || (property === 'min-width' && o.says.has('width'))))) continue;
      report({ rule: 'mobile-overflow', file: r.file.path, line: r.line(said.at), certainty: 'likely', note: `${shortened(nameOf(r), 60)} is always ${wide} pixels wide. Phones have about 360 to 430`, example: `.${/[\w-]+/.exec(nameOf(r))[0]} { width: 100%; max-width: ${wide}px; }` });
      break;
    }
  }
}

// A box in a row of boxes (display: flex) gets narrower by itself when there is not enough room for it.
const isRow = (says) => /^(?:inline-)?flex$/.test(says.get('display')?.value ?? '') && !/^column/.test(says.get('flex-direction')?.value ?? says.get('flex-flow')?.value ?? '');
const ROW_CLASS = /(?:^|\s)(?:d-(?:inline-)?flex|(?:inline-)?flex)(?=\s|$)(?![^]*(?:^|\s)flex-col(?:umn)?(?:-reverse)?(?=\s|$))/;
function rowsOf(all, pages, project) {
  const rows = all.filter((r) => isRow(r.says) && !r.media.length).map((r) => parseSelector(r.selector)).filter(Boolean);
  const isRowBox = (el) => ROW_CLASS.test(el.attrs.class ?? '') || /\bdisplay\s*:\s*["'`]?(?:inline-)?flex\b/.test(el.attrs.style ?? '') || rows.some((parsed) => isMeant(el, parsed));
  return (rule) => {
    if (/^(?:0|none)\b|^\d+ 0\b/.test(rule.says.get('flex-shrink')?.value ?? rule.says.get('flex')?.value ?? '')) return false;
    const parsed = parseSelector(rule.selector);
    if (!parsed) return false;
    const boxes = pages.flatMap((p) => p.page.elements.filter((el) => isMeant(el, parsed)));
    if (!boxes.length) boxes.push(...inComponents(project, rule.selector).filter((el) => isMeant(el, parsed)));
    return boxes.length > 0 && boxes.every((el) => el.parent?.attrs && isRowBox(el.parent));
  };
}
// The elements of React components that carry the last class or id of a selector, each with the elements around it
const TAG = /<(\/?)([A-Za-z][\w.]*)((?:[^<>"'`{}]|=>|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*)>/g;
function inComponents(project, selector) {
  const name = [...selector.matchAll(/[.#]([\w-]+)/g)].at(-1)?.[1];
  const out = [];
  if (!name) return out;
  for (const f of project.files) {
    if (f.isTest || f.isBuilt || !/\.[jt]sx?$/.test(f.path) || !f.text.includes(name) || f.text.length > 200_000) continue;
    const open = [];
    for (const m of f.text.matchAll(TAG)) {
      if (m[1]) {
        const at = open.findLastIndex((el) => el.tag === m[2].toLowerCase());
        if (at >= 0) open.length = at;
        continue;
      }
      const said = (attribute) => new RegExp(`(?:^|\\s)${attribute}\\s*=\\s*\\{?\\s*["'\`]([^"'\`]*)`).exec(m[3])?.[1];
      const el = { tag: m[2].toLowerCase(), attrs: { class: said('className') ?? '', style: /\bstyle\s*=\s*(\{\{[^{}]*\}\})/.exec(m[3])?.[1] ?? '', ...(said('id') && { id: said('id') }) }, parent: open.at(-1) ?? null, children: [] };
      if (new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(`${el.attrs.class} ${el.attrs.id ?? ''}`)) out.push(el);
      if (!m[3].trimEnd().endsWith('/')) open.push(el);
    }
  }
  return out;
}

// ---- Menus that open under the mouse
const shows = (says) => /^(?!none)/.test(says.get('display')?.value ?? 'none') || says.get('visibility')?.value === 'visible' || /^1(?:\.0)?$/.test(says.get('opacity')?.value ?? '');
const hides = (says) => says.get('display')?.value === 'none' || says.get('visibility')?.value === 'hidden' || /^0(?:\.0)?$/.test(says.get('opacity')?.value ?? '');
const lastPart = (selector) => selector.trim().split(/[\s>+~]+(?![^()]*\))/).at(-1).replace(/:{1,2}[\w-]+(?:\([^)]*\))?/g, '');
const HELPED = 'Let the menu open when somebody clicks on it or reaches it with the Tab key, too.';
const HELPED_BY = '.menu:hover .list,\n.menu:focus-within .list { display: block; }';

function findMouseMenus(all, pages, project, report) {
  const told = new Set();
  for (const r of all) {
    for (const selector of r.selector.split(',')) {
      const m = /^(.*?):hover\b([^:]*)$/.exec(selector.trim());
      const target = m && m[2].trim() ? lastPart(m[2]) : '';
      if (!/^[.#]?[\w.-]+$/.test(target) || told.has(target) || !shows(r.says)) continue;
      const others = all.filter((o) => o !== r && o.selector.split(',').some((s) => lastPart(s) === target || lastPart(s).startsWith(`${target}.`)));
      if (!others.some((o) => hides(o.says) && !o.media.length)) continue;
      // Another way opens it, too: .menu:focus-within .list, .list.show, or a script
      if (all.some((o) => shows(o.says) && o.selector.split(',').some((s) => s.trim() !== selector.trim() && !/:hover/.test(s) && (lastPart(s) === target || lastPart(s).startsWith(`${target}.`))) && !hides(o.says) && (o !== r || /:focus|:target|\.(?:show|open|active)/.test(o.selector)))) continue;
      const parsed = parseSelector(selector.trim().replace(/:hover/g, ''));
      const place = parsed && pages.flatMap((p) => p.page.elements.map((el) => ({ el, p }))).find(({ el }) => isMeant(el, parsed) && hasControl(el));
      const isMenu = place || (!pages.some((p) => p.page.isFull && p.page.elements.length > 10) && /menu|dropdown|drop-down|submenu|sub-nav/i.test(target));
      if (!isMenu) continue;
      told.add(target);
      report({ rule: 'click-no-keyboard', file: r.file.path, line: r.line(r.at), certainty: 'likely', note: `${shortened(target, 40)} only opens under a mouse. Its links cannot be reached with the keyboard, and on phones only by chance`, fix: HELPED, example: HELPED_BY });
    }
  }

  // class="hidden group-hover:block"
  for (const f of project.files) {
    if (f.isTest || f.isExample || f.isBuilt || !/group-hover:/.test(f.text) || !(PAGES.test(f.lang) || /\.[jt]sx$/.test(f.path))) continue;
    for (const m of f.text.matchAll(/<(\w[\w.]*)\b[^<>]{0,400}?\bclass(?:Name)?\s*=\s*\{?\s*(["'`])((?:(?!\2)[^]){1,800})\2/g)) {
      const words = m[3].split(/\s+/);
      const isHidden = (words.includes('hidden') && words.some((w) => /^(?:\w+:)?group-hover:(?:block|flex|grid|inline-block|inline-flex)$/.test(w))) || (words.includes('invisible') && words.includes('group-hover:visible')) || (words.includes('opacity-0') && words.includes('group-hover:opacity-100') && !words.includes('pointer-events-none'));
      if (!isHidden || words.some((w) => /focus|peer|data-|aria-/.test(w))) continue;
      const inside = contentOf(f.text, m.index, m[1]);
      if (!inside || !/<(?:a|Link|NavLink|button|Button|router-link|NuxtLink)\b/.test(inside)) continue;
      report({ rule: 'click-no-keyboard', file: f.path, line: f.lineAt(m.index), certainty: 'likely', note: 'This part only shows under a mouse. What is in it cannot be reached with the keyboard, and on phones only by chance', fix: HELPED, example: 'className="hidden group-hover:block group-focus-within:block"' });
    }
  }
}
const hasControl = (el) => el.children.some((c) => (c.tag === 'a' && 'href' in c.attrs) || /^(?:button|input|select)$/.test(c.tag) || hasControl(c));

// What stands between <div …> and its </div>
function contentOf(text, from, tag) {
  const part = text.slice(from, from + 8000);
  let depth = 0;
  for (const m of part.matchAll(new RegExp(`<(/?)${tag.replace(/\W/g, '\\$&')}\\b((?:[^<>]|=>)*?)(/?)>`, 'g'))) {
    if (m[3]) {
      if (!depth) return '';
      continue;
    }
    depth += m[1] ? -1 : 1;
    if (depth <= 0) return part.slice(0, m.index);
  }
  return part;
}

// ---- Fonts
function findGoogleFonts(project, report) {
  for (const f of project.files) {
    if (f.isTest || f.isExample || f.isLive || !/fonts\.googleapis\.com\/css/.test(f.text) || !(f.lang === 'css' || PAGES.test(f.lang) || /\.[jt]sx$/.test(f.path))) continue;
    const m = /(?:<link\b[^>]*?href\s*=\s*\{?["'`]|@import\s+(?:url\(\s*)?["']?|\burl\(\s*["']?)(?:https?:)?\/\/fonts\.googleapis\.com\/css/i.exec(f.text);
    if (!m) continue;
    report({ rule: 'fonts-from-google', file: f.path, line: f.lineAt(m.index), certainty: 'confirmed' });
    return; // Once for the whole app.
  }
}
