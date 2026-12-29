// Passwords that a page itself gives away: "Demo: admin@shop.com / admin123". Everybody who opens the page can sign in with them.
import { isGuessed, isKnownNumber, POWER } from './easy.js';

const NAME = String.raw`(?:[\w.+-]+@[\w-]+(?:\.[\w-]+)+|[a-z][\w.-]{2,30})`;
const WORD = String.raw`(?:password|passwort|passwd|pass|pwd|contrase[ñn]a|senha|mot de passe)`;
const LABEL = String.raw`(?:user ?-?name|user ?-?id|user|e-?mail(?: address)?|login|account|(?:student|staff|employee|matric\w*) ?(?:id|no\.?|number)|phone)`;
// "password: x" and "password - x", but not password-label or owner_is_admin
const IS = String.raw`(?:\s*(?:=>|[=:→–])\s*|\s+(?:is|-)\s+)`;
// Email: admin@shop.com  Password: admin123
const TOLD = new RegExp(String.raw`(?<![\w-])${WORD}${IS}["'“‘\`(]?([^\s"'”’\`<>]{4,40})`, 'gi');
const NAMED = new RegExp(String.raw`(?<![\w-])${LABEL}${IS}["'“‘\`(]?(${NAME})`, 'gi');
// admin@shop.com / admin123, or admin:admin123. In "Demo: admin@shop.com", the second part is a name.
const PAIR = new RegExp(String.raw`(?<![\w@./:-])(${NAME})\s*(?:\/|\||:|–|,|\band\b)\s*(?:${WORD}\s*[:=]?\s*)?["'“‘\`]?(?![\w.+-]{1,40}@[\w-]{1,40}\.)([^\s"'”’\`<>/|,]{4,40})`, 'gi');
const ABOUT_ACCOUNTS = /\b(?:demo|test|sample|default|dummy|trial|guest|try|use|admin)\b[^.!?]{0,60}\b(?:account|log-?in|credential|user|access|sign-?in|password|admin)|\b(?:credentials?|log-?in (?:details|info|with|as|using)|sign-?in (?:with|as|using))\b|\bdemo\b/i;
const NO_PASSWORD = /^(?:[*•·x.…_-]+|\$\w*(?:pass|pwd)\w*|.*(?:[{}[\]<>]|\.\.\.|https?:).*|(?:your|enter|my|the|new|old|some)[_-]?\w*|.*(?:_here|required|optional|forgot|minimum|characters?|example\.com).*)$/i;

// label.password, form.login.password: where a translated text is found
const IS_KEY = /^[a-z][a-zA-Z]*(?:[._][a-zA-Z]+)*[._](?:passw(?:or)?d|pwd|pass|label|title|text|placeholder|hint)$/;

