// Pictures that do not exist, links that only open a social network, and versions that are meant for developers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';
import { cases } from './pairs.js';

const react = { react: '^19.0.0', vite: '^8.0.0' };

async function pictures(code, assets, { pkg = react, path = 'src/Shop.jsx' } = {}) {
  const project = makeProject({ [path]: code }, { pkg: { dependencies: pkg }, assets: assets.map((p) => ({ path: p, size: 1000, kind: 'image' })) });
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  return hits.filter((h) => /^(?:missing-image|wrong-case-import)$/.test(h.rule)).map((h) => `${h.rule} ${h.certainty} ${h.line} ${h.note}`);
}
const shop = (address) => `export default function Shop() {\n  return <img alt="Tea" src="${address}" />;\n}\n`;

test('a picture that the code names, but that is not there', async () => {
  assert.deepEqual(await pictures(shop('/images/tea.png'), ['public/images/cup.png']), ['missing-image likely 2 "/images/tea.png" is not in the project']);
  assert.deepEqual(await pictures(shop('/images/Tea.png'), ['public/images/tea.png']), ['wrong-case-import likely 2 It says "/images/Tea.png", but the file is "tea.png"']);
  assert.deepEqual(await pictures("export const teas = [\n  { name: 'Green tea', image: '/images/green.png' },\n  { name: 'Black tea', image: '/images/black.png' },\n];\n", ['public/images/black.png']), ['missing-image potential 2 "/images/green.png" is not in the project']);
});

test('a picture beside the code, which visitors never get', async () => {
  const [found, ...others] = await pictures(shop('./assets/tea.png'), ['src/assets/tea.png']);
  assert.match(found, /^missing-image likely 2 "\.\/assets\/tea\.png" is the way through the folders of the code\./);
  assert.deepEqual(others, []);
  // Without a build tool, the folders are the same for visitors.
  assert.deepEqual(await pictures("document.querySelector('#tea').src = 'images/tea.png';\n", ['images/tea.png'], { pkg: {}, path: 'app.js' }), []);
});

test('pictures that are fine, or that cannot be judged', async () => {
  for (const [code, assets, options] of [
    [shop('/images/tea.png'), ['public/images/tea.png']],
    [shop('images/tea.png?v=2'), ['public/images/tea.png']],
    [shop('/images/green%20tea.png'), ['public/images/green tea.png']],
    [shop('https://cdn.example/tea.png'), ['public/cup.png']],
    [shop('/logo.png'), ['server/files/logo.png']], // Another part of the app may hand it out.
    [shop('/images/tea.png'), []], // No picture at all: they were left out on purpose.
    ["import tea from './assets/tea.png';\nexport default () => <img alt=\"Tea\" src={tea} />;\n", ['src/assets/tea.png']],
    ["export const name = 'tea.png';\nsave('report.png');\n", ['public/cup.png']],
    [`export default ({ id }) => <img alt="Tea" src={\`/images/\${id}.png\`} />;\n`, ['public/cup.png']],
  ]) assert.deepEqual(await pictures(code, assets, options), [], code);
});

const page = (body, head = '') => `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Corner shop</title>${head}</head>\n<body>\n<main><h1>Tea and more</h1>\n${body}\n</main>\n</body></html>\n`;

cases([
  {
    rule: 'network-start-page', about: 'links to social networks in pages',
    fine: [
      { 'index.html': page('<footer><a href="https://www.facebook.com/corner.shop" aria-label="Facebook"><i class="fab fa-facebook"></i></a><a href="https://www.instagram.com/corner.shop/">Instagram</a></footer>') },
      { 'index.html': page('<p>People can sign in with their account at <a href="https://www.facebook.com/">Facebook</a> or with an email address and a password.</p>') },
      { 'index.html': page('<a href="https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fshop.example">Share on Facebook</a><a href="https://twitter.com/intent/tweet?text=Tea">Twitter</a><a href="https://wa.me/?text=Tea">WhatsApp</a>') },
      { 'index.html': page('<footer><a href="https://github.com/">GitHub</a></footer>') }, // Its start page can be meant.
    ],
    flawed: [
      { 'index.html': page('<footer><a href="https://www.facebook.com/" aria-label="Facebook"><i class="fab fa-facebook"></i></a></footer>') },
      { 'index.html': page('<footer><ul><li><a href="https://instagram.com">Instagram</a></li><li><a href="https://www.linkedin.com/in/">LinkedIn</a></li></ul></footer>') },
      { 'index.html': page('<div class="social"><a href="http://twitter.com/?lang=en"><img src="data:image/png;base64,AAAA" alt="Twitter"></a></div>') },
    ],
  },
  {
    rule: 'network-start-page', about: 'links to social networks in React', pkg: react,
    fine: [
      { 'src/Footer.jsx': 'export default () => <footer><a href="https://facebook.com/corner.shop"><FaFacebook /></a></footer>;\n' },
      { 'src/Footer.jsx': 'export default () => <p>We are open source, have a look at <a href="https://github.com">GitHub</a>.</p>;\n' },
      { 'src/config.js': "export const settings = { url: 'https://facebook.com' };\n" },
    ],
    flawed: [
      { 'src/Footer.jsx': 'export default () => <footer><a href="https://facebook.com" target="_blank" rel="noreferrer"><FaFacebook /></a></footer>;\n' },
      { 'src/Footer.jsx': "const social = [\n  { icon: <FaInstagram />, href: 'https://instagram.com/' },\n  { icon: <FaGithub />, href: 'https://github.com/' },\n];\nexport default () => <footer>{social.map((s) => <a key={s.href} href={s.href}>{s.icon}</a>)}</footer>;\n" },
    ],
  },
  {
    rule: 'development-build', about: 'libraries and servers for developers',
    fine: [
      { 'index.html': page('', '<script src="https://unpkg.com/react@18.3.1/umd/react.production.min.js"></script><script src="https://unpkg.com/vue@3.5.0/dist/vue.global.prod.js"></script>') },
      { 'index.html': page('', '<script src="https://cdn.jsdelivr.net/npm/vue@2.7.16/dist/vue.min.js"></script><script src="/js/vue.js-plugins.js"></script><script src="/assets/index-1a.js" type="module"></script>') },
    ],
    flawed: [
      { 'index.html': page('', '<script src="https://unpkg.com/react@18.3.1/umd/react.development.js"></script>') },
      { 'index.html': page('', '<script src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.development.js"></script>') },
      { 'index.html': page('', '<script src="https://unpkg.com/vue@3"></script>') },
      { 'index.html': page('', '<script src="https://cdn.jsdelivr.net/npm/vue@2.7.16/dist/vue.js"></script>') },
      { 'index.html': page('', '<script type="module" src="/@vite/client"></script>') },
      { 'index.html': page('', '<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>') },
    ],
  },
]);
