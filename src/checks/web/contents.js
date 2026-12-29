// What the headings, links, titles and fields of a page say.
import { shortened } from '../unfinished/words.js';
import { textOf } from './examine.js';

const TAGS = new Set(`a abbr acronym address applet area article aside audio b base basefont bdi bdo bgsound big blink blockquote body br button canvas caption center cite code col colgroup command content data datalist dd del
  details dfn dialog dir div dl dt element em embed fencedframe fieldset figcaption figure font footer form frame frameset geolocation h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe image img input ins isindex kbd
  keygen label legend li link listing main map mark marquee math menu menuitem meta meter model multicol nav nextid nobr noembed noframes noscript object ol optgroup option output p param picture plaintext portal pre
  progress q rb rbc rp rt rtc ruby s samp script search section select selectedcontent shadow slot small source spacer span strike strong style sub summary sup svg table tbody td template textarea tfoot th thead time
  title tr track tt u ul var video wbr xmp`.split(/\s+/));
// Parts of drawings. They may stand in a file of their own, without <svg> around them.
const DRAWN = /^(?:path|line|circle|rect|polyline|polygon|ellipse|g|defs|use|stop|symbol|marker|mask|pattern|filter|text|tspan|animate\w*|clippath|lineargradient|radialgradient|foreignobject|fe[a-z]+|set|view|desc|metadata|math|mrow|m[a-z]{1,5})$/;
const MEANT = ['div', 'span', 'section', 'button', 'header', 'footer', 'table', 'form', 'input', 'label', 'article', 'strong', 'script', 'style', 'link', 'main', 'nav', 'img', 'select', 'option', 'textarea', 'center', 'title'];

// One letter wrong, missing or too many, or two that changed places: dev, sapn, buton
function isSlip(word, meant) {
  if (word.length === meant.length) {
    const wrong = [...word].map((c, i) => (c === meant[i] ? -1 : i)).filter((i) => i >= 0);
    return wrong.length === 1 || (wrong.length === 2 && wrong[1] === wrong[0] + 1 && word[wrong[0]] === meant[wrong[1]] && word[wrong[1]] === meant[wrong[0]]);
  }
  const [short, long] = word.length < meant.length ? [word, meant] : [meant, word];
  return meant.length > 3 && long.length - short.length === 1 && [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short);
}

export const VAGUE = /^\W*(?:click(?: (?:here|me|this))?|here|this|this link|this page|link|go here|press here|tap here|visit here|see here)\W*$/i;
const VAGUE_WHEN_MANY = /^\W*(?:(?:read|learn|see|show|view|find out|know) more|more(?: info(?:rmation)?| details)?|details|view(?: details)?|continue reading|get started)\W*$/i;

// Names of fields whose value is a row of digits and no amount
const DIGITS = /(?:^|_)(?:(?:tele)?phone|tel|mobile|cell(?:phone)?|whats_?app|(?:no|nomor)_(?:hp|wa|telp|telepon)|fax|contact_(?:no|num|nr|number)|card|card_(?:no|num|nr|number)|credit_?card|cvv2?|cvc|post_?code|postal(?:_?code)?|zip(?:_?code)?|pin_?code|otp|iban|account_(?:no|num|number)|aadha+r|nik|nim)(?:_?(?:no|nr|num|number))?_?\d?$/;
const snake = (name) => name.trim().replace(/([a-z\d])([A-Z])/g, '$1_$2').replace(/[\s.-]+|\[\]|\[/g, '_').replace(/\]/g, '').toLowerCase();
export const holdsDigits = (names) => names.map((n) => snake(n ?? '')).find((n) => DIGITS.test(n) && !/count|price|amount|quantity|qty|stock|total/.test(n)) ?? null;
export const saysDigits = (text) => /^\W*(?:(?:your|enter|the|a|valid|\d+[ -]?digit) )*(?:(?:tele)?phone|mobile|whats ?app|card|contact|post ?code|postal code|zip(?: ?code)?|pin ?code)(?: (?:no|number|nr))?\W*$/i.test(text ?? '') && !/^\W*(?:card|contact)\W*$/i.test(text);

