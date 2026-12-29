// Unfinished parts of ordinary web pages and templates.
import { parse } from 'espree';
import { hasPastedScript } from '../js/scripts.js';
import { withoutNotes, withoutPageNotes } from '../text/reading.js';
import { textOf } from '../web/examine.js';
import { claimsSuccess, createEffects, whyNothing } from './effects.js';
import { classesOf, isMeant, parseSelector } from './selectors.js';
import { noteOf, saysSignIn, saysSignUp } from './sign-in.js';
import { isEnglish, speller } from './spelling.js';
import { pointers } from './styles.js';
import { noWiring } from './wiring.js';
import { fillerIn, FILLER_PICTURE, genericIn, MENU_WORD, networkStart, saysLater, shortened, SOCIAL, startPageIn } from './words.js';

// Attributes with which frameworks and libraries give an element something to do
const BY_ATTRIBUTE = /^(?:@[\w.:-]+|v-on:[\w.:-]+|v-bind|v-slot.*|\(\w[\w.-]*\)|\[[\w.-]+\]|\*ng\w+|#\w+|routerlink|ng-(?!class|show|hide|if|repeat|style|cloak|bind)[\w-]+|x-on:[\w.:-]+|x-bind.*|x-data|:[\w-]*(?:click|href)[\w-]*|hx-[\w-]+|data-hx-[\w-]+|wire:[\w.:-]+|up-[\w-]+|data-(?:action|controller|turbo[\w-]*|remote|method|ajax[\w-]*|fancybox|lightbox|gallery|bs-[\w-]+|toggle|target|dismiss|slide|slide-to|modal[\w-]*|drawer[\w-]*|collapse[\w-]*|dropdown[\w-]*|tabs?[\w-]*|carousel[\w-]*|popover[\w-]*|uk-[\w-]+|hs-[\w-]+|te-[\w-]+|w-[\w-]+|scroll[\w-]*|filter|sort|clipboard[\w-]*|share[\w-]*|href|url|link|netlify[\w-]*|wp-[\w-]+|elementor[\w-]*|open|close|trigger|event|cal-[\w-]+|tf-[\w-]+|tally[\w-]*|formkit[\w-]*|paystack[\w-]*)|uk-[\w-]+|hs-[\w-]+|popovertarget|commandfor|command|formaction|form|formtarget|jsaction|is|ref|bind:this|use:[\w.:-]+|on:[\w|:.-]+|asp-[\w-]+|th:(?:on\w+|href|action|attr)|netlify|\{.*)$/i;
// The usual attributes of HTML, and those of frameworks that only show, hide or name something. In a template, any other one can be a part of a framework that gives the element something to do.
const PLAIN = /^(?:class|classname|id|style|title|name|type|value|href|target|rel|role|tabindex|lang|dir|hidden|disabled|alt|src|srcset|width|height|align|valign|border|color|size|placeholder|required|checked|selected|download|accesskey|draggable|spellcheck|translate|autofocus|autocomplete|cellpadding|cellspacing|colspan|rowspan|bgcolor|aria-[\w-]+|itemprop|itemscope|itemtype|xmlns(?::\w+)?|key|slot|part|loading|for|method|action|enctype|novalidate|accept-charset|on\w+)$/i;
const ONLY_SHOWS = /^(?:\*ng(?:if|for|switch\w*|class|style)|\[(?:class|style|disabled|hidden|title|attr|ngclass|ngstyle|ngif|src|alt|id|innerhtml|innertext|textcontent|value|type|name|@)[\w.-]*\]|v-(?:if|else|else-if|for|show|html|text|cloak|once|pre|memo|t)|:(?:class|key|style|disabled|title|id|src|alt|type|value|name|aria-[\w-]+)|x-(?:show|text|html|cloak|transition[\w.:-]*|if|for)|ng-(?:class|show|hide|if|repeat|style|cloak|bind|src|switch[\w-]*|include|disabled)|i18n[\w-]*|class:[\w-]+|(?:transition|in|out|animate|style):[\w-]+|th:(?:text|utext|if|unless|each|class|classappend|id|title|value|src|alt|style|fragment|with|disabled|block)|data-(?:testid|test|test-id|cy|qa|v-[\da-f]+|aos[\w-]*|wow[\w-]*|delay|duration|id|index|icon|title|name|value|color|theme|placement|original-title|content|text|label)|@(?:if|else|foreach|endif|endforeach|for|endfor|class|style|disabled|checked|selected|can|endcan|auth|endauth|guest|isset|endisset|csrf|switch|case|break)\b.*|\W+|x+)$/i;
const BY_LIBRARY = /^(?:swiper|slick|owl|splide|glide|carousel|flickity|fancybox|lightbox|mfp|glightbox|gslide|plyr|tns|navbar-toggler|btn-close|activator|accordion-button|dropdown-toggle|nav-toggle|menu-toggle|w3-|wp-|elementor|ytp|leaflet|fc-|dataTables?|paginate_button|select2|noUi|flatpickr|g-recaptcha|sidebar-toggle|cky-|cookie)/i;
// These libraries do nothing with elements that the page has made itself, apart from the names above.
const KNOWN_LIBRARY = /jquery|bootstrap|popper|font-?awesome|kit\.fontawesome|aos\b|gsap|scrolltrigger|typed|three(?:\.min|\.module)?\.js|chart|swiper|slick|owl\.?carousel|splide|glide|tailwind|googletagmanager|google-analytics|gtag|maps\.google|recaptcha|hcaptcha|ionicons|feather|lucide|lottie|particles|\bwow\b|isotope|masonry|lightbox|fancybox|magnific|axios|moment|dayjs|lodash|underscore|sweetalert|toastr|notyf|stripe\.com|paypal|paystack|flutterwave|firebase|supabase|emailjs|socket\.io|html5shiv|respond|modernizr|polyfill|adsbygoogle|hotjar|clarity|fbevents|cdn\.jsdelivr\.net\/npm\/(?:vue|react)|unpkg\.com\/(?:vue|react|scrollreveal|leaflet|lenis)|scrollreveal|leaflet|materialize|mdb|semantic|uikit|foundation|alpine|htmx|parallax|waypoints|counterup|countup|datatables|select2|flatpickr|animejs|anime\.min|vanilla-tilt|smooth-scroll|lenis|platform\.twitter|connect\.facebook|instagram\.com\/embed/i;
const TYPED = /^(?:text|email|tel|url|number|password|date|datetime-local|time|month|week|search|)$/i;
const NO_GOAL = /^(?:#!?|javascript:\s*(?:void\(?\s*0?\s*\)?|;)?;?|)$/i;
const BROWSER_NAMES = /^(?:alert|confirm|prompt|print|open|close|stop|focus|blur|scroll|scrollTo|scrollBy|setTimeout|setInterval|clearTimeout|clearInterval|requestAnimationFrame|fetch|eval|parseInt|parseFloat|Number|String|Boolean|Array|Object|Date|Math|JSON|void|if|for|while|switch|return|function|typeof|new|catch|encodeURIComponent|decodeURIComponent|location|history|event|gtag|ga|fbq|dataLayer|\$|jQuery|FB|Swal|swal|toastr|bootstrap|google|grecaptcha|Stripe|PaystackPop|FlutterwaveCheckout|Calendly|Tawk_API|print|navigator|require|queueMicrotask|structuredClone|atob|btoa)$/;

// ---- Which scripts a page loads, and what they do with its elements

const parsedSelectors = new Map();
function selectorOf({ by, value, isLoose }) {
  const key = `${by} ${isLoose} ${value}`;
  if (!parsedSelectors.has(key)) {
    if (parsedSelectors.size > 5000) parsedSelectors.clear();
    parsedSelectors.set(key, by === 'css' ? parseSelector(isLoose ? value.replace(/[\s>+~,.#[][^\s>+~,.#[\]]*$/, '') || value : value) : null);
  }
  return parsedSelectors.get(key);
}

// Whether a lookup of a script means this element. A loose one only knows how the text begins: '#item-' + id
export function means(place, el) {
  const { by, value, isLoose } = place;
  if (by === 'css') {
    if (isLoose) {
      const m = /([#.])([\w-]+)$/.exec(value);
      if (m) return m[1] === '#' ? (el.attrs.id ?? '').startsWith(m[2]) : classesOf(el).some((c) => c.startsWith(m[2]));
      return false;
    }
    const parsed = selectorOf(place);
    return Boolean(parsed) && isMeant(el, parsed);
  }
  const fits = isLoose ? (text) => value !== '' && text.startsWith(value) : (text) => text === value;
  if (by === 'id') return fits(el.attrs.id ?? ' ');
  if (by === 'class') return value.split(/\s+/).every((v) => classesOf(el).some((c) => (isLoose ? c.startsWith(v) : c === v)));
  if (by === 'name') return fits(el.attrs.name ?? ' ');
  return by === 'tag' && el.tag === value.toLowerCase();
}

// Everything that the scripts of one page do. isUnsure: one of its own scripts is missing, so nobody can say what its parts do. others: scripts of somebody else that are not known.
export function wiringOf(file, project, { isTemplate = false } = {}) {
  const facts = project.facts ?? new Map();
  const all = { ...noWiring(), hidden: new Set() }; // hidden: functions inside of modules, which onclick="…" cannot reach
  const seen = new Set();
  const missing = [];
  const others = [];
  const add = (path, isModule = false) => {
    if (!path || seen.has(path)) return;
    seen.add(path);
    const known = facts.get(path);
    if (!known) return;
    if (known.wiring) {
      all.listeners.push(...known.wiring.listeners);
      all.lookups.push(...known.wiring.lookups);
      for (const [name, fn] of Object.entries(known.wiring.functions)) if (!(isModule || fn.isInModule) || isOnWindow(name, project)) all.functions[name] = fn; else all.hidden.add(name);
      all.unread += known.wiring.unread;
    }
    for (const i of known.imports ?? []) if (/^[./]/.test(i.source)) add(project.resolveImport(path, i.source)?.path, true);
  };
  const asModule = new Set([...file.text.matchAll(/<script\b([^>]{0,1000})>/gi)].filter((m) => /\btype\s*=\s*["']?module\b/i.test(m[1])).map((m) => /\bsrc\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1]).filter(Boolean));
  add(file.path);
  for (const m of file.text.matchAll(/<script\b[^>]{0,1000}?\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) {
    const source = m[1];
    if (/^(?:https?:)?\/\//.test(source)) {
      if (!KNOWN_LIBRARY.test(source)) others.push(source);
      continue;
    }
    if (/^data:/i.test(source)) continue;
    const found = findScript(source, file, project);
    if (found && !project.byPath.get(found).text.trim() && project.byPath.get(found).lang !== 'javascript') missing.push(source);
    else if (found) add(found, asModule.has(source));
    if (!found && !KNOWN_LIBRARY.test(source)) missing.push(source);
    if (found && project.byPath.get(found).isBuilt) missing.push(source); // Parts of it were left out when it was made readable again.
    // Scripts of somebody else are not read.
    if (found && !facts.has(found) && project.byPath.get(found).text.trim() && !KNOWN_LIBRARY.test(source)) missing.push(source);
  }
  if (isTemplate) for (const f of project.files) if (!f.isTest) add(f.path); // The frame around a template loads the scripts.
  return { ...all, missing, others, isUnsure: missing.length > 0 || hasPastedScript(file) };
}

// The file behind <script src="…">
export function findScript(source, file, project) {
  if (/^(?:https?:)?\/\/|^data:/i.test(source)) return undefined;
  const path = source.split(/[?#]/)[0].replace(/^\.?\//, '');
  return [file.dir ? `${file.dir}/${path}` : path, path, `public/${path}`, `static/${path}`, `src/${path}`].map(normal).find((p) => project.byPath.has(p))
    ?? [...project.byPath.keys()].find((p) => p.endsWith(`/${path.replace(/^(?:\.\.\/)+/, '')}`)) ?? onlyOne(path.split('/').at(-1), project);
}

// Some upload all their files without the folders. When only one script has the name, it is the one that was meant.
function onlyOne(name, project) {
  const same = project.files.filter((f) => f.name === name && f.lang === 'javascript');
  return same.length === 1 ? same[0].path : undefined;
}

function normal(path) {
  const out = [];
  for (const part of path.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

// What the code in onclick="…" does. functions: those of the page, by name. missing: names that do not exist anywhere.
export function inlineEffects(code, functions) {
  let program;
  try {
    program = parse(`(function (event) {${code}\n})`, { ecmaVersion: 'latest' });
  } catch {
    return { does: true, keeps: true, says: [], sets: [], missing: [] };
  }
  const missing = [];
  const outside = (name) => {
    if (Object.hasOwn(functions, name)) return functions[name];
    if (!BROWSER_NAMES.test(name)) missing.push(name);
    return null;
  };
  const fn = program.body[0].expression;
  return { ...createEffects({ find: () => null, outside }).effectsOf(fn), missing };
}

const CLICK = /^(?:click|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|dblclick|tap|keydown|keypress|keyup)$/;

// What scripts do with an element: { isAlive, why, claim }. why: the reason when every handler is empty.
function lookAt(el, wiring, events = CLICK) {
  const reasons = [];
  const claims = [];
  let isTouched = false;
  let isAlive = false;
  for (let e = el, depth = 0; e; e = e.parent, depth++) {
    for (const l of wiring.listeners) {
      if (!l.places?.some((p) => means(p, e))) continue;
      if (!events.test(l.event) && l.event) {
        if (depth === 0) isTouched = true;
        continue;
      }
      const why = whyNothing(l.done, { isForm: el.tag === 'form' });
      const claim = why ? null : claimsSuccess(l.done, { isForm: events.test('submit') });
      if (why) reasons.push(why);
      else if (claim) claims.push(claim);
      else isAlive = true;
    }
    // A script looks for the element itself, for whatever reason. What it does with the parts around it matters less.
    if (depth === 0 && (wiring.lookups.some((p) => means(p, e)) || (wiring.unread && isNamedIn(wiring.unread, e)))) isTouched = true;
  }
  return { isAlive: isAlive || (isTouched && !reasons.length && !claims.length), why: reasons[0] ?? null, claim: claims[0] ?? null };
}

// Whether a script that could not be read names the element: $('#buy'), document.getElementById("buy"), '.buy-button'
function isNamedIn(code, el) {
  const id = el.attrs.id && !/[^\w-]/.test(el.attrs.id) ? el.attrs.id : null;
  if (id && new RegExp(`['"\`#]${id}\\b(?!-)`).test(code)) return true;
  return classesOf(el).some((c) => /^[\w-]+$/.test(c) && new RegExp(`['"\`][^'"\`\\n]*\\.${c}(?![\\w-])|(?:contains|hasClass|ClassName)\\(\\s*['"\`]${c}['"\`]`).test(code));
}

// ---- The parts of a page

const inside = (el, test) => {
  for (let p = el.parent; p; p = p.parent) if (test(p)) return p;
  return null;
};
const below = (el, out = []) => {
  for (const c of el.children) {
    out.push(c);
    below(c, out);
  }
  return out;
};
const isLater = (text) => saysLater([text]);
// window.add = add, Object.assign(window, { add })
const isOnWindow = (name, project) => project.ask(`window ${name}`, (code) => new RegExp(`\\b(?:window|globalThis|self)\\s*(?:\\.\\s*${name}\\b|\\[\\s*['"\`]${name}['"\`]\\s*\\])\\s*=|Object\\.assign\\(\\s*(?:window|globalThis)\\s*,\\s*\\{[^{}]*\\b${name}\\b`).test(code));
const isHidden = (el) => isOff(el) || Boolean(inside(el, isOff));
const isOff = (el) => 'hidden' in el.attrs || /^\s*false\s*$/.test(el.attrs['v-if'] ?? el.attrs['*ngif'] ?? el.attrs['v-show'] ?? '') || /display\s*:\s*none/i.test(el.attrs.style ?? '') || el.attrs['aria-hidden'] === 'true';

// hasServer: whether something in the app could answer a form. answers(path, method, file): whether an address exists: true, false, 'elsewhere' when the project has no server, or null when that is unknown.
export function examineParts(page, hit, { file, project, wiring, isTemplate = false, hasServer = false, answers = () => null, isLive = false }) {
  const { elements } = page;
  const told = new Set();
  const unsure = (certainty) => (wiring.others.length || isTemplate ? 'likely' : certainty);
  const words = (el) => textOf(el.node).replace(/\s+/g, ' ').trim();
  // What people read on it. Without any text: its picture, or its class.
  const nameOf = (el) => {
    const read = words(el);
    const said = (isTemplate && /^\W*(?:x\W*)+$/.test(read) ? '' : read) || el.attrs.value || el.attrs['aria-label'] || el.attrs.title || [el, ...below(el)].map((c) => c.attrs.alt || c.attrs.title).find(Boolean);
    if (said && !isDynamic(said)) return `"${shortened(said, 40)}"`;
    const kind = el.tag === 'a' ? 'link' : el.tag === 'form' ? 'form' : /^(?:button|input)$/.test(el.tag) ? 'button' : 'part';
    const picture = [el, ...below(el)].map((c) => /([^/\\]+)\.(?:png|jpe?g|svg|webp|gif)$/i.exec(c.attrs.src ?? '')?.[1] ?? /\bfa-(?!solid|regular|brands|lg|\dx|fw)([\w-]+)/.exec(c.attrs.class ?? '')?.[1]).find(Boolean);
    if (picture) return `The ${kind} with the picture "${shortened(picture, 40)}"`;
    const known = el.attrs.id ?? classesOf(el)[0];
    return known && !isDynamic(known) ? `The ${kind} "${shortened(known, 40)}"` : `This ${kind}`;
  };
  const isButton = (el) => el.tag === 'button' || (el.tag === 'input' && /^(?:button|submit|image)$/i.test(el.attrs.type ?? ''));
  // Whether an attribute gives the element something to do, although no handler can be seen
  const scriptText = () => (known.text ??= project.files.filter((f) => !f.isTest && /^(?:javascript|typescript|html|vue|svelte)$/.test(f.lang)).map((f) => f.text).join('\n'));
  const known = {};
  const isUsed = (name) => (known[name] ??= { is: scriptText().includes(`[${name}`) || new RegExp(`['"\`]${name}['"\`]|\\bdataset\\.${name.slice(5).replace(/-(\w)/g, (m, c) => c.toUpperCase())}\\b|\\.data\\(\\s*['"\`]${name.slice(5)}`).test(scriptText()) }).is;
  const hasFrameworkHandler = (el) => Object.keys(el.attrs).some((k) => {
    if (PLAIN.test(k) || ONLY_SHOWS.test(k)) return /^data-[\w-]+$/.test(k) && !isTemplate && isUsed(k);
    return isTemplate || BY_ATTRIBUTE.test(k) || (/^data-[\w-]+$/.test(k) && isUsed(k));
  });
  const isDynamic = (value) => /\{\{|\{[^{}]*\}|\$\{|<%|<\?|^x\s|%\w+%/.test(value ?? '');

  // A script with a mistake in it cannot be read, but the function is there.
  const isWritten = (name) => new RegExp(`\\bfunction\\s*\\*?\\s*${name}\\b|\\b${name}\\s*[=:(][^;\\n]*(?:function|=>|\\{)`).test(scriptText().replace(/\bon\w+\s*=\s*(?:"[^"]*"|'[^']*')/g, ''));

  // What a click on the element does: { isAlive } or { why } or { claim }. null: it has no handler at all.
  function clickOn(el) {
    const own = el.attrs.onclick ?? el.attrs.onmousedown ?? el.attrs.ontouchstart;
    const isAlive = hasFrameworkHandler(el) || classesOf(el).some((c) => BY_LIBRARY.test(c));
    if (own !== undefined && !isAlive) {
      if (isDynamic(own)) return { isAlive: true };
      const e = inlineEffects(own, wiring.functions);
      const shut = e.missing.find((name) => wiring.hidden?.has(name));
      if (shut && !isTemplate) return { why: `It calls ${shut}(), which stands inside of a module. The page cannot see it`, isMissing: true };
      if (e.missing.length && !isTemplate && !project.incomplete && !e.missing.some(isWritten)) {
        return wiring.isUnsure || wiring.others.length ? { isAlive: true } : { why: `It calls ${e.missing[0]}(), which does not exist`, isMissing: true };
      }
      if (e.missing.length) return { isAlive: true };
      const why = whyNothing(e);
      if (why && lookAt(el, wiring).isAlive) return { isAlive: true };
      return why ? { why } : claimsSuccess(e) ? { claim: claimsSuccess(e) } : { isAlive: true };
    }
    if (isAlive) return { isAlive: true };
    const seen = lookAt(el, wiring);
    if (seen.isAlive) return { isAlive: true };
    if (seen.why) return { why: seen.why };
    return seen.claim ? { claim: seen.claim } : null;
  }

  // Something around the element that takes the click
  const takenAround = (el) => inside(el, (p) => (p.tag === 'a' && 'href' in p.attrs) || /^(?:label|summary)$/.test(p.tag) || 'onclick' in p.attrs || Object.keys(p.attrs).some((k) => /^(?:@click|v-on:click|\(click\)|on:click|x-on:click|wire:click|hx-(?:get|post)|routerlink)/i.test(k)) || /^[a-z]+-[\w-]+$/.test(p.tag) || (isTemplate && !/^(?:html|body|form)$/.test(p.tag) && Object.keys(p.attrs).some((k) => !PLAIN.test(k) && !ONLY_SHOWS.test(k) && !/^(?:x-(?:data|init|ref)|#\w+|\[.*\]|data-[\w-]+|:.*|v-bind.*)$/.test(k))));

  // <table><form><tr><td><button>: the button belongs to the form, although the browser puts it somewhere else.
  const openForm = (el) => {
    const at = el.node.sourceCodeLocation?.startOffset;
    const form = elements.findLast((e) => e.tag === 'form' && e.node.sourceCodeLocation.startOffset < at);
    return form && !/<\/form/i.test(page.source.slice(form.node.sourceCodeLocation.startOffset, at)) ? form : null;
  };

  // <my-button (click)="…">: the part of a page that uses this file can listen to its outermost element.
  let isUsedWithClick = null;
  const isOutermost = (el) => isTemplate && !page.isFull && !el.parent && (isUsedWithClick ??= takesClicks(file, project));

  // A script that only changes how a part inside looks is no handler.
  const isShownOnly = (el) => !('onclick' in el.attrs) && !Object.keys(el.attrs).some((k) => /^(?:@|v-on:|\(|on:|x-on:|wire:)/.test(k));

  function examineButton(el) {
    if (wiring.isUnsure || told.has(el) || isOutermost(el) || 'disabled' in el.attrs || classesOf(el).includes('disabled') || isHidden(el) || /^reset$/i.test(el.attrs.type ?? '')) return;
    if (Object.keys(el.attrs).some((k) => /^(?:\{\.\.\.|:disabled|\[disabled\]|v-bind$)/.test(k))) return;
    const form = inside(el, (p) => p.tag === 'form') ?? openForm(el);
    if (form && !/^button$/i.test(el.attrs.type ?? '')) return;
    if (isTemplate && !/^button$/i.test(el.attrs.type ?? '') && (/^submit$/i.test(el.attrs.type ?? '') || /<form|form_(?:tag|for|with|start|open)|simple_form|Form::|BeginForm|form:form|h:form/i.test(page.source))) return; // Another template can hold the form.
    // Without a form: <input type="password"> <button onclick="signIn()">Sign in</button>
    const opens = !form && saysSignIn(words(el)) && page.isFull ? letsEverybodyIn(elements.find((e) => e.tag === 'body') ?? elements[0], [el]) : null;
    if (opens) return void hit('open-sign-in', el, 'likely', noteOf(opens));
    const click = clickOn(el);
    if (click?.isAlive || takenAround(el) || below(el).some((p) => clickOn(p)?.isAlive && !isShownOnly(p))) return;
    if (click?.claim) return void hit('fake-success', el, 'likely', `${nameOf(el)}: ${lowerFirst(click.claim)}, and nothing else happens`);
    if (click?.why) return void hit('dead-button', el, click.isMissing ? unsure('confirmed') : 'confirmed', `${nameOf(el)}: ${lowerFirst(click.why)}`);
    hit('dead-button', el, unsure('confirmed'), `${nameOf(el)} has no handler${isLater(words(el)) ? '' : ', so nothing happens when someone clicks it'}`);
  }

  // The class behind an Angular template: login.component.ts beside login.component.html
  const besides = project.facts?.get(file.path.replace(/\.html$/, '.ts'))?.signIns?.made ?? [];
  // What a script does when somebody signs in, if it asks nobody whether the password is right
  const HANDLERS = /^(?:onsubmit|onclick|(?:@|v-on:|x-on:|on:)(?:submit|click)[\w.|]*|\((?:ngsubmit|submit|click)\))$/;
  function lettingIn(el, events) {
    for (const [name, code] of Object.entries(el.attrs)) {
      if (!HANDLERS.test(name) || !code) continue;
      const called = [...code.matchAll(/(?<![\w.$])(\w+)\s*(?=[(;}]|$)/g)].map((m) => wiring.functions[m[1]]?.letsIn ?? besides.find((s) => s.name === m[1])?.opens).find(Boolean);
      if (called) return called;
      const e = /^on/.test(name) && !name.includes(':') ? inlineEffects(code, wiring.functions) : null;
      if (e && e.moves !== null && !e.does && !e.missing.length) return [e.moves ? `opens "${shortened(e.moves, 40)}"` : 'opens the next page'];
    }
    const heard = wiring.listeners.find((l) => l.done.letsIn && events.test(l.event) && l.places?.some((p) => means(p, el)));
    if (heard) return heard.done.letsIn;
    // <button><a href="shop.html">Sign in</a></button>
    const link = el.tag === 'form' ? null : [el.parent, ...below(el)].find((p) => p?.tag === 'a' && /^[\w./]/.test(p.attrs.href ?? ''));
    return link && !isDynamic(link.attrs.href) ? [`opens "${shortened(link.attrs.href, 40)}"`] : null;
  }

  // el: the form, or the part of the page that holds the fields
  function letsEverybodyIn(el, buttons) {
    const said = buttons.map((b) => words(b) || b.attrs.value || '').join(' ');
    if (below(el).filter((p) => p.tag === 'input' && /^password$/i.test(p.attrs.type ?? '')).length !== 1 || saysSignUp(said)) return null;
    if (!saysSignIn(said) && !/log-?in|sign-?in/i.test(`${file.path} ${el.attrs.id ?? ''} ${el.attrs.class ?? ''}`)) return null;
    return (el.tag === 'form' ? lettingIn(el, /^submit$/) : null) ?? buttons.map((b) => lettingIn(b, CLICK)).find(Boolean) ?? null;
  }

  function examineForm(form) {
    if (wiring.isUnsure) return;
    const parts = below(form);
    const fields = parts.filter((p) => (p.tag === 'input' && TYPED.test(p.attrs.type ?? '')) || p.tag === 'textarea');
    const isOutside = form.attrs.id ? elements.filter((e) => e.attrs.form === form.attrs.id) : [];
    const buttons = parts.filter(isButton);
    const tell = (rule, certainty, note) => {
      hit(rule, form, certainty, note);
      deadForms.add(form);
      for (const b of buttons) told.add(b);
    };
    const opens = NO_GOAL.test((form.attrs.action ?? '').trim()) ? letsEverybodyIn(form, buttons) : null;
    if (opens) return void tell('open-sign-in', 'likely', noteOf(opens));
    if (!fields.length || Object.keys(form.attrs).some((k) => BY_ATTRIBUTE.test(k) && k !== 'form') || isDynamic(form.attrs.action)) return;
    const first = fields[0];
    const label = first.attrs.placeholder || first.attrs['aria-label'] || first.attrs.name || first.attrs.id || first.attrs.type;
    const about = `The form with ${fields.length === 1 ? 'the field' : `${fields.length} fields, such as`} ${label ? `"${shortened(label, 40)}"` : 'a text field'}`;
    const isSearch = /search|filter|\bfind\b|query/i.test(`${form.attrs.class ?? ''} ${form.attrs.id ?? ''} ${form.attrs.role ?? ''} ${fields.map((f) => `${f.attrs.type ?? ''} ${f.attrs.name ?? ''} ${f.attrs.placeholder ?? ''} ${f.attrs.id ?? ''}`).join(' ')} ${buttons.map(words).join(' ')}`);
    const action = (form.attrs.action ?? '').trim();
    const goesOut = !NO_GOAL.test(action) && !action.startsWith('#');

    // Handlers: onsubmit="…", scripts that listen, or a button inside that does the work
    if (form.attrs.onsubmit !== undefined) {
      if (isDynamic(form.attrs.onsubmit)) return;
      const e = inlineEffects(form.attrs.onsubmit, wiring.functions);
      if (e.missing.length) {
        if (!wiring.others.length && !isTemplate && !project.incomplete && !goesOut && !e.missing.some(isWritten)) tell('dead-form', 'confirmed', `${about} calls ${e.missing[0]}(), which does not exist`);
        return;
      }
      if (e.does || e.keeps || (isSearch && (isTemplate || [...wiring.listeners.flatMap((l) => l.places ?? []), ...wiring.lookups].some((p) => fields.some((f) => means(p, f)))))) return;
      if (!buttons.length || [...buttons, ...parts.filter((p) => /^(?:a|div|span)$/.test(p.tag))].some((b) => clickOn(b)?.isAlive)) return; // Its button does the work.
      const claim = claimsSuccess(e, { isForm: true });
      if (goesOut && !/return\s+false|preventDefault/.test(form.attrs.onsubmit)) return;
      if (claim) return void tell('fake-success', 'likely', `${about}. ${claim}, but what people typed is never sent or kept`);
      return void tell('dead-form', 'likely', `${about}. ${whyNothing(e, { isForm: true }) ?? 'What people typed is never sent or kept'}`);
    }
    const seen = lookAt(form, wiring, /^(?:submit|input|change|keyup|keydown|keypress|click)$/);
    if (seen.claim) return void tell('fake-success', 'likely', `${about}. ${seen.claim}, but what people typed is never sent or kept`);
    if (seen.why && !goesOut && !isSearch) return void tell('dead-form', 'confirmed', `${about}. ${seen.why}`);
    if (seen.isAlive) return;
    const helpers = [...buttons, ...isOutside, ...parts.filter((p) => /^(?:a|div|span)$/.test(p.tag))].map((b) => ({ b, click: clickOn(b) }));
    if (helpers.some(({ click }) => click?.isAlive)) return;
    if (fields.some((f) => Object.keys(f.attrs).some((k) => /^on(?:input|change|key\w+)$/.test(k) || BY_ATTRIBUTE.test(k)) || ((wiring.listeners.some((l) => l.places?.some((p) => means(p, f))) || wiring.lookups.some((p) => means(p, f))) && isSearch))) return;
    if (!goesOut) {
      const claim = helpers.find(({ click }) => click?.claim)?.click.claim;
      if (claim) return void tell('fake-success', 'likely', `${about}. ${claim}, but what people typed is never sent or kept`);
      if (hasServer && (isTemplate || form.attrs.method !== undefined)) return examineNames(form, fields, about, tell);
      const why = helpers.find(({ click }) => click?.why)?.click.why;
      return void tell('dead-form', unsure(isSearch ? 'likely' : 'confirmed'), `${about}. ${why ?? (buttons.every((b) => /^button$/i.test(b.attrs.type ?? '')) && buttons.length ? 'Its button does nothing' : 'Nothing takes what people typed: the page just loads again')}`);
    }
    if (/^(?:https?:)?\/\/|^mailto:/i.test(action)) return examineNames(form, fields, about, tell);
    const target = action.split(/[?#]/)[0];
    const isPost = /post/i.test(form.attrs.method ?? '');
    const known = answers(target, isPost ? 'POST' : 'GET', file);
    if (known === false) return void tell('dead-form', 'likely', `${about} goes to "${shortened(target, 60)}", which does not exist`);
    if (known === 'elsewhere') tell('dead-form', 'potential', `${about} goes to "${shortened(target, 60)}", and nothing in this project answers there`);
    if (/\.html?$/i.test(target) && !hasServer && !isSearch && !readsAddress(target)) return void tell('fake-success', 'likely', `${about} only opens "${shortened(target, 60)}". A page like that cannot take what people typed`);
    examineNames(form, fields, about, tell);
  }

  // Without enctype, a form sends the name of a file and not the file itself.
  function examineFiles(form) {
    const file = [...below(form), ...(form.attrs.id ? elements.filter((e) => e.attrs.form === form.attrs.id) : [])].find((p) => p.tag === 'input' && /^file$/i.test(p.attrs.type ?? '') && p.attrs.name);
    if (!file || !hasServer || wiring.isUnsure || deadForms.has(form) || 'enctype' in form.attrs || 'encoding' in form.attrs || 'onsubmit' in form.attrs) return;
    if (!/^(?:post)$/i.test((form.attrs.method ?? '').trim()) || Object.keys(form.attrs).some((k) => BY_ATTRIBUTE.test(k) && k !== 'form')) return;
    const buttons = below(form).filter(isButton);
    if (buttons.some((b) => 'formenctype' in b.attrs || 'onclick' in b.attrs) || lookAt(form, wiring, /^(?:submit|change|click)$/).isAlive || [...buttons, file].some((b) => lookAt(b, wiring, /^(?:click|change|submit)$/).isAlive)) return;
    if (/new\s+FormData\b|\.ajax(?:Form|Submit)\(/i.test(scriptText())) return;
    hit('field-not-sent', file, unsure('confirmed'), `The form with the field "${file.attrs.name}" has no enctype="multipart/form-data"`, undefined, {
      title: 'A form does not send the file that people choose', why: 'Without this setting, the browser only sends the name of the file. The picture or document itself never arrives, and nobody sees a message.',
      fix: 'Add enctype="multipart/form-data" to the form. It also needs method="post".', example: '<form method="post" enctype="multipart/form-data">\n  <input type="file" name="photo">\n  <button>Send</button>\n</form>',
    });
  }

  // A script takes what people typed, but nothing keeps the browser from sending the form the old way as well. Then the page starts again from the beginning.
  const deadForms = new Set();
  function examineReload(form) {
    const action = (form.attrs.action ?? '').trim();
    if (isTemplate || wiring.isUnsure || deadForms.has(form) || 'target' in form.attrs || /^dialog$/i.test(form.attrs.method ?? '') || (hasServer && 'method' in form.attrs)) return;
    if ((!NO_GOAL.test(action) && !action.startsWith('#')) || /^javascript:/i.test(action) || Object.keys(form.attrs).some((k) => BY_ATTRIBUTE.test(k) && k !== 'form')) return;
    const parts = below(form);
    const sends = parts.filter((p) => (p.tag === 'button' && !/^(?:button|reset)$/i.test(p.attrs.type ?? '')) || (p.tag === 'input' && /^(?:submit|image)$/i.test(p.attrs.type ?? '')));
    if (!sends.length || /\.(?:validate|ajaxForm|ajaxSubmit|parsley)\(|\bsubmitHandler\b/.test(scriptText())) return;
    const ways = [];
    for (const code of [form.attrs.onsubmit, ...sends.map((b) => b.attrs.onclick)]) {
      if (code === undefined) continue;
      const own = [...code.matchAll(/(?<![\w.$])([A-Za-z_$][\w$]*)\s*\(/g)].filter((m) => !BROWSER_NAMES.test(m[1])).map((m) => wiring.functions[m[1]]);
      const isKnown = !isDynamic(code) && own.every((f) => f && f.prevents !== null);
      const stays = isKnown ? /preventDefault|returnValue\s*=\s*false|\breturn\s*\(?\s*(?:false|!1)\b/.test(code) || own.some((f) => f.prevents || (f.refuses && /\breturn\b/.test(code))) : null;
      ways.push({ stays, survives: own.some((f) => f?.survives) || /Storage\b|cookie|submit\(\)/.test(code), done: isKnown ? inlineEffects(code, wiring.functions) : null });
    }
    for (const l of wiring.listeners) {
      const isMeant = (el) => Boolean(l.places?.some((p) => means(p, el)));
      const isOwn = (l.event === 'submit' && isMeant(form)) || (l.event === 'click' && sends.some(isMeant));
      if (isOwn) ways.push({ stays: l.stays, survives: l.done.survives, done: l.done });
      else if (/^(?:submit|click)$/.test(l.event) && l.stays !== false && (l.isPage || !l.places || inside(form, isMeant) || sends.some((b) => below(b).some(isMeant)))) return; // It may take the event further up.
    }
    const works = ways.filter((w) => w.done && (w.done.does || w.done.keeps || w.done.shows || w.done.moves !== null));
    if (!works.length || ways.some((w) => w.stays !== false || w.survives)) return;
    const to = works.find((w) => w.done.moves)?.done.moves;
    const first = parts.find((p) => (p.tag === 'input' && TYPED.test(p.attrs.type ?? '')) || p.tag === 'textarea');
    const label = first && (first.attrs.placeholder || first.attrs['aria-label'] || first.attrs.name || first.attrs.id);
    hit('page-reloads', form, unsure('confirmed'), `${label ? `The form with the field "${shortened(label, 40)}"` : nameOf(sends[0])}${to ? ` should open "${shortened(to, 40)}", but the browser loads this page again instead` : ' has a script, but the script does not stop the browser'}`);
  }

  const readsAddress = (target) => {
    const to = [...project.paths].find((p) => p === target.replace(/^\.?\//, '') || p.endsWith(`/${target.split('/').at(-1)}`));
    return project.files.some((f) => /location\.search|URLSearchParams/.test(f.text) && (f.path === to || f.lang === 'javascript'));
  };

  // A field that only helps to find something in a list on the page. A script reads it, and nobody has to send it.
  const onlySearches = (f) => Boolean(f.attrs.id) && /filter|search|find|suche|buscar|recherche/i.test(`${f.attrs.id} ${f.attrs.placeholder ?? ''} ${f.attrs['aria-label'] ?? ''} ${f.attrs.class ?? ''}`) && new RegExp(`["'\`#]${f.attrs.id.replace(/\W/g, '\\$&')}["'\`]`).test(`${page.text.replace(/<input\b[^>]*>|<label\b[^>]*>/gi, '')}\n${scriptText()}`);

  // Browsers only send fields that have a name.
  function examineNames(form, fields, about, tell) {
    const nameless = fields.filter((f) => !f.attrs.name?.trim() && !Object.keys(f.attrs).some((k) => (/name|for$|field|model|bind/i.test(k) && k !== 'classname') || (isTemplate && !PLAIN.test(k) && !ONLY_SHOWS.test(k))) && !('disabled' in f.attrs));
    if (!nameless.length) return;
    if (nameless.length === fields.length && !below(form).some((p) => p.attrs.name && p.tag !== 'input')) return void tell('dead-form', unsure('confirmed'), `${about}. None of its fields has a name, and without one the browser sends nothing`);
    for (const f of nameless) if (!onlySearches(f)) hit('field-not-sent', f, unsure('confirmed'), `${f.attrs.placeholder ? `"${shortened(f.attrs.placeholder, 40)}"` : f.attrs.id ? `The field "${shortened(f.attrs.id, 40)}"` : 'This field'} has no name`);
  }

  const ids = new Set(elements.flatMap((e) => [e.attrs.id, e.tag === 'a' ? e.attrs.name : null]).filter(Boolean));
  const title = shortened(textOf(elements.find((e) => e.tag === 'title')?.node ?? { childNodes: [] }).trim(), 60);
  // <li class="dropdown"><a href="#">Products</a><ul>…</ul></li>: the menu under it opens by itself when the mouse is there.
  const opensMenu = (el) => Boolean(el.parent) && !/^(?:ul|ol|nav|header|footer|body)$/.test(el.parent.tag) && [...el.parent.children, ...(el.parent.children.length < 3 ? el.parent.parent?.children ?? [] : [])].some((c) => c !== el && c !== el.parent && (/^(?:ul|ol)$/.test(c.tag) || /drop-?down|sub-?menu|mega/i.test(c.attrs.class ?? '')) && below(c).some((x) => x.tag === 'a'));
  // An icon, or a word with nothing else around it. "Built with GitHub" in a sentence is no way to the company.
  const networks = [];
  function examineNetwork(el) {
    const network = networkStart(el.attrs.href ?? '');
    if (!network || isHidden(el)) return;
    const said = words(el).replace(/[^\p{L}\d ]/gu, '').trim();
    const isInText = /^(?:p|dd|td|h\d|blockquote|figcaption)$/.test(el.parent?.tag ?? '') && words(el.parent).length > said.length + 40;
    if (said.length > 40 || (said && (isInText || !new RegExp(`${network.name.split(' ')[0]}|follow|social`, 'i').test(said) && !SOCIAL.test(said)))) return;
    networks.push({ el, ...network });
  }
  function reportNetworks() {
    if (!networks.some((n) => n.isSure)) return;
    for (const { el, name } of networks) hit('network-start-page', el, 'likely', `The link to ${name} only opens ${el.attrs.href.trim()}`);
  }

  function examineLink(el) {
    if (/^\s*(?:https?:)?\/\//i.test(el.attrs.href ?? '')) return void examineNetwork(el);
    if (wiring.isUnsure || told.has(el) || isOutermost(el) || isHidden(el) || opensMenu(el)) return;
    const { attrs } = el;
    const bound = Object.keys(attrs).some((k) => /^(?::href|v-bind:href|\[href\]|\[routerlink\]|routerlink|th:href|asp-|ng-href|x-bind:href|xlink:href|\{)/i.test(k));
    if (bound || isDynamic(attrs.href) || (!('href' in attrs) && (attrs.id || attrs.name || attrs.role || 'class' in attrs && /anchor/i.test(attrs.class)))) return;
    const where = (attrs.href ?? '').trim();
    const said = words(el);
    const isTop = /\b(?:top|logo|brand)\b/i.test(`${said} ${attrs.class ?? ''} ${attrs.title ?? ''} ${attrs['aria-label'] ?? ''}`) || (/^home$/i.test(said) && where) || (said && title && (title.toLowerCase().startsWith(said.toLowerCase()) || said.toLowerCase().startsWith(title.toLowerCase())));
    const isEmpty = NO_GOAL.test(where);
    const section = /^#([\w:.-]+)$/.exec(where)?.[1];
    if (!isEmpty && !section) return;
    const own = { ...el, attrs: { ...attrs } };
    if (inside(el, (p) => 'onclick' in p.attrs || (p.tag !== 'form' && hasFrameworkHandler(p) && !('x-data' in p.attrs)))) return;
    delete own.attrs.href; // Scripts that look for every a[href^="#"] only scroll to the place.
    const click = clickOn(Object.assign(own, { parent: el.parent }));
    if (click?.isAlive || (attrs.role && !/^(?:link|menuitem)$/.test(attrs.role) && click === null && 'aria-controls' in attrs)) return;
    if (isEmpty) {
      if (click === null && isTop) return;
      if (!said && (!below(el).length || (!('href' in attrs) && !below(el).some((c) => SOCIAL.test(`${c.attrs.class ?? ''} ${c.attrs.alt ?? ''}`))))) return; // Nobody takes an icon without an address for a link.
      told.add(el);
      return void hit('dead-link', el, click?.isMissing || click === null ? unsure('confirmed') : 'confirmed', click?.why ? `${nameOf(el)}: ${lowerFirst(click.why)}` : `${nameOf(el)} ${'href' in attrs ? `leads to "${where}"` : 'has no address'}`);
    }
    if (/^top$/i.test(section)) return;
    if (!ids.has(section)) {
      if (page.isFull && !isDynamic(page.text) && !scriptMakes(section)) {
        told.add(el);
        hit('dead-link', el, unsure('confirmed'), `${nameOf(el)} leads to "${where}", but the page has no part with that id`);
      }
      return;
    }
    // "Start planning" that only leads to the part it stands in
    const around = inside(el, (p) => p.attrs.id === section);
    if (around && !/^(?:body|html|main|header|nav)$/.test(around.tag) && !/\btoc\b|contents/i.test(around.attrs.class ?? '')) {
      told.add(el);
      hit('dead-link', el, 'likely', `${nameOf(el)} leads to "${where}", the part of the page it already stands in`);
    }
  }
  const scriptMakes = (id) => project.files.some((f) => /^(?:javascript|typescript|html)$/.test(f.lang) && f !== file && new RegExp(`\\bid\\s*=\\s*\\\\?["'\`]${id.replace(/\W/g, '\\$&')}|\\.id\\s*=\\s*["'\`]${id.replace(/\W/g, '\\$&')}`).test(f.text));

  const hands = pointers(project).selectors.filter(({ reach }) => !reach || file.path.startsWith(reach));
  function examineOther(el) {
    if (wiring.isUnsure || told.has(el) || isOutermost(el) || isHidden(el) || inside(el, (p) => told.has(p) || p.tag === 'thead') || /\bloading\b/i.test(words(el))) return;
    if (/^(?:thead|tbody|table|a|button|input|select|textarea|option|label|body|html|head|title|style|script|meta|link|br|hr|canvas|video|audio|iframe|summary|details|dialog|template|slot|form|area|object|embed)$/.test(el.tag) || el.tag.includes('-')) return;
    const isPointer = /(?:^|\s)cursor-pointer(?=\s|$)/.test(el.attrs.class ?? '') || /cursor\s*:\s*pointer/i.test(el.attrs.style ?? '') || hands.some(({ parsed }) => isMeant(el, parsed));
    if (!words(el) && ![el, ...below(el)].some((c) => /^(?:img|svg|i|picture)$/.test(c.tag) || /\b(?:icon|fa|bi)-/.test(c.attrs.class ?? ''))) return; // There is nothing to click.
    const isSocial = (/^(?:i|img)$/.test(el.tag) || el.attrs.class?.match(/\bfa-/)) && SOCIAL.test(`${el.attrs.class ?? ''} ${el.attrs.alt ?? ''} ${(el.attrs.src ?? '').split('/').at(-1)}`);
    if (!isPointer && !isSocial) return;
    const interactive = (p) => (p.tag === 'a' && 'href' in p.attrs) || isButton(p) || /^(?:input|select|textarea|label|summary)$/.test(p.tag) || clickOn(p)?.isAlive;
    if (below(el).some(interactive) || takenAround(el) || inside(el, isButton)) return;
    const click = clickOn(el);
    if (click?.isAlive || (click && !click.why)) return;
    // The words next to an icon can be the link.
    if (isSocial && !isPointer && (el.parent?.children ?? []).some((c) => c !== el && (c.tag === 'a' || below(c).some((x) => x.tag === 'a')))) return;
    told.add(el);
    const social = SOCIAL.exec(`${el.attrs.class ?? ''} ${el.attrs.alt ?? ''} ${el.attrs.src ?? ''}`)?.[1];
    hit('looks-clickable', el, unsure('likely'), isSocial && !isPointer ? `The ${social} icon leads nowhere` : `${nameOf(el)} shows a hand when the mouse is on it, but ${click?.why ? lowerFirst(click.why) : 'it has no link and no handler'}`);
  }

  // <nav><ul><li>Home</li><li>Prices</li></ul></nav>
  function examineList(el) {
    if (wiring.isUnsure || isHidden(el)) return;
    const items = el.children.filter((c) => c.tag === 'li');
    const interactive = (p) => /^(?:a|button|input|select|textarea|label|summary|ul|ol|details)$/.test(p.tag) || p.tag.includes('-') || hasFrameworkHandler(p) || 'onclick' in p.attrs || lookAt(p, wiring).isAlive;
    if (items.length < 2 || below(el).some(interactive) || clickOn(el)?.isAlive || takenAround(el)) return;
    const texts = items.map(words);
    if (texts.some((t) => !t || t.length > 30 || isDynamic(t))) return;
    const near = (test) => test(el) || Boolean(inside(el, test));
    if (near((p) => /breadcrumb/i.test(`${p.attrs.class ?? ''} ${p.attrs['aria-label'] ?? ''}`))) return;
    const isMenu = near((p) => /^(?:nav|header)$/.test(p.tag) || /(?:^|[\s_-])(?:nav(?:bar|igation)?|menu|links)(?:$|[\s_-])/i.test(`${p.attrs.class ?? ''} ${p.attrs.id ?? ''}`));
    const isFooter = near((p) => p.tag === 'footer' || /footer/i.test(p.attrs.class ?? ''));
    const known = texts.filter((t) => MENU_WORD.test(t)).length;
    if (!(isMenu ? known >= 1 : isFooter ? known >= 2 : known >= 3 && known >= items.length / 2)) return;
    for (const i of [...items, ...below(el)]) told.add(i);
    hit('looks-clickable', el, unsure(known >= 2 ? 'confirmed' : 'likely'), `The entries ${texts.slice(0, 4).map((t) => `"${t}"`).join(', ')} look like a menu, but none of them is a link`);
  }

  // Filler text, the same words again and again, and pictures that only fill the space
  function examineTexts() {
    const seen = new Map();
    const generic = new Map();
    const at = (el) => (el && !/^(?:script|style|template|noscript|code|pre|textarea|option)$/.test(el.tag) ? el : null);
    const own = (el) => (el.node.childNodes ?? []).filter((c) => c.nodeName === '#text').map((c) => c.value).join(' ').replace(/\s+/g, ' ').trim();
    const spell = speller((el, note) => hit('misspelled-word', el, 'likely', note), isEnglish(elements.filter(at).map(own).join(' ')));
    for (const el of elements) {
      if (!at(el) || /^(?:slot)$/.test(el.tag) || inside(el, (p) => /^(?:code|pre|svg|template|noscript|head|slot)$/.test(p.tag))) continue;
      const text = own(el);
      for (const said of [text, el.attrs.alt, el.attrs.placeholder, el.attrs.title, el.tag === 'input' && /^(?:button|submit)$/i.test(el.attrs.type ?? '') ? el.attrs.value : null]) if (said) spell(el, said);
      for (const said of [text, el.attrs.alt, el.tag === 'input' && /^(?:button|submit)$/i.test(el.attrs.type ?? '') ? el.attrs.value : null, /^(?:mailto|tel):/i.test(el.attrs.href ?? '') ? el.attrs.href.replace(/^\w+:/, '') : null]) {
        if (!said) continue;
        const filler = fillerIn(said);
        if (filler) {
          hit('placeholder-text', el, 'confirmed', filler.name ? `${filler.name}: "${filler.found}"` : `"${filler.found}"`);
          break;
        }
        if (genericIn(said) && !/^(?:label|th|dt|legend)$/.test(el.tag)) {
          const like = said.toLowerCase().replace(/\d+|\b(?:one|two|three|four)\b/g, '#');
          (generic.get(like) ?? generic.set(like, []).get(like)).push({ el, said });
        }
      }
      if (text.length > 3 && /[a-z]/i.test(text) && !isDynamic(text) && !/[{}]|^@/.test(text) && !inside(el, (p) => /^(?:a|button|select|nav|footer|table)$/.test(p.tag)) && !/^(?:a|button|option|label|th|td|title)$/.test(el.tag)) (seen.get(text) ?? seen.set(text, []).get(text)).push(el);
      if (el.tag === 'img' && FILLER_PICTURE.test(el.attrs.src ?? '')) hit('placeholder-image', el, 'confirmed', shortened(el.attrs.src, 80));
      const repeated = /\b(\w{4,20})(?:\W+\1\b){5,}/i.exec(text);
      if (repeated) hit('placeholder-text', el, 'confirmed', `"${repeated[1]}", again and again`);
    }
    for (const all of generic.values()) if (all.length > 1) hit('placeholder-text', all[0].el, 'likely', `"${shortened(all[0].said)}", ${all.length} times`);
    if (isTemplate) return;
    for (const [said, all] of seen) {
      const words = said.split(/\s+/).length;
      // <b>70 <span>USD</span></b> is a unit, and <span class="badge">Special price</span> a sticker. Both may stand there again and again.
      const isName = (el) => (/^(?:h[1-6]|p|li|figcaption|strong)$/.test(el.tag) || /title|name|heading/i.test(el.attrs.class ?? ''))
        && !/badge|label|\btag\b|sticker|unit|price|currency|sale|discount/i.test(`${el.attrs.class ?? ''} ${el.parent?.attrs.class ?? ''}`) && !/\d/.test(el.parent && !/^(?:body|main|div|section|ul|ol)$/.test(el.parent.tag) ? textOf(el.parent.node) : '');
      if (fillerIn(said) || (words >= 12 ? all.length < 3 : words >= 5 ? all.length < 4 : all.length < 10 || !isName(all[1]) || /^(?:new|sale|in stock|out of stock|sold out|free|per|from|read|view|learn|see|add|buy|\W+|by)\b/i.test(said))) continue;
      hit('placeholder-text', all[1], words >= 5 || all.length >= 12 ? 'likely' : 'potential', `The same text ${all.length} times: "${shortened(said)}"`);
    }
  }

  const start = startPageIn(page.text);
  if (start) hit('template-page', 1, 'confirmed', `It still shows the start page of ${start}`);
  for (const el of elements) if (el.tag === 'form') examineForm(el);
  for (const el of elements) if (el.tag === 'form') {
    examineFiles(el);
    examineReload(el);
  }
  for (const el of elements) if (/^(?:ul|ol)$/.test(el.tag)) examineList(el);
  for (const el of elements) {
    if (isButton(el)) examineButton(el);
    else if (el.tag === 'a') examineLink(el);
    else examineOther(el);
  }
  reportNetworks();
  if (!start) examineTexts();
  return { isDeadLink: (el) => el.tag === 'a' && told.has(el), isLive };
}

// Whether another file uses this one as a part of its page, and listens to clicks on it.
function takesClicks(file, project) {
  const name = file.name.replace(/\.(?:component\.html|html?|vue|svelte|astro)$/i, '');
  const script = project.byPath.get(file.path.replace(/\.html$/, '.ts'))?.text ?? '';
  const tag = /\bselector\s*:\s*['"`]([\w-]+)/.exec(script)?.[1] ?? null;
  const names = [tag, ...(/^[A-Z]/.test(name) ? [name, name.replace(/(?<=[a-z\d])[A-Z]/g, (c) => `-${c}`).toLowerCase()] : [])].filter(Boolean).map((n) => n.replace(/[^\w-]/g, ''));
  if (!names.length) return false;
  const usage = new RegExp(`<(?:${names.join('|')})(?=[\\s>])[^<]{0,600}?(?:@click|v-on:click|\\(click\\)|on:click|onclick|routerLink)`);
  return project.files.some((f) => f !== file && /^(?:html|vue|svelte|astro|javascript|typescript)$/.test(f.lang) && usage.test(f.text));
}

const lowerFirst = (text) => text[0].toLowerCase() + text.slice(1);

// A page without anything to see. Returns why, or null.
export function whyEmpty(text, page, { hasScripts = false } = {}) {
  if (!text.trim()) return 'The file is empty';
  if (!page.isFull || /\{%|\{\{|<%|<\?|<!--#include|@(?:extends|yield|include)|\sth:\w|%[\w.]+%|\s(?:v-|ng-|x-|\*ng)\w+=/.test(text)) return null;
  const { elements } = page;
  if (elements.some((e) => e.tag === 'meta' && /^refresh$/i.test(e.attrs['http-equiv'] ?? ''))) return null;
  const body = elements.find((e) => e.tag === 'body');
  const parts = body ? below(body) : elements;
  if (parts.some((p) => p.attrs.id && !p.children.length) && hasScripts) return null; // <div id="root"></div>: a script fills it.
  if (parts.some((p) => /^(?:script|img|picture|video|audio|iframe|canvas|svg|form|input|button|object|embed|frame|frameset|textarea|select|table)$/.test(p.tag) || p.tag.includes('-')) || elements.some((e) => e.tag === 'script' && (e.attrs.src || textOfScript(e)))) return null;
  const said = body ? textOf(body.node).replace(/\s+/g, ' ').trim() : '';
  if (!said) return 'Nothing is on it yet';
  const main = parts.filter((p) => !/^(?:nav|header|footer|a|ul|li)$/.test(p.tag) && !inside(p, (x) => /^(?:nav|header|footer)$/.test(x.tag)));
  const own = main.filter((p) => !main.includes(p.parent)).map((p) => textOf(p.node)).join(' ').replace(/\s+/g, ' ').trim();
  return own.length < 40 && said.length < 400 ? (own ? `It only says "${shortened(own)}"` : 'It only has a menu') : null;
}

/** A page that only takes over the frame of another page: {% extends "base.html" %}{% block content %}{% endblock %}. isFrame: other pages take over this one. */
export function whyNothingAdded(text, { isFrame = false } = {}) {
  if (isFrame || !/\{%/.test(text)) return null;
  const own = withoutPageNotes(withoutNotes(text)).trimStart();
  if (!/^\{%[-+]?\s*extends\s/.test(own)) return null;
  const blocks = [...own.matchAll(/\{%[-+]?\s*block\s+([\w.-]+)[^%]*%\}([^]*?)\{%[-+]?\s*endblock\b/g)];
  const main = blocks.filter((b) => /^(?:page_?)?(?:content|container|main|body|inner|page)/i.test(b[1]));
  if (!main.length || main.some((b) => b[2].trim()) || blocks.some((b) => /\{%[-+]?\s*(?:include|block|for|if|import|call)\b|\{\{|<(?:div|p|h[1-6]|form|table|section|main|ul|img)\b/i.test(b[2]))) return null;
  return `The part "${main[0][1]}" is empty, so only the frame of the other pages shows`;
}
const textOfScript = (e) => (e.node.childNodes ?? []).map((c) => c.value ?? '').join('').trim();
