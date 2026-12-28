// Packed scripts that are made readable again, written the way the common build tools write them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunksIn } from '../src/engine/chunks.js';
import { readable } from '../src/engine/readable/index.js';
import { nameOf, packagesIn, sourcesIn } from '../src/engine/source-map.js';

const flat = (text) => (readable(text)?.text ?? '').replace(/\s+/g, ' ').trim();

test('React, packed by webpack', () => {
  const made = flat('(()=>{"use strict";var e={7:(e,t,n)=>{function r(){const[e,t]=(0,o.useState)(0);return(0,i.jsxs)("div",{className:"card",children:[(0,i.jsx)("h2",{children:"Fresh bread"}),(0,i.jsx)("button",{onClick:()=>t(e+1),children:"Buy"}),!1]})}n.d(t,{A:()=>r})}};})();');
  assert.match(made, /<div className="card"> <h2>Fresh bread<\/h2> <button onClick=\{\(\) => t\(e \+ 1\)\}>Buy<\/button> <\/div>/);
});

test('React, packed by Vite', () => {
  const made = flat(`function pf(){const[s,a]=b.useState("");return p("section",{className:"news",children:[p("h2",{children:"News"}),p("input",{value:s,placeholder:"Email",onChange:v=>a(v.target.value)}),p("ul",{children:n.map((r,i)=>p(uf,{val:r,children:p("li",{children:r.name})},i))}),p(QS,{size:20})]})}`);
  assert.match(made, /<section className="news">/);
  assert.match(made, /<input value=\{s\} placeholder="Email" onChange=\{v => a\(v\.target\.value\)\} \/>/);
  assert.match(made, /n\.map\(\(r, i\) => <_uf key=\{i\} val=\{r\}>/, 'The third value is the key.');
  assert.match(made, /<QS size=\{20\} \/>/, 'Parts of the app itself stay parts.');
});

test('React, the older way', () => {
  const made = flat('var Nav=function(){return r.a.createElement("nav",{className:"top"},r.a.createElement("a",{href:"#"},"Shop"),r.a.createElement("a",{href:"/cart"},"Cart"," (",e,")"))};');
  assert.match(made, /<nav className="top"> <a href="#">Shop<\/a> <a href="\/cart">/);
});

test('Vue 2 and 3', () => {
  const two = flat('t.exports={render:function(){var t=this,e=t._self._c;return e("div",{staticClass:"box"},[e("button",{staticClass:"btn",attrs:{type:"button"},on:{click:t.add}},[t._v("Add")]),e("ul",t._l(t.items,(function(n,i){return e("li",{key:i},[t._v(t._s(n))])})),0),t.done?e("p",[t._v("Done")]):t._e()])}};');
  assert.match(two, /<button class="btn" type="button" onClick=\{t\.add\}>Add<\/button>/);
  assert.match(two, /vFor\(t\.items/);
  const three = flat('const Ae={class:"box"};function R(e,t,n,s){return b(),x("div",Ae,[t[1]||(t[1]=g("h1",null,"Shop",-1)),g("button",{type:"button",class:"btn",onClick:t[0]||(t[0]=l=>e.count++)},"Count is "+M(e.count),1),g("p",null,"Fresh bread")])}');
  assert.match(three, /<button type="button" class="btn" onClick=\{l => e\.count\+\+\}>/);
});

test('icons get their names back', () => {
  const made = flat('const _e=K("Search",[["circle",{cx:"11"}]]);const Bi=K("Trash",[["path",{d:"M3"}]]);function X(){return j.jsxs("div",{className:"bar",children:[j.jsx("button",{children:j.jsx(_e,{})}),j.jsx("button",{"aria-label":"Remove",children:j.jsx(Bi,{size:18})})]})}');
  assert.match(made, /<button> <SearchIcon \/> <\/button>/);
  assert.match(made, /<TrashIcon size=\{18\} \/>/);
});

test('what an app does without showing it stays as well', () => {
  assert.match(flat('const a=1;async function s(t){const n=await fetch("/api/orders",{method:"POST",body:JSON.stringify(t)});return n.json()}function u(){return a+1}'), /await fetch\("\/api\/orders"/);
  assert.equal(readable('function u(e,t){return e+t}var x=u(1,2);'), null, 'Plain counting says nothing about the app.');
});

test('libraries are left out', () => {
  assert.equal(readable('function q(e){return j.jsx("div",{className:"Toastify__toast",children:"Close"})}'), null);
  assert.equal(readable('const z=v.forwardRef(({prefixCls:e,...t},n)=>j.jsx("button",{ref:n,className:e+"-btn",...t}));'), null);
  // The files of a library that webpack packs next to the app
  const both = flat('(self.w=self.w||[]).push([[7],{11:function(e,t,n){var r=n(1);t.a={render:function(e){return r.jsx("button",{className:"arrow",onClick:e,children:"Next"})}};var s=".slick-slide"},12:function(e,t,n){var r=n(1);t.a=function(){return r.jsx("button",{className:"buy",children:"Buy"})}}}]);');
  assert.match(both, /Buy/);
  assert.doesNotMatch(both, /Next/);
});

test('scripts that cannot be read, and very large ones', () => {
  assert.equal(readable('function ( { this is no script'), null);
  assert.equal(readable(''), null);
  const many = Array.from({ length: 400 }, (_, i) => `function p${i}(){return j.jsx("p",{className:"row",children:"Row ${i} of the list"})}`).join('');
  const some = readable(many, { most: 5_000 });
  assert.ok(some.isCut && some.text.length <= 6_000 && some.parts > 20);
  const deep = `function p(){return ${'j.jsx("div",{className:"a",children:'.repeat(6_000)}"Hi"${'})'.repeat(6_000)}}`;
  assert.doesNotThrow(() => readable(deep));
  const started = performance.now();
  readable(`const image="${'A'.repeat(1_500_000)}";function p(){return j.jsx("p",{children:"Hi there"})}`);
  assert.ok(performance.now() - started < 3_000, 'A picture inside a script must not slow it down.');
});

test('source maps', () => {
  assert.equal(nameOf('webpack://my-shop/./src/App.js?1a2b'), 'src/App.js');
  assert.equal(nameOf('../../src/pages/Cart.jsx'), 'src/pages/Cart.jsx');
  for (const other of ['../node_modules/react/index.js', 'webpack/bootstrap', '\0vite/preload-helper.js', 'webpack://shop/external "react"']) assert.equal(nameOf(other), null, other);
  const map = JSON.stringify({ sources: ['../../src/App.jsx', '../../node_modules/react/index.js', '../../node_modules/.pnpm/axios@1.7.2/node_modules/axios/lib/axios.js', '../../../src/errors.ts'], sourcesContent: ['export const App = () => <h1>Hi</h1>;', 'react', 'axios', 'of a package'] });
  const found = sourcesIn(map);
  assert.deepEqual([...found], [{ path: 'src/App.jsx', text: 'export const App = () => <h1>Hi</h1>;' }]);
  assert.deepEqual([...packagesIn(found.names)], [['react', '*'], ['axios', '1.7.2']]);
  assert.equal(sourcesIn('<!doctype html>'), null);
  assert.deepEqual([...sourcesIn('{"sources":["src/a.js"]}')], [], 'Some maps only have names.');
});

test('scripts that name other scripts', () => {
  const root = new URL('https://shop.example/app/');
  const at = 'https://shop.example/app/assets/index-1a.js';
  assert.deepEqual(chunksIn('const a=()=>i(()=>import("./Cart-9f.js"),__vite__mapDeps([0]));import{r}from"./vendor-2b.js";import("https://cdn.example/x.js");import("react")', at, root), ['https://shop.example/app/assets/Cart-9f.js', 'https://shop.example/app/assets/vendor-2b.js']);
  assert.deepEqual(chunksIn('r.u=e=>"static/js/"+e+"."+{12:"aa11",34:"bb22"}[e]+".chunk.js";r.p="/app/";', 'https://shop.example/app/static/js/main.js', root), ['https://shop.example/app/static/js/12.aa11.chunk.js', 'https://shop.example/app/static/js/34.bb22.chunk.js']);
  assert.deepEqual(chunksIn('<script src="/_next/static/chunks/main-77.js"></script><script>self.__next_f.push([1,"static/chunks/app/cart/page-88.js"])</script>', 'https://shop.example/', new URL('https://shop.example/')), ['https://shop.example/_next/static/chunks/main-77.js', 'https://shop.example/_next/static/chunks/app/cart/page-88.js']);
});