export function examineContents(page, hit, { isTemplate = false, isWoven = false, usesScripts = false } = {}) {
  const vague = [];
  for (const el of page.elements) {
    const { tag, attrs } = el;
    if (el.node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    if (!TAGS.has(tag) && /^[a-z][a-z\d]*$/.test(tag) && !isWoven && !DRAWN.test(tag)) {
      const meant = MEANT.find((m) => isSlip(tag, m));
      // <products> … </products>: a name of their own, which the browser shows like a span
      if (!meant && !/^h\d/.test(tag) && (el.node.sourceCodeLocation.endTag || /\/>$/.test(startOf(page, el)))) continue;
      hit('unknown-tag', el, meant || /^h\d/.test(tag) ? 'confirmed' : 'likely', `There is no element <${tag}>. ${/^h\d/.test(tag) ? 'Headings go from h1 to h6' : meant ? `<${meant}> was probably meant` : 'To show the sign < as text, write &lt;'}`);
    }
    // A script may write the words into it: <h2 id="title"></h2>
    if (/^(?:h[1-6]|th)$/.test(tag) && !textOf(el.node).trim() && !el.children.length && !Object.keys(attrs).some((a) => /^(?:id|aria-label|title|:|v-|x-|ng-|\[|data-i18n|th:|abbr)/.test(a)) && !(usesScripts && attrs.class) && !hasCode(page, el)) hit('empty-heading', el, isTemplate ? 'likely' : 'confirmed', tag === 'th' ? 'A column of a table has no name' : `<${tag}>`);
    if (tag === 'a' && attrs.href && !attrs['aria-label'] && !attrs.title && !attrs['aria-labelledby']) {
      const text = textOf(el.node).replace(/\s+/g, ' ').trim();
      if (VAGUE.test(text) && !/[{}<>]/.test(text)) hit('vague-link', el, 'confirmed', `"${text}"`);
      else if (VAGUE_WHEN_MANY.test(text) && !/^#|^\s*$/.test(attrs.href)) vague.push({ el, text, to: attrs.href });
    }
    if (tag === 'input' && /^number$/i.test(attrs.type ?? '')) {
      const name = holdsDigits([attrs.name, attrs.id]) ?? (saysDigits(attrs.placeholder) ? attrs.placeholder : null);
      if (name) hit('number-loses-digits', el, 'confirmed', `The field "${shortened(attrs.name ?? attrs.id ?? name, 40)}"`);
    }
  }
  const first = vague.find((v) => vague.some((o) => o.text.toLowerCase() === v.text.toLowerCase() && o.to !== v.to));
  if (first) hit('vague-link', first.el, 'likely', `${vague.filter((v) => v.text.toLowerCase() === first.text.toLowerCase()).length} links on this page all say "${first.text}", but lead to different pages`);
}

const startOf = (page, el) => { const { startTag = el.node.sourceCodeLocation } = el.node.sourceCodeLocation; return page.text.slice(startTag.startOffset, startTag.endOffset); };

// Whether the template writes something into the element
function hasCode(page, el) {
  const place = el.node.sourceCodeLocation;
  return /\{\{|\{%|<\?|<%|\$\{|@/.test(page.text.slice(place.startTag?.endOffset ?? place.startOffset, place.endOffset)) || !place.endTag;
}

// ---- Titles
const titleOf = (p) => p.page.elements.find((e) => e.tag === 'title' && e.node.namespaceURI === 'http://www.w3.org/1999/xhtml');
const SETS_TITLE = /\bdocument\.title\s*=|<title[\s>{]|\bHelmet\b|\buse(?:Document|Page)?Title\b|\buseHead\b|\buseSeoMeta\b|\bsetTitle\(|\bTitleStrategy\b|\bmetaInfo\b|\bmeta\s*:\s*\{[^{}]*\btitle\b|\bNextSeo\b|<Head[\s>]|\bpage_title\b|\bpageTitle\b/;

/** pages: [{ file, page, isTemplate }] */
export function findSameTitles(project, pages, report) {
  const full = pages.filter((p) => p.page.isFull && !p.file.isExample && !p.file.isTest);
  const tell = (p, line, certainty, note) => report({ rule: 'same-title', file: p.path ?? p.file.path, line, certainty, note });

  // Plain pages
  const byTitle = new Map();
  for (const p of full) {
    const el = titleOf(p);
    const title = el && !hasCode(p.page, el) ? textOf(el.node).replace(/\s+/g, ' ').trim() : '';
    if (title) (byTitle.get(title.toLowerCase()) ?? byTitle.set(title.toLowerCase(), []).get(title.toLowerCase())).push({ p, el, title });
  }
  for (const list of byTitle.values()) if (list.length > 2) tell(list[1].p, list[1].el.line, 'confirmed', `${list.length} pages have the title "${shortened(list[0].title, 50)}"`);
  if ([...byTitle.values()].some((l) => l.length > 2)) return;

  // The frame of all pages: {% extends "base.html" %}, include 'header.php'
  for (const { p, el, title } of [...byTitle.values()].flat()) {
    const name = p.file.name.replace(/[^\w.-]/g, '');
    if (!name) continue;
    const takes = new RegExp(String.raw`\{%[-+]?\s*extends\s+["'](?:[^"'\n]*/)?${name.replace(/\W/g, '\\$&')}["']|\b(?:include|require)(?:_once)?\b[^;\n]{0,120}[/"']${name.replace(/\W/g, '\\$&')}["']`);
    const by = project.files.filter((f) => f !== p.file && takes.test(f.text)).length;
    if (by > 2) return tell(p, el.line, 'confirmed', `${by} pages take over this title: "${shortened(title, 50)}"`);
  }

  // Apps that change the page in the browser
  if (SETS_TITLE.test(project.codeText) || project.all.some((f) => f.isPacked && /\bdocument\.title\s*=(?!=)/.test(f.text))) return;
  const start = full.find((p) => titleOf(p) && /<(?:div|main)\s+id=["'](?:root|app)["']|<app-root/i.test(p.page.source));
  // In a packed script, <Route> has another name.
  const isPacked = project.files.some((f) => f.isBuilt);
  const packed = isPacked ? [...project.codeText.matchAll(/<\w+\b[^<>]{0,120}?\bpath=\{?["'`]([^"'`\n]+)["'`]\}?\s{1,9}(?:element|component|Component)=/g)] : [];
  const routes = new Set([...packed, ...project.codeText.matchAll(/<Route\b[^>]{0,300}?\bpath=\{?["'`]([^"'`\n]+)|\bpath\s*:\s*["'`]([^"'`\n]+)["'`][^{}]{0,300}?\b(?:element|component|Component|loadComponent)\s*:/g)].map((m) => m[1] ?? m[2])).size;
  if (start && routes > 2) return tell(start, titleOf(start).line, 'likely', `All ${routes} pages of the app show the title "${shortened(textOf(titleOf(start).node).trim(), 50)}"`);

  // Next.js: only the frame of all pages has a title
  const next = project.files.filter((f) => /(^|\/)app\/(?:.+\/)?page\.[jt]sx?$/.test(f.path) && !f.isTest);
  const setting = /\b(?:export\s+const\s+metadata\b|export\s+(?:async\s+)?function\s+generateMetadata\b)/;
  const layouts = project.files.filter((f) => /(^|\/)app\/(?:.+\/)?layout\.[jt]sx?$/.test(f.path) && setting.test(f.text));
  const top = layouts.sort((a, b) => a.path.length - b.path.length)[0];
  if (next.length > 2 && top && layouts.length === 1 && !next.some((f) => setting.test(f.text)) && /\btitle\b/.test(top.text)) tell(top, top.lineAt(top.text.search(/\btitle\b/)), 'likely', `All ${next.length} pages of the app have the title of the layout`);
}
