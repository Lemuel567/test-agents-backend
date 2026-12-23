// Opens a live site the way a visitor would and collects its pages for the site checks.
import { parsePage } from '../checks/web/examine.js';
import { cutEndless } from './endless.js';
import { explain, isCertificateProblem, isSameSite, parseAddress, Visitor } from './net.js';
import { UserError } from './source.js';

const MOST_PAGES = 8;
// Opening a page should never change anything, but some apps get that wrong. These links are left alone.
const MAY_CHANGE = /log-?_?out|sign-?_?out|delete|remove|destroy|unsubscribe|cancel|checkout|add[-_]?to|download|export|[?&](action|do)=/i;
const IS_FILE = /\.(pdf|zip|rar|gz|7z|exe|dmg|msi|apk|jpe?g|png|gif|webp|avif|svg|ico|mp[34]|mov|webm|docx?|xlsx?|pptx?|csv|xml|json|txt|rss|atom|woff2?|css|m?js)$/i;

function textOf(answer) {
  const charset = /charset=["']?([\w-]+)/i.exec(answer.headers['content-type'] ?? '')?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(answer.body.subarray(0, 2000).toString('latin1'))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(answer.body);
  } catch {
    return answer.body.toString('utf8');
  }
}

export function readPage(answer) {
  const text = textOf(answer);
  const isHtml = /html/i.test(answer.headers['content-type'] ?? '') || (!answer.headers['content-type'] && /^\s*<(!doctype|html)/i.test(text));
  return { url: answer.url, status: answer.status, headers: answer.headers, answer, html: isHtml ? cutEndless(text).text : null, rendered: null, path: answer.path ?? [] };
}

// Same-site links in the page, each once: [{ url, el }]
export function linksIn(html, pageUrl) {
  const { elements } = parsePage(html);
  let base = new URL(pageUrl);
  const own = elements.find((e) => e.tag === 'base' && e.attrs.href)?.attrs.href;
  if (own) base = URL.parse(own, base) ?? base;
  const seen = new Map();
  for (const el of elements) {
    if (el.tag !== 'a' || !el.attrs.href || /^\s*(#|javascript:|mailto:|tel:|data:)/i.test(el.attrs.href)) continue;
    const url = URL.parse(el.attrs.href.trim(), base);
    if (!url || !/^https?:$/.test(url.protocol) || !isSameSite(url, new URL(pageUrl))) continue;
    url.hash = '';
    if (!seen.has(url.href)) seen.set(url.href, { url: url.href, el });
  }
  return [...seen.values()];
}

export class Site {
  notes = [];
  pages = [];
  blocked = null; // Why nothing beyond the connection could be checked.
  isUnreachable = false;
  certificateProblem = null;
  pictures = {};

  constructor(url, visitor, isLocal) {
    this.url = url;
    this.visitor = visitor;
    this.isLocal = isLocal;
    this.host = new URL(url).host;
  }

  get start() {
    return this.pages[0];
  }

  // Picks more pages to look at: first one from each part of the site, then the rest.
  choose(links, most = MOST_PAGES) {
    const known = new Set(this.pages.map((p) => address(p.url)));
    const fresh = links.map((l) => l.url).filter((u) => {
      const { pathname, search } = new URL(u);
      if (known.has(address(u)) || MAY_CHANGE.test(pathname + search) || IS_FILE.test(pathname)) return false;
      known.add(address(u));
      return true;
    });
    const parts = new Set();
    const first = fresh.filter((u) => {
      const part = new URL(u).pathname.split('/')[1];
      return !parts.has(part) && parts.add(part);
    });
    return [...new Set([...first, ...fresh])].slice(0, Math.max(0, most - this.pages.length));
  }

  // Opens more pages. Pages that cannot be opened are left for the link check.
  async addPages(urls) {
    for (const url of urls) {
      try {
        const answer = await this.visitor.visit(url);
        if (answer.leadsTo || answer.status >= 400) continue;
        const page = readPage(answer);
        if (page.html && !this.pages.some((p) => address(p.url) === address(page.url))) this.pages.push(page);
      } catch (err) {
        if (err.code === 'LIMIT') return;
        if (err.name === 'AbortError') throw err;
      }
    }
  }

  close() {
    this.visitor.close();
  }
}

const address = (url) => {
  const { pathname } = new URL(url);
  return pathname.replace(/\/(index\.html?)?$/, '') || '/';
};

// Stands in for a site that could not be opened, so that the code can still be checked.
export function unreachableSite(input, why) {
  const site = new Site(parseAddress(input).href, { close() {} }, false);
  site.isUnreachable = true;
  site.blocked = why;
  site.notes.push(`The live site could not be checked, so this report is only about the code. ${why}`);
  return site;
}

export async function openSite(input, { allowLocal = false, signal } = {}) {
  let wanted = parseAddress(input);
  if (!wanted) throw new UserError('That does not look like a website address. Example: https://example.com');
  const visitor = new Visitor({ allowLocal, signal });
  let answer;
  try {
    try {
      answer = await visitor.visit(wanted);
    } catch (err) {
      // Nobody typed https, so the plain address gets a try as well.
      if (wanted.protocol !== 'https:' || /^\s*https:/i.test(input) || isCertificateProblem(err) || err.code === 'PRIVATE_ADDRESS' || err instanceof UserError || signal?.aborted) throw err;
      const plain = new URL(wanted);
      plain.protocol = 'http:';
      answer = await visitor.visit(plain).catch(() => {
        throw err;
      });
      wanted = plain;
    }
  } catch (err) {
    signal?.throwIfAborted();
    if (!isCertificateProblem(err)) {
      visitor.close();
      throw new UserError(explain(err));
    }
    const site = new Site(wanted.href, visitor, false);
    site.certificateProblem = err.code;
    site.blocked = 'The security certificate is not valid, so the pages were not opened.';
    return site;
  }
  const refuse = (text) => {
    visitor.close();
    throw new UserError(text);
  };
  if (answer.leadsTo) refuse(`This address sends visitors on to ${answer.leadsTo.host}. If that site is yours too, check that address instead.`);
  if (/^(401|403|429)$/.test(answer.status) || answer.headers['cf-mitigated']) refuse(`The site did not let SENTINEL in (answer ${answer.status}). It may ask for a password or block automatic visits.`);
  if (answer.status >= 400) refuse(`The site answered with an error (${answer.status}), so there is no page to check. Make sure the address works in your browser.`);
  const site = new Site(answer.url, visitor, /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/.test(new URL(answer.url).hostname));
  site.asked = wanted.href;
  site.pages.push(readPage(answer));
  if (!site.start.html) site.notes.push('The address answers with data instead of a web page, so only its connection and headers were checked.');
  return site;
}
