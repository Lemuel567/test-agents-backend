import assert from 'node:assert/strict';
import { test } from 'node:test';
import pages from '../src/checks/web/pages.js';
import { RULES } from '../src/rules/index.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const page = (body, head = '') => `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Corner shop in Accra</title>\n<meta name="description" content="Fresh food, delivered.">\n<meta property="og:title" content="Corner shop">\n<link rel="icon" href="data:,">\n${head}</head>\n<body>\n<h1>Corner shop</h1>\n${body}\n</body>\n</html>\n`;
const runAll = (files, options) => runCheck(pages, makeProject(files, { pkg: null, ...options }));
// These samples are only bits of pages. What is unfinished in a page has its own tests in unfinished.test.js.
const run = async (files, options) => (await runAll(files, options)).filter((h) => RULES[h.rule].field !== 'completeness');

test('a well-made page is quiet', async () => {
  const html = page('<img src="data:," alt="A loaf"><form action="https://find.example/"><label for="q">Search</label><input id="q" name="q"><button>Go</button></form><a href="#top">Top</a><button aria-label="Back" onclick="history.back()"><i class="x"></i></button><h2>Bread</h2><h3>Rye</h3><p>We bake it every morning before the sun is up.</p>', '<script src="data:," defer></script>\n');
  assert.deepEqual(await runAll({ 'index.html': html }), []);
});

const FLAWS = [
  ['image-no-alt', '<img src="data:,">'],
  ['input-no-label', '<input type="text" placeholder="Name">'],
  ['control-no-name', '<button><i class="fa fa-trash"></i></button>'],
  ['control-no-name', '<a href="https://x.example"><img src="data:," alt=""></a>'],
  ['click-no-keyboard', '<div onclick="open()">Open</div>'],
  ['fake-link', '<a href="javascript:void(0)" onclick="print()">Print</a>'],
  ['tab-order', '<button tabindex="3">Go</button>'],
  ['media-access', '<video src="data:," autoplay></video>'],
  ['frame-no-title', '<iframe src="https://x.example"></iframe>'],
  ['aria-misuse', '<div aria-labeledby="x">Hi</div>'],
  ['aria-misuse', '<div role="buton">Hi</div>'],
  ['heading-order', '<h2>A</h2><h4>B</h4>'],
  ['duplicate-id', '<p id="a">1</p><p id="a">2</p>'],
  ['password-in-address', '<form method="get" action="/login"><label>P <input type="password" autocomplete="current-password"></label></form>'],
  ['password-in-address', '<form action="/login"><label>P <input type="password" autocomplete="current-password"></label></form>'],
  ['password-over-http', '<form method="post" action="http://shop.example/login"><label>P <input type="password" autocomplete="current-password"></label></form>'],
  ['site-mixed-content', '<img alt="x" src="http://shop.example/a.png">'],
  ['script-no-integrity', '<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.min.js"></script>'],
  ['broken-link', '<a href="about.html">About</a>'],
  ['missing-image', '<img alt="x" src="images/logo.png">'],
  ['broken-import', '<script src="app.js"></script>'],
];
for (const [rule, body] of FLAWS) {
  test(`${rule}: ${body.slice(0, 60)}`, async () => assert.deepEqual(rulesOf(await run({ 'index.html': page(body) })), [rule]));
}

test('missing parts of the head', async () => {
  const html = '<html><head><title>Document</title></head><body><p>Hi</p></body></html>';
  assert.deepEqual(rulesOf(await run({ 'index.html': html })), ['no-description', 'no-icon', 'no-link-preview', 'no-page-language', 'no-page-title', 'no-viewport']);
  assert.deepEqual(rulesOf(await run({ 'index.html': page('', '<meta name="robots" content="noindex">').replace('initial-scale=1', 'initial-scale=1, maximum-scale=1') })), ['hidden-from-search', 'zoom-disabled']);
});

test('files that Flutter makes when it builds are not missing', async () => {
  const page = (script) => `<!DOCTYPE html><html lang="en"><head><title>Shop</title></head><body><script src="${script}" async></script></body></html>`;
  assert.deepEqual(rulesOf(await run({ 'web/index.html': page('flutter_bootstrap.js') })).filter((r) => /viewport|import/.test(r)), []);
  assert.deepEqual(rulesOf(await run({ 'web/index.html': page('shop.js') })).filter((r) => /viewport|import/.test(r)), ['broken-import', 'no-viewport']);
});

