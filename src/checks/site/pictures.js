// Pictures that the live site names, but does not have. SENTINEL only asks whether they are there, and downloads none.
import { isSameSite } from '../../engine/net.js';
import { parsePage } from '../web/examine.js';

const MOST = 80;
const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i;
const IN_STYLE = /url\(\s*(["']?)([^"')\s]+)\1\s*\)/gi;
// "/images/tea.png" in a script. What stands before it shows whether it is only the end of a longer address.
const IN_SCRIPT = /(["'`])((?:\/|(?:\.\/)?[\w-]+\/)[\w@%~.()/-]{1,200}\.(?:png|jpe?g|gif|webp|avif|svg))\1/gi;
const PUT_TOGETHER = /(?:\+|\}|concat\([^)]{0,60}|\b(?:download|import|require|test|endsWith|includes|match)\b\s*[=:(]?)\s*$/;

function inPage({ html, rendered, url }) {
  const found = [];
  const { elements } = parsePage(rendered ?? html);
  const given = elements.find((e) => e.tag === 'base' && e.attrs.href)?.attrs.href;
  const base = (given && URL.parse(given, url)) ?? new URL(url);
  const add = (address, isPicture = true) => address?.trim() && !/^\s*(?:data:|#)|[{}]/i.test(address) && (isPicture || PICTURE.test(address.split(/[?#]/)[0])) && found.push(URL.parse(address.trim(), base));
  const first = (list) => list?.split(/\s*,\s+/)[0]?.trim().split(/\s+/)[0];
  for (const { tag, attrs } of elements) {
    if (tag === 'img') [attrs.src, first(attrs.srcset), attrs['data-src']].forEach((a) => add(a));
    else if (tag === 'source') add(first(attrs.srcset), false);
    else if (tag === 'video') add(attrs.poster);
    else if (tag === 'link' && /\bicon\b/i.test(attrs.rel ?? '')) add(attrs.href);
    else if (tag === 'image') add(attrs.href ?? attrs['xlink:href']);
    for (const m of (attrs.style ?? '').matchAll(IN_STYLE)) add(m[2], false);
  }
  return found;
}

export default {
  id: 'site-pictures',
  surface: 'Pictures of the live site',
  fields: ['web'],
  notApplicable: 'The live address does not show a web page.',
  applies: (site) => Boolean(site?.blocked || site?.start?.html),

  async run({ site, report, note, progress }) {
    const start = new URL(site.url);
    const told = (site.toldMissing ??= new Set());
    const wanted = new Map(); // address → { by, certainty }
    const want = (url, by, certainty) => {
      if (!url || !/^https?:$/.test(url.protocol) || !isSameSite(url, start)) return;
      url.hash = '';
      if (!wanted.has(url.href) && !told.has(url.href)) wanted.set(url.href, { by, certainty });
    };
    const nameOf = (url) => new URL(url).pathname;
    for (const page of site.pages) if (page.html) for (const url of inPage(page)) want(url, `shown on ${nameOf(page.url)}`, 'confirmed');
    for (const file of site.outside?.project.all ?? []) {
      if (!file.url || file.isLive) continue;
      const by = `named in ${nameOf(file.url).split('/').at(-1)}`;
      if (/\.css$/i.test(nameOf(file.url))) {
        for (const m of file.text.matchAll(IN_STYLE)) if (PICTURE.test(m[2].split(/[?#]/)[0])) want(URL.parse(m[2], file.url), by, 'likely');
      } else for (const m of file.text.matchAll(IN_SCRIPT)) if (!PUT_TOGETHER.test(file.text.slice(Math.max(0, m.index - 90), m.index))) want(URL.parse(m[2], start), by, 'likely');
    }

    const list = [...wanted].slice(0, MOST);
    if (wanted.size > MOST) note(`This site names ${wanted.size} pictures. SENTINEL looked for the first ${MOST}.`);
    let done = 0;
    const isThere = ({ status, headers, leadsTo }) => Boolean(leadsTo) || (status < 400 && !/^text\/html/i.test(headers['content-type'] ?? ''));
    const look = async ([url, { by, certainty }]) => {
      try {
        let answer = await site.visitor.visit(url, { method: 'HEAD', maxBytes: 1000, isFile: true, headers: { accept: 'image/*,*/*;q=0.8' } });
        // Some servers do not know this kind of question. Those are asked in the ordinary way.
        if (!isThere(answer)) answer = await site.visitor.visit(url, { maxBytes: 1000, sizeOnly: true, isFile: true, headers: { accept: 'image/*,*/*;q=0.8' } });
        if (isThere(answer) || /^(?:401|403|429)$/.test(answer.status)) return;
        told.add(url);
        report({ rule: 'missing-image', url, certainty, note: `${answer.status < 400 ? 'A web page comes instead' : `Answer ${answer.status}`}, ${by}` });
      } catch (err) {
        if (err.name === 'AbortError') throw err;
      } finally {
        await progress(++done / list.length);
      }
    };
    for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(look));
  },
};
