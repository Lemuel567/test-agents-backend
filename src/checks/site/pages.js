// The HTML of the live pages, with the same rules as for pages in the code.
import { examinePage, parsePage, phonePages, snippet } from '../web/examine.js';
import { linksIn } from '../../engine/site.js';
import { checkCookies } from './headers.js';

const TRACKERS = [
  [/google-analytics\.com|googletagmanager\.com\/(gtag|gtm)/, 'Google Analytics'], [/connect\.facebook\.net/, 'Meta (Facebook) Pixel'], [/static\.hotjar\.com/, 'Hotjar'],
  [/clarity\.ms\/tag/, 'Microsoft Clarity'], [/analytics\.tiktok\.com/, 'TikTok Pixel'], [/cdn\.segment\.com/, 'Segment'], [/cdn\.mxpnl\.com/, 'Mixpanel'], [/snap\.licdn\.com/, 'LinkedIn Insight'],
];
const CONSENT = /cookie-?(consent|banner|notice)|cookiebot|onetrust|osano|usercentrics|klaro|tarteaucitron|iubenda|termly|consent[_-]?(mode|manager|banner)|['"]consent['"]\s*,\s*['"]default/i;
const isShell = (html) => /<(div|main)\s+id=["']?(root|app|__next|___gatsby|q-app|svelte)["']?[^>]*>\s*<\/(div|main)>|<app-root[^>]*>\s*<\/app-root>/i.test(html);

// Whether robots.txt keeps every search engine away from every page.
export function hidesEverything(text) {
  let agents = [];
  let inRules = false;
  const said = new Set();
  for (const line of text.split(/\r?\n/)) {
    const [key = '', ...rest] = line.replace(/#.*/, '').split(':');
    const name = key.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (name === 'user-agent') {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value);
    } else if (name === 'allow' || name === 'disallow') {
      inRules = true;
      if (agents.includes('*') && value === '/') said.add(name);
    }
  }
  return said.has('disallow') && !said.has('allow');
}

export default {
  id: 'site-pages',
  surface: 'Live pages',
  fields: ['accessibility', 'web', 'privacy', 'security'],
  notApplicable: 'The live address does not show a web page.',
  applies: (site) => Boolean(site?.blocked || site?.start?.html),

  async run({ site, report, note, progress }) {
    if (site.pages.length < 2) await site.addPages(site.choose(linksIn(site.start.rendered ?? site.start.html, site.start.url)));
    await progress(0.7);
    const [icon, robots] = await Promise.all(['/favicon.ico', '/robots.txt'].map((path) => site.visitor.visit(new URL(path, site.url), { maxBytes: 100_000 }).catch(() => null)));
    const hasIconFile = icon?.status === 200 && /image|octet/i.test(icon.headers['content-type'] ?? 'image');
    const rules = robots?.status === 200 && /text\/plain/i.test(robots.headers['content-type'] ?? '') ? robots.body.toString('utf8') : '';
    if (hidesEverything(rules)) report({ rule: 'hidden-from-search', url: new URL('/robots.txt', site.url).href, certainty: 'confirmed', note: 'robots.txt tells every search engine to stay away' });

    const onPhones = phonePages(report);
    let empty = 0;
    let privacy = false;
    let signUp = null;
    for (const page of site.pages) {
      const html = page.rendered ?? page.html;
      const isEmpty = !page.rendered && isShell(page.html);
      if (isEmpty) empty++;
      const parsed = parsePage(html);
      if (!parsed.isFull) continue;
      const hit = (rule, where, certainty, text) => {
        const el = typeof where === 'object' ? where : null;
        onPhones.report({ rule, url: page.url, line: el?.line ?? 1, certainty, note: text, element: el && !/^(html|head|body)$/.test(el.tag) ? snippet(el) : undefined });
      };
      // Previews in chat apps are made from the page as it was sent, before any script runs.
      const sent = parsePage(page.html).elements;
      const hasPreview = sent.some((e) => e.tag === 'meta' && /^(og:title|og:image|twitter:card)$/i.test(e.attrs.property ?? e.attrs.name ?? ''));
      examinePage(parsed, (rule, ...rest) => rule !== 'no-link-preview' && hit(rule, ...rest), { isLive: true, isSpa: isEmpty, hasIconFile, path: new URL(page.url).pathname });
      onPhones.count(parsed);
      if (!hasPreview) hit('no-link-preview', 1, 'confirmed');
      privacy ||= /privacy|datenschutz|confidentialit/i.test(html);
      if (/<input[^<>]+type=["']?(email|tel|password)/i.test(html)) signUp ??= page.url;
    }
    onPhones.finish();
    if (signUp && !privacy) report({ rule: 'no-privacy-page', url: signUp, certainty: 'likely' });
    const all = site.pages.map((p) => p.rendered ?? p.html).join('\n');
    if (!CONSENT.test(all)) for (const [pattern, name] of TRACKERS) if (pattern.test(all)) report({ rule: 'trackers', url: site.url, line: 1, certainty: 'likely', note: name });
    checkCookies(site, report);
    if (empty) note('The site builds its pages with JavaScript. Without a browser, SENTINEL only saw empty pages, so little could be said about them.', { incomplete: true });
  },
};