test('template code does not hide or cause problems', async () => {
  assert.deepEqual(await run({ 'a.ejs': '<% if (user) { %>\n<img src="<%= user.photo %>" alt="<%= user.name %>">\n<button><%= label %></button>\n<%- include("footer") %>\n<% } %>' }), []);
  assert.deepEqual((await run({ 'a.ejs': '<p><%- comment.text %></p>\n<img src="<%= x %>">' })).map((h) => `${h.rule}:${h.line}`), ['html-from-variable:1', 'image-no-alt:2']);
  assert.deepEqual(rulesOf(await run({ 'a.php': '<?php $a = 1; ?>\n<input name="q">\n<button><?= $label ?></button>' })), ['input-no-label']);
});

test('values in braces, as Svelte and Astro write them', async () => {
  const fine = [
    '<button onclick={() => close()} aria-label="Close"><svg /></button>',
    '<button type="button" onclick={() => (count > 3 ? close("all") : next())} aria-label={label ?? "Close"}><svg /></button>',
    "<div role={tone === 'error' ? 'alert' : 'status'}>{text}</div>",
    "<svg aria-label={label} role={label ? 'img' : undefined} viewBox=\"0 0 9 9\" />",
    '<img src={photo.url} onload={() => (isLoaded = true)} alt={photo.title} />',
    '<input id="q" class="a {isOpen ? "b" : "c"}" aria-label="Search" />',
    '<p style="--size={size}">{a > b ? "more" : "less"}</p>',
  ];
  for (const name of ['A.svelte', 'A.astro']) {
    for (const code of fine) assert.deepEqual(await run({ [name]: code }), [], code);
    assert.deepEqual((await run({ [name]: '<button onclick={() => close()}><svg /></button>\n<img\n  src={photo.url}\n  onload={() => {\n    isLoaded = true;\n  }} />\n<div role="buton">Hi</div>' })).map((h) => `${h.rule}:${h.line}`), ['control-no-name:1', 'image-no-alt:2', 'aria-misuse:7']);
  }
});

test('Vue templates', async () => {
  assert.deepEqual((await run({ 'A.vue': '<script setup>\nconst a = "<img>";\n</script>\n<template>\n  <img :src="a" :alt="b">\n  <img :src="a">\n  <div @click="go">Go</div>\n  <p v-html="text"></p>\n</template>' })).map((h) => `${h.rule}:${h.line}`).sort(), ['click-no-keyboard:7', 'html-from-variable:8', 'image-no-alt:6']);
});

test('focus styles that were removed', async () => {
  assert.deepEqual((await run({ 'a.css': 'a { color: red; }\nbutton:focus { outline: none; }\n' })).map((h) => `${h.rule}:${h.line}`), ['focus-hidden:2']);
  assert.deepEqual(await run({ 'a.css': 'button:focus { outline: none; box-shadow: 0 0 0 3px blue; }\n' }), []);
  assert.deepEqual(await run({ 'a.css': 'button:focus { outline: none; }\nbutton:focus-visible { outline: 2px solid blue; }\n' }), []);
  assert.deepEqual(rulesOf(await run({ 'a.jsx': 'export const A = () => <input aria-label="a" className="p-2 outline-none" />;' })), ['focus-hidden']);
  assert.deepEqual(await run({ 'a.jsx': 'export const A = () => <input aria-label="a" className="outline-none focus:ring-2" />;' }), []);
});

test('trackers need a consent question, sign-up forms need a privacy page', async () => {
  const tracker = "<script>gtag('config', 'G-AB12CD34EF')</script>";
  assert.deepEqual(rulesOf(await run({ 'index.html': page(tracker) })), ['trackers']);
  assert.deepEqual(await run({ 'index.html': page(`${tracker}<div class="cookie-banner"></div>`) }), []);
  const form = '<form method="post"><h2>Sign up</h2><label>Mail <input type="email" autocomplete="email"></label></form>';
  assert.deepEqual(rulesOf(await run({ 'index.html': page(form) })), ['no-privacy-page']);
  assert.deepEqual(await run({ 'index.html': page(`${form}<a href="privacy.html">Privacy policy</a>`), 'privacy.html': page('') }), []);
});

