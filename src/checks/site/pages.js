// The HTML of the live pages, with the same rules as for pages in the code.
import { examineParts, whyEmpty, wiringOf } from '../unfinished/pages.js';
import { examineContents } from '../web/contents.js';
import { examinePage, parsePage, phonePages, snippet, textOf } from '../web/examine.js';
import { linksIn } from '../../engine/site.js';
import { checkCookies } from './headers.js';
import { isFileList } from './links.js';
import { isShell } from '../web/shell.js';
import { oncePerSite } from './once.js';

const TRACKERS = [
  [/google-analytics\.com|googletagmanager\.com\/(gtag|gtm)/, 'Google Analytics'], [/connect\.facebook\.net/, 'Meta (Facebook) Pixel'], [/static\.hotjar\.com/, 'Hotjar'],
  [/clarity\.ms\/tag/, 'Microsoft Clarity'], [/analytics\.tiktok\.com/, 'TikTok Pixel'], [/cdn\.segment\.com/, 'Segment'], [/cdn\.mxpnl\.com/, 'Mixpanel'], [/snap\.licdn\.com/, 'LinkedIn Insight'],
];
const CONSENT = /cookie-?(consent|banner|notice)|cookiebot|onetrust|osano|usercentrics|klaro|tarteaucitron|iubenda|termly|consent[_-]?(mode|manager|banner)|['"]consent['"]\s*,\s*['"]default/i;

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

// These only hand out files. Nothing there can take what people type into a form.
const ONLY_FILES = /(?:^|\.)(?:github\.io|gitlab\.io|surge\.sh|neocities\.org|tiiny\.site)$/i;
const handsOutFiles = (site) => ONLY_FILES.test(new URL(site.url).hostname) || /^(?:GitHub\.com|AmazonS3)$/i.test(site.start.headers.server ?? '');

// A page that stays white, although a browser has run its scripts
function isBlank(parsed) {
  const body = parsed.elements.find((e) => e.tag === 'body');
  return Boolean(body) && !textOf(body.node).trim() && !parsed.elements.some((e) => /^(?:img|svg|canvas|video|iframe|object|embed|input|button|picture|model-viewer)$/.test(e.tag));
}

export default {
  id: 'site-pages',
  surface: 'Live pages',
  fields: ['accessibility', 'web', 'completeness', 'privacy', 'security'],
  notApplicable: 'The live address does not show a web page.',
  applies: (site) => Boolean(site?.blocked || site?.start?.html),

  async run({ site, report, note, progress }) {
    if (site.pages.length < 2) await site.addPages(site.choose(linksIn(site.start.rendered ?? site.start.html, site.start.url)));
    await progress(0.7);
    const [icon, robots] = await Promise.all(['/favicon.ico', '/robots.txt'].map((path) => site.visitor.visit(new URL(path, site.url), { maxBytes: 100_000 }).catch(() => null)));
    const hasIconFile = icon?.status === 200 && /image|octet/i.test(icon.headers['content-type'] ?? 'image');
    const rules = robots?.status === 200 && /text\/plain/i.test(robots.headers['content-type'] ?? '') ? robots.body.toString('utf8') : '';
    if (hidesEverything(rules)) report({ rule: 'hidden-from-search', url: new URL('/robots.txt', site.url).href, certainty: 'confirmed', note: 'robots.txt tells every search engine to stay away' });

    const once = oncePerSite(report);
    const onPhones = phonePages(once.report);
    const code = site.outside?.project ?? null;
    const titles = new Map();
    let empty = 0;
    let privacy = false;
    let signUp = null;
    for (const page of site.pages) {
      const html = page.rendered ?? page.html;
      const isEmpty = !page.rendered && isShell(page.html);
      if (isEmpty) empty++;
      const parsed = parsePage(html);
      if (!parsed.isFull) continue;
      const hit = (rule, where, certainty, text, secrets) => {
        const el = typeof where === 'object' ? where : null;
        onPhones.report({ rule, url: page.url, line: el?.line ?? 1, certainty, note: text, secrets, element: el?.tag && !/^(html|head|body)$/.test(el.tag) ? snippet(el) : undefined });
      };
      // Previews in chat apps are made from the page as it was sent, before any script runs.
      const sent = parsePage(page.html).elements;
      const hasPreview = sent.some((e) => e.tag === 'meta' && /^(og:title|og:image|twitter:card)$/i.test(e.attrs.property ?? e.attrs.name ?? ''));
      const file = code?.byPath.get(code.byUrl.get(page.url));
      const parts = file ? examineParts(parsed, hit, { file, project: code, wiring: wiringOf(file, code), hasServer: !handsOutFiles(site), isLive: true }) : null;
      examinePage(parsed, (rule, ...rest) => rule !== 'no-link-preview' && hit(rule, ...rest), { isLive: true, isSpa: isEmpty, hasIconFile, path: new URL(page.url).pathname, isDeadLink: parts?.isDeadLink });
      if (!isEmpty) examineContents(parsed, hit, { usesScripts: !page.rendered && parsed.elements.some((e) => e.tag === 'script') });
      const why = page.rendered ? (isBlank(parsed) ? 'It stays blank, even after its scripts have run' : null) : isEmpty || isFileList(page.html) ? null : whyEmpty(page.html, parsed);
      if (why) hit('empty-page', 1, 'confirmed', why);
      const title = textOf(parsed.elements.find((e) => e.tag === 'title')?.node ?? { childNodes: [] }).replace(/\s+/g, ' ').trim();
      if (title && !isEmpty) (titles.get(title) ?? titles.set(title, []).get(title)).push(page.url);
      onPhones.count(parsed);
      if (!hasPreview) hit('no-link-preview', 1, 'confirmed');
      privacy ||= /privacy|datenschutz|confidentialit/i.test(html);
      if (/<input[^<>]+type=["']?(email|tel|password)/i.test(html)) signUp ??= page.url;
    }
    onPhones.finish();
    for (const [title, urls] of titles) if (urls.length > 2) once.report({ rule: 'same-title', url: urls[1], line: 1, certainty: 'confirmed', note: `${urls.length} pages have the same title: "${title.slice(0, 80)}"` });
    once.finish();
    if (signUp && !privacy) report({ rule: 'no-privacy-page', url: signUp, certainty: 'likely' });
    const all = site.pages.map((p) => p.rendered ?? p.html).join('\n');
    if (!CONSENT.test(all)) for (const [pattern, name] of TRACKERS) if (pattern.test(all)) report({ rule: 'trackers', url: site.url, line: 1, certainty: 'likely', note: name });
    checkCookies(site, report);
    const hasRead = code?.files.some((f) => f.isBuilt || !f.url);
    const asksToSignIn = /<input[^<>]+type=\W{0,3}password/i;
    if (asksToSignIn.test(all) || code?.ask('has a sign-in', (text) => asksToSignIn.test(text))) {
      note(hasRead ? 'The site has pages behind a sign-in. SENTINEL never signs in, so it only read their code in the scripts.'
        : 'The site has a sign-in. SENTINEL never signs in, so it did not see the pages behind it. Hand in the code to have them checked as well.', { incomplete: !hasRead });
    }
    if (empty) {
      note(hasRead ? 'The site builds its pages with JavaScript. SENTINEL read them in the scripts and did not see them in a browser, so it cannot say how they look on a phone or how fast they show up.'
        : 'The site builds its pages with JavaScript. Without a browser, SENTINEL only saw empty pages, so little could be said about them.', { incomplete: true });
    }
  },
};
