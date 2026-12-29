// Words in tags that browsers do not know, and addresses that only exist on the computer of the person who made the page.
import { shortened } from '../unfinished/words.js';

// The names that people mean most often. Browsers silently pass over a name that they do not know.
const MEANT = ['src', 'href', 'class', 'style', 'type', 'value', 'placeholder', 'onclick', 'onsubmit', 'onchange', 'alt', 'height', 'width', 'name', 'method', 'action', 'target', 'title', 'required', 'checked', 'disabled', 'colspan', 'rowspan', 'controls', 'autoplay'];
const KNOWN = new Set([...MEANT, ...`id rel for form lang dir data min max low high step size sizes span start open kind loop muted wrap list label cite color face align valign border scope shape media role slot part is key ref tabindex hidden
  accept charset content defer async nonce integrity crossorigin download ping coords headers icon default selected multiple pattern readonly maxlength minlength autocomplete autofocus novalidate enctype datetime reversed srcset srcdoc srclang sandbox allow loading decoding poster preload
  playsinline itemprop itemscope itemtype itemid property version xmlns fill stroke points d x y r cx cy rx ry dx dy x1 x2 y1 y2 path mask clip filter offset opacity transform text font clear compact nowrap noshade summary abbr axis char background bgcolor link vlink alink text code object archive codebase
  classid standby declare usemap ismap longdesc frameborder scrolling marginwidth marginheight spellcheck draggable contenteditable translate inert popover anchor as blocking fetchpriority imagesizes imagesrcset color
  hspace vspace rules frame cellpadding cellspacing language event profile scheme http-equiv nohref state tooltip delay active page to tile flex layout grow`.split(/\s+/)]);

// One letter too few, one twice, or two that changed places: scr, herf, calss, plceholder, onlick
function isSlip(word, meant) {
  if (word.length === meant.length) {
    const at = [...word].findIndex((c, i) => c !== meant[i]);
    return at >= 0 && word[at] === meant[at + 1] && word[at + 1] === meant[at] && word.slice(at + 2) === meant.slice(at + 2);
  }
  if (meant.length < 5) return false;
  const [short, long] = word.length < meant.length ? [word, meant] : [meant, word];
  if (long.length - short.length !== 1) return false;
  const at = [...long].findIndex((c, i) => c !== short[i]);
  return long.slice(at + 1) === short.slice(at) && (long === meant || long[at] === long[at - 1]);
}
const FROM_REACT = { classname: 'class', htmlfor: 'for' };
const OWN = /^(?:file:\/\/\/?|[a-z]:[\\/]{1,2}(?=[^\\/\s])|\/(?:Users|home)\/[\w.-]+\/(?=[\w.-]+\/|[\w-]+\.))/i;
const TEXT = {
  title: 'A word in a tag is misspelled',
  why: 'Browsers silently pass over a word that they do not know. The picture, the link or the design is missing, and there is no message that says why.',
  fix: 'Correct the word.',
  example: '<img src="pen.jpg" alt="A blue pen">\n<a href="about.html" class="top">About us</a>',
};

export function examineAttributes(page, hit, { isTemplate = false } = {}) {
  for (const el of page.elements) {
    if (el.tag.includes('-') || /^(?:svg|math|path|g|use|script|template)$/.test(el.tag)) continue;
    for (const [name, value] of Object.entries(el.attrs)) {
      if (/^(?:src|href|action|poster|data|background|srcset)$/.test(name) && OWN.test(value.trim())) hit('own-disk', el, 'confirmed', `"${shortened(value.trim(), 70)}"`);
      else if (name === 'style') { const m = /url\(\s*["']?([^"')]+)/i.exec(value); if (m && OWN.test(m[1])) hit('own-disk', el, 'confirmed', `"${shortened(m[1], 70)}"`); }
      if (KNOWN.has(name) || !/^[a-z]{3,}$/.test(name)) continue;
      const meant = Object.hasOwn(FROM_REACT, name) ? FROM_REACT[name] : MEANT.find((m) => isSlip(name, m));
      if (!meant || (isTemplate && Object.hasOwn(FROM_REACT, name) && !page.isFull)) continue;
      hit('wrong-attribute', el, 'confirmed', `<${el.tag}> has "${name}". ${Object.hasOwn(FROM_REACT, name) ? `That is the name in React. In HTML it is "${meant}"` : `"${meant}" was meant`}`, undefined, { ...TEXT, severity: /^(?:src|href|action|onclick|onsubmit|class|type|name|method)$/.test(meant) ? 'medium' : 'low' });
    }
    if (el.tag === 'link' && !('rel' in el.attrs) && /\.css(?:[?#]|$)/i.test(el.attrs.href ?? '')) {
      hit('wrong-attribute', el, 'confirmed', 'rel="stylesheet" is missing, so the browser never loads the design', undefined, { ...TEXT, severity: 'high', title: 'The design of the page is never loaded', why: 'Without rel="stylesheet", the browser does not know what the file is for, and leaves it out. The page has no colours and no layout.', fix: 'Add the missing word.', example: '<link rel="stylesheet" href="style.css">' });
    }
  }
}

// background: url('D:/pictures/paper.png'), and <img src="C:\\Users\\…"> in the pages of React and others
export function findOwnDisk(project, report) {
  for (const file of project.files) {
    if (file.isTest || file.isBuilt || file.isLive) continue;
    const pattern = file.lang === 'css' ? /url\(\s*["']?([^"')\n]+)|@import\s*["']([^"'\n]+)/gi : /\.(?:jsx|tsx|vue|svelte)$/.test(file.path) ? /\b(?:src|href|poster)\s*=\s*\{?\s*["'`]([^"'`\n]+)/g : null;
    if (!pattern) continue;
    for (const m of file.text.matchAll(pattern)) {
      const to = (m[1] ?? m[2]).trim();
      if (OWN.test(to)) report({ rule: 'own-disk', file: file.path, line: file.lineAt(m.index), certainty: 'confirmed', note: `"${shortened(to, 70)}"` });
    }
  }
}