// How each template language shows text without cleaning it: [file, flawed, fine]
const RAW = [
  ['a.ejs', '<%- comment.text %>', '<%= comment.text %><%- include("top") %>'],
  ['a.hbs', '{{{comment.text}}}', '{{comment.text}}{{{body}}}'],
  ['a.njk', '{{ comment.text | safe }}', '{{ comment.text }}'],
  ['a.html', '{{ comment.text|linebreaks|safe }}', '{{ price|floatformat:2|safe }}{{ note|escape|linebreaks|safe }}'],
  ['b.html', "{{ _('Hello <b>%s</b>')|format(user.name)|safe }}", "{{ _('Set to <b>0</b> (off)')|safe }}{{ gettext('Kept for <b>%(days)s</b> days', days=policy.days)|safe }}"],
  ['a.twig', '{{ comment.text|raw }}', '{{ comment.text|e|raw }}'],
  ['a.blade.php', '{!! $comment->text !!}', '{{ $comment->text }}{!! csrf_field() !!}'],
  ['a.svelte', '<p>{@html comment.text}</p>', '<p>{comment.text}</p>'],
  ['a.vue', '<template><p v-html="comment.text"></p></template>', '<template><p>{{ comment.text }}</p></template>'],
  ['a.pug', 'p!= comment.text', 'p= comment.text'],
  ['a.cshtml', '<p>@Html.Raw(Model.Comment.Text(1))</p>', '<p>@Model.Comment.Text(1)</p>'],
  ['a.html.erb', '<p><%= raw(comment.text) %></p>', '<p><%= comment.text %></p>'],
  ['a.erb', '<p><%= comment.text.html_safe %></p>', '<p><%= comment.to_json.html_safe %></p>'],
  ['a.erb', '<p><%== comment.text %></p>', '<p><%= comment.text %></p>'],
  ['a.html', '<p th:utext="${comment.text}"></p>', '<p th:text="${comment.text}"></p>'],
  ['a.html', '<p>[(${comment.text})]</p>', '<p>[[${comment.text}]]</p>'],
  ['a.ftl', '<p>${comment.text}</p>', '<p>${comment.text?html} ${comment.id}</p>'],
  ['a.ftl', '<p>${comment.title}</p>', '<h1>${msg("welcomeTitle")}</h1>'],
  ['login.ftl', '<p>${user.name}</p>', '<@layout.registrationLayout; section><p>${user.name}</p></@layout.registrationLayout>'],
  ['a.ftl', '<p>${(comment.text)!"none"}</p>', '<#ftl output_format="HTML">\n<p>${comment.text}</p>'],
  ['a.html', '<p ng-bind-html="comment.text"></p>', '<p ng-bind="comment.text"></p>'],
  ['a.jsp', '<p><%= comment.getText() %></p>', '<p><%= comment.getCount() %></p>'],
  ['a.aspx', '<p><%# Eval("Comment") %></p>', '<p><%#: Eval("Comment") %></p>'],
];
for (const [file, flawed, fine] of RAW) {
  test(`text shown without cleaning in ${file}: ${flawed}`, async () => {
    const found = async (body) => (await run({ [file]: `${body}\n` })).filter((h) => h.rule === 'html-from-variable');
    assert.equal((await found(flawed)).length, 1);
    assert.deepEqual(await found(fine), []);
  });
}

test('elements inside elements without end', async () => {
  const hits = await run({ 'index.html': page(`<img src="data:,">${'<b>'.repeat(50_000)}`) });
  assert.ok(rulesOf(hits).includes('image-no-alt'));
});

test('a page inside a phone app needs no description or icon, but still has to be easy to use', async () => {
  const bare = '<!doctype html><html><head><title>About this app</title><meta name="viewport" content="width=device-width"></head><body><img src="a.png"></body></html>';
  const project = '/* Begin */ about.html in Resources; /* End */';
  const inside = rulesOf(await run({ 'Shop/Shop/Resources/about.html': bare, 'Shop/Shop.xcodeproj/project.pbxproj': project }));
  assert.ok(!inside.includes('no-description') && !inside.includes('no-icon') && inside.includes('image-no-alt') && inside.includes('no-page-language'));
  assert.ok(!rulesOf(await run({ 'app/src/main/assets/help.html': bare })).includes('no-description'));
  assert.ok(rulesOf(await run({ 'site/about.html': bare, 'Shop/Shop.xcodeproj/project.pbxproj': project })).includes('no-description'));
});
