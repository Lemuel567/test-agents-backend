// How quickly the server answers, and how well its files are packed. One visitor at a time, never a load test.
import { parsePage } from '../web/examine.js';
import { isSameSite } from '../../engine/net.js';

const MOST_FILES = 30;
const MB = 1_000_000;
const size = (n) => (n >= MB ? `${(n / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);
const IS_TEXT = /text\/|javascript|json|xml|svg|font\/(ttf|otf)/i;

function filesIn(page) {
  const found = new Map();
  const add = (address, kind) => {
    const url = URL.parse(address?.trim() ?? '', page.url);
    if (url && /^https?:$/.test(url.protocol) && isSameSite(url, new URL(page.url))) found.set(url.href, kind);
  };
  for (const { tag, attrs } of parsePage(page.rendered ?? page.html).elements) {
    if (tag === 'script') add(attrs.src, 'script');
    else if (tag === 'link' && /stylesheet/i.test(attrs.rel ?? '')) add(attrs.href, 'style');
    else if (tag === 'img' && attrs.loading !== 'lazy') add(attrs.src, 'image');
  }
  return [...found];
}

export default {
  id: 'site-speed',
  surface: 'Speed of the live site',
  fields: ['performance'],
  notApplicable: 'The live address does not show a web page.',
  applies: (site) => Boolean(site?.blocked || site?.start?.html),

  async run({ site, report, progress }) {
    const waits = site.pages.map((p) => p.answer.wait).sort((a, b) => a - b);
    const typical = waits[Math.floor(waits.length / 2)];
    if (typical > 800) report({ rule: 'site-slow-response', url: site.url, certainty: waits.length > 2 ? 'likely' : 'potential', note: `${(typical / 1000).toFixed(1)} seconds until the first answer, seen from where SENTINEL runs` });

    const { start } = site;
    const unpacked = [];
    if (start.answer.size > 2000 && !start.answer.encoding) unpacked.push([start.url, start.answer.size]);
    let total = start.answer.size;
    const files = filesIn(start).slice(0, MOST_FILES);
    const missing = [];
    const loose = [];
    let done = 0;
    const look = async ([url, kind]) => {
      try {
        const answer = await site.visitor.visit(url, { sizeOnly: true, maxBytes: 5 * MB });
        const type = answer.headers['content-type'] ?? '';
        if (answer.status >= 400) missing.push([url, kind, answer.status]);
        else if (answer.status === 200 && !answer.leadsTo) {
          total += answer.size;
          if (!answer.encoding && IS_TEXT.test(type) && answer.size > 2000) unpacked.push([url, answer.size]);
          const cache = answer.headers['cache-control'] ?? '';
          const seconds = Number(/(?:^|[\s,])max-age=(\d+)/i.exec(cache)?.[1] ?? NaN);
          if (!site.isLocal && (/no-store/i.test(cache) || !(seconds >= 3600 || (Number.isNaN(seconds) && answer.headers.expires && Date.parse(answer.headers.expires) > Date.now() + 3_600_000)))) loose.push(url);
          if (kind === 'image' && answer.size > 500_000) report({ rule: 'large-image', url, certainty: 'confirmed', note: size(answer.size) });
        }
      } catch (err) {
        if (err.name === 'AbortError') throw err;
      }
      await progress(++done / files.length);
    };
    for (let i = 0; i < files.length; i += 4) await Promise.all(files.slice(i, i + 4).map(look));

    if (!site.isLocal) for (const [url, bytes] of unpacked) report({ rule: 'site-not-compressed', url, certainty: 'confirmed', note: size(bytes) });
    for (const url of loose) report({ rule: 'site-not-cached', url, certainty: 'confirmed' });
    // The browser check has already seen these when it ran.
    if (!site.sawInBrowser) {
      for (const [url, kind, status] of missing) if (!site.toldMissing?.has(url)) report({ rule: kind === 'image' ? 'missing-image' : 'site-failed-requests', url, certainty: 'confirmed', note: `answer ${status}` });
      if (total > 3 * MB) report({ rule: 'site-heavy-page', url: site.url, certainty: 'confirmed', note: `At least ${size(total)} in ${files.length + 1} files` });
    }
  },
};
