// Opens the live pages in a real browser, as a computer and as a phone. It looks at them and touches nothing.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { startBrowser } from '../../engine/browser.js';
import { isSameSite } from '../../engine/net.js';
import { linksIn } from '../../engine/site.js';
import { readVersions } from './versions.js';

const MOST_PAGES = 6;
const MOST_TIME = 90_000;
const MB = 1_000_000;
const SLOW = 2500; // Milliseconds until the main content shows
const COMPUTER = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

// These are found by reading the page, so they are left out here.
const READ_ELSEWHERE = ['image-alt', 'label', 'select-name', 'button-name', 'link-name', 'html-has-lang', 'document-title', 'meta-viewport', 'frame-title', 'aria-valid-attr', 'aria-roles', 'aria-hidden-focus', 'input-image-alt'];
// Plain words for the problems that come up most.
const ISSUES = {
  'color-contrast': ['Some text is hard to read against its background', 'People with weak eyesight, or anyone outside in the sun, cannot read it.', 'Make the text darker or the background lighter. Normal text needs a contrast of at least 4.5, large text 3.'],
  'target-size': ['Some buttons or links are too small to tap', 'People with large fingers or shaking hands hit the wrong one.', 'Make each one at least 24 by 24 pixels, or leave more space around it.'],
  'link-in-text-block': ['Links in the text can only be told apart by their color', 'People who cannot see the color difference will not find them.', 'Underline links inside text.'],
  'scrollable-region-focusable': ['A scrolling area cannot be reached with the keyboard', 'People who do not use a mouse cannot read what is further down.', 'Add tabindex="0" to the scrolling element.'],
  'nested-interactive': ['Buttons or links are placed inside each other', 'Screen readers and keyboards cannot reach the inner one.', 'Put them next to each other instead.'],
  list: ['Lists are not built as real lists', 'Screen readers cannot say how many items there are.', 'Put only li elements directly inside ul and ol.'],
  listitem: ['Lists are not built as real lists', 'Screen readers cannot say how many items there are.', 'Put each li inside a ul or ol.'],
  'svg-img-alt': ['Some drawings have no description', 'Screen readers skip them or read out nonsense.', 'Add a title inside the svg, or aria-label on it.'],
  'video-caption': ['Videos have no captions', 'Deaf people cannot follow them.', 'Add a track element with captions.'],
  'aria-required-attr': ['Hidden labels for screen readers are incomplete', 'Screen readers say something wrong, or nothing at all.', 'Use the normal HTML element where one exists, such as button or input.'],
};
const TRACKING_COOKIE = /^(_ga|_gid|_gat|_fbp|_fbc|_hj|_clck|_clsk|_tt_|_ttp|_pin_|IDE$|MUID$|ajs_|mp_|_uet|li_sugr)/;

