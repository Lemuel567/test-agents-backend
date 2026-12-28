// Links that lead nowhere, and what the site says about pages that do not exist.
import { randomBytes } from 'node:crypto';
import { ownPages } from '../unfinished/routes.js';
import { parsePage, snippet, textOf } from '../web/examine.js';
import { linksIn } from '../../engine/site.js';

const MOST = 80;
const MAY_CHANGE = /log-?_?out|sign-?_?out|delete|remove|destroy|unsubscribe|[?&](action|do)=/i;
const DETAILS = /Traceback \(most recent call last\)|\bat [\w.<>$ [\]]{1,200} \((?:\/|[A-Z]:\\|file:|node:)[^)\n]{1,300}:\d+:\d+\)|\/(?:home|var\/www|usr\/src|app)\/[\w./-]+\.(?:js|ts|py|php|rb)\b|DEBUG = True|(?:Fatal error|Warning|Notice): .{0,200} on line \d+|Whitelabel Error Page|Werkzeug Debugger|ActionController::RoutingError|Stack trace:/;
const strip = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/nonce="[^"]*"|\b[0-9a-f]{16,}\b/gi, '').replace(/\s+/g, ' ');

// The lists that Apache, nginx, Python and Node.js make of a folder without a start page
export const isFileList = (html) => /<title>\s*(?:Index of \/|Directory listing for|listing directory)/i.test(html);

// Pages that only the scripts of the site know. After a click they show up, but a server that was not told about them answers with an error when somebody opens one directly.
function pagesOfScripts(site) {
  const own = site.outside ? ownPages(site.outside.project) : null;
  if (!own) return null;
  const base = own.base ?? new URL(site.start.url).pathname.replace(/[^/]*$/, '').replace(/\/$/, '');
  const scripts = parsePage(site.start.html).elements.filter((e) => e.tag === 'script' && e.attrs.src).map((e) => e.attrs.src);
  return {
    urls: own.paths.map((path) => new URL(base + path, site.url).href),
    has(url) {
      const { pathname } = new URL(url);
      return pathname.startsWith(`${base}/`) && own.has(pathname.slice(base.length));
    },
    // GitHub Pages shows the file 404.html. It can be a copy of the app, or send people back to it.
    isShownAnyway: (text) => scripts.some((s) => text.includes(s)) || /\blocation\s*\.\s*(?:replace|assign|href)\b|http-equiv=["']?refresh/i.test(text),
  };
}

export default {
  id: 'site-links',
  surface: 'Links and error pages',
  fields: ['web', 'security'],
  notApplicable: 'The live address does not show a web page.',
  applies: (site) => Boolean(site?.blocked || site?.start?.html),

  async run({ site, report, progress }) {
    const own = pagesOfScripts(site);
    const missing = new URL(`/sentinel-check-${randomBytes(6).toString('hex')}`, site.url);
    try {
      const answer = await site.visitor.visit(missing);
      const text = answer.body.toString('utf8');
      const found = DETAILS.exec(text.replace(/<br\s*\/?>|&nbsp;/g, ' ').replace(/&#39;/g, "'"));
      if (found) report({ rule: 'site-error-details', url: missing.href, certainty: 'confirmed', note: found[0].replace(/\s+/g, ' ').slice(0, 120) });
      const wentHome = answer.path.length > 0;
      const same = strip(text) === strip(site.start.html);
      // An app that shows its pages by itself needs its start page at every address.
      if (answer.status === 200 && !answer.leadsTo && !wentHome && !(own && same)) {
        report({ rule: 'soft-404', url: missing.href, certainty: 'confirmed', note: same ? 'It shows the start page instead' : 'It answers 200 for an address that does not exist' });
      }
    } catch (err) {
      if (err.name === 'AbortError') throw err;
    }

    for (const page of site.pages) if (isFileList(page.html)) report({ rule: 'directory-listing', url: page.url, certainty: 'confirmed' });

    const links = new Map();
    for (const page of site.pages) {
      for (const { url, el } of linksIn(page.rendered ?? page.html, page.url)) {
        if (!links.has(url) && !MAY_CHANGE.test(url)) links.set(url, { el, from: page.url });
      }
    }
    for (const page of site.pages) links.delete(page.url);
    const lost = new Set();
    const isLost = async (url) => {
      const answer = await site.visitor.visit(url, { maxBytes: 200_000 });
      if (/^(?:404|410)$/.test(answer.status) && !answer.leadsTo && !own.isShownAnyway(answer.body.toString('utf8'))) lost.add(url);
      return lost.has(url);
    };
    for (const url of own?.urls.filter((u) => !links.has(u) && !site.pages.some((p) => p.url === u) && !MAY_CHANGE.test(u)).slice(0, 3) ?? []) {
      try {
        await isLost(url);
      } catch (err) {
        if (err.name === 'AbortError') throw err;
      }
    }
    let done = 0;
    const list = [...links].slice(0, MOST);
    const check = async ([url, { el, from }]) => {
      try {
        const isFolder = /\/$/.test(new URL(url).pathname);
        let answer = await site.visitor.visit(url, isFolder ? { maxBytes: 4000 } : { method: 'HEAD', maxBytes: 1000 });
        if (isFolder && answer.status === 200 && isFileList(answer.body.toString('utf8'))) report({ rule: 'directory-listing', url, certainty: 'confirmed', note: `The page ${from} links to it` });
        if (/^(400|403|404|405|501)$/.test(answer.status)) answer = await site.visitor.visit(url, { maxBytes: 1000 });
        if (own?.has(url) && /^(?:404|410)$/.test(answer.status) && !answer.leadsTo) await isLost(url);
        else if (/^(404|410|5\d\d)$/.test(answer.status) && !answer.leadsTo) {
          const words = textOf(el.node).replace(/\s+/g, ' ').trim().slice(0, 40);
          report({ rule: 'broken-link', url: from, line: el.line, certainty: 'confirmed', note: `${words ? `"${words}" leads to ` : ''}${url.slice(0, 120)} (answer ${answer.status})`, element: snippet(el) });
        }
      } catch (err) {
        if (err.name === 'AbortError') throw err;
      }
      await progress(++done / list.length);
    };
    for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(check));
    for (const url of lost) report({ rule: 'page-lost-on-reload', url, certainty: 'confirmed', note: `The server answers ${new URL(url).pathname} with an error. Only the scripts of the site know this page` });
  },
};
