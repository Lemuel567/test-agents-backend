// Links to pages that an app does not have.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { look } from './pairs.js';

const REACT = { react: '^19.0.0', 'react-router-dom': '^7.0.0' };
const VUE = { vue: '^3.5.0', 'vue-router': '^4.5.0' };
const notes = ({ hits }, rule = 'broken-link') => hits.filter((h) => h.rule === rule).map((h) => h.note ?? '');

const app = (links, routes) => `import { BrowserRouter, Link, Route, Routes, useNavigate } from 'react-router-dom';
import { About, Home, Item, Lost } from './pages';

export default function App() {
  const navigate = useNavigate();
  return (
    <BrowserRouter>
      <nav>${links}</nav>
      <Routes>${routes}</Routes>
    </BrowserRouter>
  );
}
`;
const ROUTES = '<Route path="/" element={<Home />} /><Route path="/about" element={<About />} /><Route path="/shop/:id" element={<Item />} />';

test('a link to a page that the app does not have', async () => {
  const found = await look({ 'src/App.jsx': app('<Link to="/about">About</Link><Link to="/shop/12">Shoes</Link><Link to="/contact">Contact</Link>', ROUTES) }, REACT);
  assert.deepEqual(notes(found), ['"Contact" leads to /contact, but the app has no page there']);
});

test('pages inside pages, and pages that show others themselves', async () => {
  const routes = `${ROUTES}<Route path="/admin" element={<Admin />}><Route path="users" element={<Users />} /></Route><Route path="/help/*" element={<Help />} />`;
  const found = await look({ 'src/App.jsx': app('<Link to="/admin/users">Users</Link><Link to="/help/payment/card">Help</Link><Link to="/admin/orders">Orders</Link>', routes) }, REACT);
  assert.deepEqual(notes(found), ['"Orders" leads to /admin/orders, but the app has no page there']);
});

test('buttons that lead to a missing page', async () => {
  const found = await look({ 'src/App.jsx': app('<button onClick={() => navigate("/checkout")}>Pay</button><button onClick={() => navigate("/about")}>About</button>', ROUTES) }, REACT);
  assert.deepEqual(notes(found), ['It leads to /checkout, but the app has no page there']);
});

test('a menu in a list', async () => {
  const menu = `import { NavLink } from 'react-router-dom';
const items = [{ label: 'About', path: '/about' }, { label: 'Team', path: '/team' }];
export const Menu = () => <ul>{items.map((item) => <li key={item.path}><NavLink to={item.path}>{item.label}</NavLink></li>)}</ul>;
`;
  assert.deepEqual(notes(await look({ 'src/App.jsx': app('', ROUTES), 'src/Menu.jsx': menu }, REACT)), ['"Team" leads to /team, but the app has no page there']);
});

test('the server and other apps answer some addresses, so those are left alone', async () => {
  const links = '<a href="/api/report">Report</a><a href="/terms.pdf">Terms</a><a href="https://example.com/team">Team</a><Link to={`/shop/${id}`}>Shoes</Link><Link to={next}>Next</Link><a href="#top">Up</a>';
  assert.deepEqual(notes(await look({ 'src/App.jsx': app(links, ROUTES) }, REACT)), []);
});

test('nothing is said when not every page is known', async () => {
  const link = '<Link to="/team">Team</Link>';
  for (const more of ['{extra.map((page) => <Route key={page.path} path={page.path} element={page.element} />)}', '<Route path="*" element={<OldApp />} />', '<Route path={secret()} element={<Item />} />']) {
    const found = await look({ 'src/App.jsx': app(link, `${ROUTES}${more}`).replace('import { About', "import { extra, secret } from './more';\nimport { About") }, REACT);
    assert.equal(notes(found).length, more.startsWith('{extra') ? 1 : 0, more);
  }
});

test('an app that lies in a folder of the site', async () => {
  const code = app('<Link to="/about">About</Link><a href="/shop/about">About</a><a href="/other">Our blog</a>', ROUTES).replace('<BrowserRouter>', '<BrowserRouter basename="/shop">');
  assert.deepEqual(notes(await look({ 'src/App.jsx': code }, REACT)), []);
});

test('Vue: links in templates, and nested pages', async () => {
  const router = `import { createRouter, createWebHistory } from 'vue-router';
import Home from './Home.vue';
export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Home, children: [{ path: '/orders', component: () => import('./Orders.vue') }] },
    { path: '/settings', component: () => import('./Settings.vue'), children: [{ path: 'account', component: () => import('./Account.vue') }] },
    { path: '/:pathMatch(.*)*', component: () => import('./NotFound.vue') },
  ],
});
`;
  const page = '<template>\n  <nav>\n    <router-link to="/orders">Orders</router-link>\n    <RouterLink to="/settings/account">Account</RouterLink>\n    <RouterLink to="/settings/security">Security</RouterLink>\n  </nav>\n</template>\n';
  const found = await look({ 'src/router.js': router, 'src/App.vue': page }, VUE);
  assert.deepEqual(notes(found), ['"Security" leads to /settings/security, but the app has no page there']);
  assert.deepEqual(notes(found, 'no-lost-page'), []);
});

