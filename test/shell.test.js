// Pages that a script fills in the browser: what is in them before says nothing about what visitors get to see.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isShell } from '../src/checks/web/shell.js';

const page = (inside, script = '<script type="module" src="/assets/index.js"></script>') => `<!doctype html><html lang="en"><head><title>Shop</title>${script}</head><body>${inside}</body></html>`;

test('a frame with nothing or only a placeholder in it is filled by a script', () => {
  for (const inside of [
    '<div id="root"></div>', '<app-root></app-root>', '<div id="app">Loading…</div>', '<app-root><div class="spinner"></div></app-root>',
    '<div id="root"><!-- Shown until the pages have loaded. --><div class="band"><span class="brand">SHOP</span></div><noscript><p>Please switch on JavaScript, and then open this page once more to see everything that is in our shop.</p></noscript></div>',
    '<div id="root"><style>.a { color: red }</style><svg><title>Turning circle with a very long description that nobody ever gets to read because it is gone at once</title></svg></div>',
  ]) assert.equal(isShell(page(inside)), true, inside);
});

test('a page with contents of its own is not a frame', () => {
  for (const inside of [
    '<div id="root"><h1>Shop</h1></div>', '<div id="app"><p>Bread</p></div>', '<div id="app"><a href="/bread">Bread</a></div>', '<main id="main">Hello</main>', '<div id="rooted"></div>',
    `<div id="root"><div>${'Fresh bread every morning. '.repeat(5)}</div></div>`,
  ]) assert.equal(isShell(page(inside)), false, inside);
  assert.equal(isShell(page('<div id="app">Hello</div>', '')), false); // Without a script, nothing fills it.
});