export default {
  id: 'site-browser',
  surface: 'Live pages in a real browser',
  fields: ['reliability', 'performance', 'accessibility', 'web', 'privacy'],
  notApplicable: 'The live address does not show a web page.',
  applies: (site) => Boolean(site?.blocked || site?.start?.html),

  async run({ site, report, note, progress, signal, allowLocal = false }) {
    const started = await startBrowser({ allowLocal });
    if (!started.browser) throw new Error(`${started.why}, so the pages could not be opened like a visitor would.`);
    const stop = () => started.close();
    signal?.addEventListener('abort', stop, { once: true });
    const until = Date.now() + MOST_TIME;
    try {
      const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
      // Every visitor starts without anything stored.
      const newVisitor = async (screen) => {
        const c = await started.browser.newContext({ ...screen, serviceWorkers: 'block', acceptDownloads: false, locale: 'en-US' });
        await c.addInitScript(() => delete window.RTCPeerConnection);
        return c;
      };
      const context = await newVisitor(COMPUTER);
      const phone = await newVisitor(PHONE);
      // A busy computer can make any page look slow once. So a slow page gets a second chance, and the better time counts.
      const timeAgain = async (visit, page) => {
        if (!(visit?.speed?.paint > SLOW) || Date.now() > until) return;
        const other = await newVisitor(COMPUTER);
        const again = await look(other, page, site);
        if (again?.speed?.paint) visit.speed.paint = Math.min(visit.speed.paint, again.speed.paint);
        await other.close().catch(() => {});
      };

      const first = await look(context, site.start, site);
      if (!first) throw new Error('The browser could not be reached by the page in time, so the pages could not be opened like a visitor would.');
      await timeAgain(first, site.start);
      site.sawInBrowser = true;
      reportVisit(first, site.start, site, report);
      const cookies = (await context.cookies()).map((c) => c.name).filter((n) => TRACKING_COOKIE.test(n));
      if (cookies.length) report({ rule: 'trackers', url: site.url, line: 1, certainty: 'confirmed', note: `Set before the visitor agreed to anything: ${cookies.slice(0, 5).join(', ')}` });
      await site.addPages(site.choose(linksIn(site.start.rendered, site.start.url)));

      // Pages of an app that is built in the browser all look the same from outside, so each one is opened.
      const pages = site.pages.slice(0, MOST_PAGES);
      for (const [i, page] of pages.entries()) {
        signal?.throwIfAborted();
        if (Date.now() > until) {
          note(`Only ${i} of ${pages.length} pages were opened in the browser, because the site is slow.`);
          break;
        }
        const visit = i === 0 ? first : await look(context, page, site);
        if (i > 0) await timeAgain(visit, page);
        if (visit && i > 0) reportVisit(visit, page, site, report);
        if (visit) await checkAccess(visit.tab, axe, page, report);
        await visit?.tab.close().catch(() => {});
        const small = await look(phone, page, site, { isPhone: true });
        if (small) await checkPhone(small.tab, page, site, report);
        await small?.tab.close().catch(() => {});
        await progress((i + 1) / pages.length);
      }
    } finally {
      signal?.removeEventListener('abort', stop);
      await started.close();
    }
  },
};

async function look(context, page, site, { isPhone = false } = {}) {
  const tab = await context.newPage();
  const visit = { tab, errors: [], failed: [], bytes: 0, files: 0 };
  const isOwn = (url) => {
    const parsed = URL.parse(url);
    return parsed && /^https?:$/.test(parsed.protocol) && isSameSite(parsed, new URL(site.url));
  };
  tab.on('dialog', (d) => d.dismiss().catch(() => {}));
  if (!isPhone) {
    tab.on('pageerror', (e) => visit.errors.push(String(e?.message ?? e)));
    tab.on('console', (m) => {
      if (m.type() === 'error' && !/^Failed to load resource|net::ERR_|has been blocked by CORS|Content Security Policy/i.test(m.text())) visit.errors.push(m.text());
      else if (m.type() === 'error' && /Content Security Policy/i.test(m.text()) && !/frame-ancestors|report-only/i.test(m.text())) visit.errors.push(m.text());
    });
    tab.on('response', (r) => r.status() >= 400 && isOwn(r.url()) && r.request().resourceType() !== 'document' && visit.failed.push([r.url(), r.request().resourceType(), `answer ${r.status()}`]));
    tab.on('requestfailed', (r) => isOwn(r.url()) && !/ERR_ABORTED/.test(r.failure()?.errorText ?? '') && visit.failed.push([r.url(), r.resourceType(), 'no answer']));
    const cdp = await context.newCDPSession(tab);
    await cdp.send('Network.enable');
    cdp.on('Network.loadingFinished', (e) => {
      visit.bytes += e.encodedDataLength;
      visit.files++;
    });
  }
  try {
    await tab.goto(page.url, { waitUntil: 'load', timeout: 25_000 });
    await tab.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => { /* Some pages never become quiet. They are checked as they are. */ });
    if (!isSameSite(new URL(tab.url()), new URL(site.url))) throw new Error('The page left the site');
    if (page === site.start) site.pictures[isPhone ? 'phone' : 'computer'] = (await tab.screenshot({ type: 'jpeg', quality: 60, scale: 'css', timeout: 8_000 }).catch(() => null))?.toString('base64') ?? null;
    if (!isPhone) {
      page.rendered = await tab.content();
      page.libraries = await tab.evaluate(readVersions).catch(() => ({}));
      visit.speed = await tab.evaluate(() => new Promise((resolve) => {
        const seen = { paint: 0, shift: 0 };
        const watch = (type, use) => {
          try {
            new PerformanceObserver((l) => l.getEntries().forEach(use)).observe({ type, buffered: true });
          } catch { /* This browser does not measure it. */ }
        };
        watch('largest-contentful-paint', (e) => (seen.paint = e.startTime));
        watch('layout-shift', (e) => (seen.shift += e.hadRecentInput ? 0 : e.value));
        setTimeout(() => resolve(seen), 250);
      }));
    }
    return visit;
  } catch {
    await tab.close().catch(() => {});
    return null;
  }
}