test('Angular: links in templates', async () => {
  const routes = "import { Routes } from '@angular/router';\nexport const routes: Routes = [\n  { path: '', component: Home },\n  { path: 'about', component: About },\n  { path: 'shop', loadChildren: () => import('./shop/shop.routes') },\n  { path: '**', component: NotFound },\n];\n";
  const page = '<nav><a routerLink="/about">About</a><a routerLink="/shop/shoes">Shoes</a><a routerLink="/jobs">Jobs</a></nav>\n';
  const found = await look({ 'src/app/app.routes.ts': routes, 'src/app/nav.component.html': page }, { '@angular/core': '^21.0.0', '@angular/router': '^21.0.0' });
  assert.deepEqual(notes(found), ['"Jobs" leads to /jobs, but the app has no page there']);
});

test('Next.js, SvelteKit, Nuxt and Astro: every page is a file', async () => {
  const text = 'export default function Page() { return <h1>Hello</h1>; }\n';
  const links = "import Link from 'next/link';\nexport default function Page() { return <main><h1>Hi</h1><Link href=\"/about\">About</Link><Link href=\"/blog/first\">First</Link><Link href=\"/team\">Team</Link></main>; }\n";
  const next = { next: '^16.0.0', react: '^19.0.0' };
  const missing = ['"Team" leads to /team, but the app has no page there'];
  assert.deepEqual(notes(await look({ 'app/page.jsx': links, 'app/(info)/about/page.jsx': text, 'app/blog/[slug]/page.jsx': text }, next)), missing);
  assert.deepEqual(notes(await look({ 'src/pages/index.jsx': links, 'src/pages/about.jsx': text, 'src/pages/blog/[...slug].jsx': text }, next)), missing);
  const plain = '<nav><a href="/about">About</a><a href="/blog/first">First</a><a href="/team">Team</a></nav>\n';
  assert.deepEqual(notes(await look({ 'src/routes/+page.svelte': plain, 'src/routes/(info)/about/+page.svelte': '<h1>About</h1>\n', 'src/routes/blog/[slug]/+page.svelte': '<h1>Post</h1>\n' }, { '@sveltejs/kit': '^2.0.0', svelte: '^5.0.0' })), missing);
  assert.deepEqual(notes(await look({ 'pages/index.vue': `<template>${plain.replaceAll('<a href', '<NuxtLink to').replaceAll('</a>', '</NuxtLink>')}</template>\n`, 'pages/about.vue': '<template><h1>About</h1></template>\n', 'pages/blog/[slug].vue': '<template><h1>Post</h1></template>\n' }, { nuxt: '^4.0.0' })), missing);
  assert.deepEqual(notes(await look({ 'src/pages/index.astro': plain, 'src/pages/about.md': '# About\n', 'src/pages/blog/[slug].astro': '<h1>Post</h1>\n' }, { astro: '^5.0.0' })), missing);
});

test('two apps in one project have their own pages', async () => {
  const shop = { 'shop/package.json': JSON.stringify({ dependencies: REACT }), 'shop/src/App.jsx': app('<Link to="/users">Users</Link>', ROUTES) };
  const admin = { 'admin/package.json': JSON.stringify({ dependencies: REACT }), 'admin/src/App.jsx': app('<Link to="/users">Users</Link>', `${ROUTES}<Route path="/users" element={<Item />} />`) };
  const { hits } = await look({ ...shop, ...admin }, null);
  assert.deepEqual(hits.filter((h) => h.rule === 'broken-link').map((h) => h.file), ['shop/src/App.jsx']);
});

test('no page for unknown addresses', async () => {
  const link = '<Link to="/about">About</Link>';
  assert.equal(notes(await look({ 'src/App.jsx': app(link, ROUTES) }, REACT), 'no-lost-page').length, 1);
  assert.equal(notes(await look({ 'src/App.jsx': app(link, `${ROUTES}<Route path="*" element={<Lost />} />`) }, REACT), 'no-lost-page').length, 0);
  assert.equal(notes(await look({ 'src/App.jsx': app(link, `${ROUTES}<Route path="*" element={<Navigate to="/" />} />`) }, REACT), 'no-lost-page').length, 0);
  // <Redirect> at the end of a Switch takes the rest. One that sends people to the login page does not.
  const guard = "import { Navigate } from 'react-router-dom';\nexport default function Guard({ user, children }) { if (!user) return <Navigate to=\"/login\" />; return children; }\n";
  assert.equal(notes(await look({ 'src/App.jsx': app(link, ROUTES), 'src/Guard.jsx': guard }, REACT), 'no-lost-page').length, 1);
  const older = (last) => `import { BrowserRouter, Switch, Route, Redirect, Link } from 'react-router-dom';\nimport Home from './Home';\nexport default function App() { return <BrowserRouter><Link to="/about">About us</Link><Switch><Route exact path="/" component={Home} /><Route path="/about" component={Home} /><Route path="/cart" component={Home} />${last}</Switch></BrowserRouter>; }\n`;
  assert.equal(notes(await look({ 'src/App.jsx': older('') }, REACT), 'no-lost-page').length, 1);
  assert.equal(notes(await look({ 'src/App.jsx': older('<Redirect to="/" />') }, REACT), 'no-lost-page').length, 0);
});