// Whether this text is a password, and not the next word of a sentence
export function isTyped(text, name = '') {
  if (text.length < 4 || text.length > 40 || /\s/.test(text) || NO_PASSWORD.test(text) || IS_KEY.test(text)) return false;
  if (/^[\d.,:/%+-]+$/.test(text)) return isKnownNumber(text); // 85%, 12/15 and 2026 are no passwords. 123456 is.
  return (/\d/.test(text) && /[a-z]/i.test(text)) || /[a-z][@$!#][a-z\d]/i.test(text) || isGuessed(text, name ? [name] : []);
}

const trimmed = (value) => value.replace(/[.,;:!?)\]”’"'`]+$/, (end) => (end[0] === '!' ? '!' : ''));

/** Name and password that a text tells its readers: { value, index, name } or null. isLogin: the text stands next to a form to sign in. */
export function accountTold(text, { isLogin = false } = {}) {
  if (text.length > 20_000) text = text.slice(0, 20_000);
  for (const m of text.matchAll(TOLD)) {
    const from = Math.max(0, m.index - 160);
    const near = text.slice(from, m.index + m[0].length + 160);
    const name = [...near.matchAll(NAMED)].map((n) => trimmed(n[1])).find((n) => !/^(?:and|or|the|your|with|password)$/i.test(n)) ?? /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(near)?.[0];
    const value = trimmed(m[1]);
    if (!name || !isTyped(value, name) || !(isLogin || ABOUT_ACCOUNTS.test(near))) continue;
    return { value, name, index: m.index + m[0].lastIndexOf(m[1]) };
  }
  for (const m of text.matchAll(PAIR)) {
    const value = trimmed(m[2]);
    const near = text.slice(Math.max(0, m.index - 160), m.index + m[0].length + 40);
    if (!(m[1].includes('@') || /^(?:admin\w*|demo\w*|test\w*|user\w*|guest|student\w*|teacher\w*|staff\w*|manager|root|super\w*)$/i.test(m[1])) || !isTyped(value, m[1]) || !ABOUT_ACCOUNTS.test(near)) continue;
    return { value, name: m[1], index: m.index + m[0].lastIndexOf(m[2]) };
  }
  return null;
}

export const isPowerful = (name) => POWER.test(name) || /admin/i.test(name);

// What the report says about it. The password itself never appears there.
export const noteOn = (name, where) => `${where}${isPowerful(name) ? ', for an account that may do more than others' : ''}`;

// A page that teaches something shows pieces of programs: password: password, or WHERE password = '$password'. Nobody can sign in with these.
const IS_PROGRAM = /[{};]|=>|\$\w|\b(?:SELECT|INSERT|UPDATE|WHERE|HTTP\/\d|curl|function|const|var|def|class|import|return)\b|&\w+=/;
const isSample = (node) => /^(?:pre|code|samp)$/.test(node.nodeName) && IS_PROGRAM.test(allText(node));
const allText = (node) => (node.nodeName === '#text' ? node.value : (node.childNodes ?? []).map(allText).join(''));

// The text as people see it: a new line or a new cell does not run into the word before it.
const INLINE = /^(?:b|i|em|strong|span|code|a|small|mark|kbd|u|font|sup|sub)$/;
function seenText(node) {
  if (node.nodeName === '#text') return node.value;
  if (/^(?:script|style|template|noscript)$/.test(node.nodeName)) return '';
  if (isSample(node)) return ' … ';
  const inside = (node.childNodes ?? []).map(seenText).join('');
  return INLINE.test(node.nodeName) ? inside : ` ${inside} `;
}

/** The passwords in the text, the fields and the comments of one page: [{ el, value, name, where }] */
export function passwordsOnPage(page) {
  const out = [];
  const fields = page.elements.filter((e) => e.tag === 'input' && /^password$/i.test(e.attrs.type ?? ''));
  for (const el of fields) {
    const value = el.attrs.value ?? '';
    if (isTyped(value)) out.push({ el, value, name: nameNextTo(el), where: 'The form is already filled in' });
  }
  // The smallest part of the page that holds both the name and the password
  const body = page.elements.find((e) => e.tag === 'body') ?? null;
  const tops = body ? [body] : page.elements.filter((e) => !e.parent);
  const text = tops.map((e) => seenText(e.node)).join(' ').replace(/\s+/g, ' ');
  const told = accountTold(text, { isLogin: fields.length > 0 });
  if (told) {
    let el = null;
    for (let next = tops.find((e) => seenText(e.node).includes(told.value)); next; ) {
      el = next;
      next = el.children.find((c) => seenText(c.node).includes(told.value));
    }
    if (el) out.push({ el, value: told.value, name: told.name, where: 'The text of the page tells it' });
  }
  for (const m of page.source.matchAll(/<!--([\s\S]{8,800}?)-->/g)) {
    const told = accountTold(m[1].replace(/\s+/g, ' '), { isLogin: fields.length > 0 });
    if (told) out.push({ el: { line: page.source.slice(0, m.index).split('\n').length }, value: told.value, name: told.name, where: 'A comment in the page tells it, and everybody can open that' });
  }
  return out;
}

// The name that is filled in next to the password
function nameNextTo(field) {
  let form = field.parent;
  while (form && form.tag !== 'form' && form.parent) form = form.parent;
  const find = (el) => (el.tag === 'input' && el !== field && /^(?:text|email|tel|)$/i.test(el.attrs.type ?? '') && el.attrs.value) || el.children.map(find).find(Boolean) || '';
  return form ? find(form) : '';
}