function reportVisit(visit, page, site, report) {
  const at = { url: page.url, line: 1 };
  for (const text of new Set(visit.errors.map((e) => e.replace(/\s+/g, ' ').trim().slice(0, 160)))) report({ rule: 'site-page-errors', ...at, line: undefined, certainty: 'confirmed', note: text });
  for (const [url, kind, answer] of visit.failed.slice(0, 20)) {
    if (/\/favicon\.ico$/.test(url)) continue;
    if (kind === 'image') (site.toldMissing ??= new Set()).add(url.split('#')[0]);
    report({ rule: kind === 'image' ? 'missing-image' : 'site-failed-requests', url, certainty: 'confirmed', note: `${answer}, needed by ${new URL(page.url).pathname}` });
  }
  if (visit.bytes > 3 * MB) report({ rule: 'site-heavy-page', ...at, certainty: 'confirmed', note: `${(visit.bytes / MB).toFixed(1)} MB in ${visit.files} files` });
  if (visit.speed?.paint > SLOW) report({ rule: 'site-slow-paint', ...at, certainty: 'likely', note: `${(visit.speed.paint / 1000).toFixed(1)} seconds, on a computer with a fast connection` });
  if (visit.speed?.shift > 0.1) report({ rule: 'site-layout-shift', ...at, certainty: 'likely', note: `Shift score ${visit.speed.shift.toFixed(2)}. It should be below 0.1` });
}

async function checkAccess(tab, axe, page, report) {
  let result;
  try {
    await tab.evaluate(axe);
    result = await tab.evaluate((skip) => window.axe.run(document, {
      resultTypes: ['violations'], runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      rules: Object.fromEntries(skip.map((id) => [id, { enabled: false }])),
    }).then((r) => r.violations.map((v) => ({
      id: v.id, impact: v.impact, help: v.help, url: v.helpUrl, total: v.nodes.length,
      nodes: v.nodes.slice(0, 20).map((n) => ({ html: n.html.slice(0, 160), target: String(n.target?.[0] ?? '').slice(0, 120), data: v.id === 'color-contrast' ? n.any?.[0]?.data ?? null : null })),
    }))), READ_ELSEWHERE);
  } catch {
    return; // The page moved on or does not allow it.
  }
  for (const v of result) {
    const [title, why, fix] = ISSUES[v.id] ?? [v.help.replace(/\bmust\b/, 'should'), null, null];
    for (const n of v.nodes) {
      report({
        rule: 'accessibility-issue', group: v.id, url: page.url, certainty: 'confirmed', title, severity: /critical|serious/.test(v.impact) ? 'medium' : 'low', cvss: null,
        ...(why && { why, fix }), links: [{ title: `How to fix: ${v.help}`, url: v.url }], element: n.html,
        note: n.data?.contrastRatio ? `The contrast is ${n.data.contrastRatio}, it should be at least ${n.data.expectedContrastRatio?.replace(':1', '')}` : n.target,
      });
    }
  }
}

async function checkPhone(tab, page, site, report) {
  const found = await tab.evaluate(() => {
    if (!document.querySelector('meta[name=viewport]')) return null;
    const width = document.documentElement.clientWidth;
    const extra = Math.round(document.documentElement.scrollWidth - width);
    if (extra <= 8) return null;
    const scrolls = (el) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true;
      return false;
    };
    const wide = [...document.body.querySelectorAll('*')].find((el) => el.getBoundingClientRect().right > width + 8 && el.getBoundingClientRect().width > 0 && !scrolls(el));
    return { extra, html: wide ? wide.cloneNode(false).outerHTML.slice(0, 160) : null };
  }).catch(() => null);
  if (found) report({ rule: 'mobile-overflow', url: page.url, line: 1, certainty: 'confirmed', note: `${found.extra} pixels too wide on a phone`, element: found.html ?? undefined });
}
