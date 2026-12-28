// Links that lead nowhere, and what the site says about pages that do not exist.
import { randomBytes } from 'node:crypto';
import { snippet, textOf } from '../web/examine.js';
import { linksIn } from '../../engine/site.js';

const MOST = 40;
const DETAILS = /Traceback \(most recent call last\)|\bat [\w.<>$ [\]]{1,200} \((?:\/|[A-Z]:\\|file:|node:)[^)\n]{1,300}:\d+:\d+\)|\/(?:home|var\/www|usr\/src|app)\/[\w./-]+\.(?:js|ts|py|php|rb)\b|DEBUG = True|(?:Fatal error|Warning|Notice): .{0,200} on line \d+|Whitelabel Error Page|Werkzeug Debugger|ActionController::RoutingError|Stack trace:/;
const strip = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/nonce="[^"]*"|\b[0-9a-f]{16,}\b/gi, '').replace(/\s+/g, ' ');

// The lists that Apache, nginx, Python and Node.js make of a folder without a start page
export const isFileList = (html) => /<title>\s*(?:Index of \/|Directory listing for|listing directory)/i.test(html);

export default {
  id: 'site-links',
  surface: 'Links and error pages',
  fields: ['web', 'security'],
  notApplicable: 'The live address does not show a web page.',
  applies: (site) => Boolean(site?.blocked || site?.start?.html),

  async run({ site, report, progress }) {
    const missing = new URL(`/sentinel-check-${randomBytes(6).toString('hex')}`, site.url);
    try {
      const answer = await site.visitor.visit(missing);
      const text = answer.body.toString('utf8');
      const found = DETAILS.exec(text.replace(/<br\s*\/?>|&nbsp;/g, ' ').replace(/&#39;/g, "'"));
      if (found) report({ rule: 'site-error-details', url: missing.href, certainty: 'confirmed', note: found[0].replace(/\s+/g, ' ').slice(0, 120) });
      const wentHome = answer.path.length > 0;
      if (answer.status === 200 && !answer.leadsTo && !wentHome) {
        const same = strip(text) === strip(site.start.html);
        report({ rule: 'soft-404', url: missing.href, certainty: 'confirmed', note: same ? 'It shows the start page instead' : 'It answers 200 for an address that does not exist' });
      }
    } catch (err) {
      if (err.name === 'AbortError') throw err;
    }

    for (const page of site.pages) if (isFileList(page.html)) report({ rule: 'directory-listing', url: page.url, certainty: 'confirmed' });

    const links = new Map();
    for (const page of site.pages) {
      for (const { url, el } of linksIn(page.rendered ?? page.html, page.url)) {
        if (!links.has(url) && !/log-?_?out|sign-?_?out|delete|remove|destroy|unsubscribe|[?&](action|do)=/i.test(url)) links.set(url, { el, from: page.url });
      }
    }
    for (const page of site.pages) links.delete(page.url);
    let done = 0;
    const list = [...links].slice(0, MOST);
    const check = async ([url, { el, from }]) => {
      try {
        const isFolder = /\/$/.test(new URL(url).pathname);
        let answer = await site.visitor.visit(url, isFolder ? { maxBytes: 4000 } : { method: 'HEAD', maxBytes: 1000 });
        if (isFolder && answer.status === 200 && isFileList(answer.body.toString('utf8'))) report({ rule: 'directory-listing', url, certainty: 'confirmed', note: `The page ${from} links to it` });
        if (/^(400|403|404|405|501)$/.test(answer.status)) answer = await site.visitor.visit(url, { maxBytes: 1000 });
        if (/^(404|410|5\d\d)$/.test(answer.status) && !answer.leadsTo) {
          const words = textOf(el.node).replace(/\s+/g, ' ').trim().slice(0, 40);
          report({ rule: 'broken-link', url: from, line: el.line, certainty: 'confirmed', note: `${words ? `"${words}" leads to ` : ''}${url.slice(0, 120)} (answer ${answer.status})`, element: snippet(el) });
        }
      } catch (err) {
        if (err.name === 'AbortError') throw err;
      }
      await progress(++done / list.length);
    };
    for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(check));
  },
};
