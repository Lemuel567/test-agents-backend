// Frameworks in which a file is an address: Next.js, SvelteKit, Nuxt, Remix and Astro.
const VERBS = /^(GET|POST|PUT|PATCH|DELETE|ALL)$/;
const END = /\.\w+$/;
const withoutGroups = (path) => path.replace(/\([^()/]*\)\/?/g, '');

// What the exports of this file answer, or null: { path, methodOf(name of the export) }
export function routesOfFile(filePath) {
  const path = filePath.replace(/\\/g, '/');
  let m = /(?:^|\/)app\/routes\/(.+)$/.exec(path); // Remix: app/routes/orders.$id.tsx exports action and loader
  if (m) {
    const parts = m[1].replace(END, '').replace(/\/(?:route|index)$/, '').split(/[./]/).filter((p) => !/^_/.test(p) && p !== 'index').map((p) => p.replace(/_$/, '').replace(/^\$$/, '*').replace(/^\$/, ':'));
    return { path: `/${parts.join('/')}`, methodOf: (name) => (name === 'action' ? 'POST' : name === 'loader' ? 'GET' : null) };
  }
  m = /(?:^|\/)app\/(?:(.*)\/)?route\.\w+$/.exec(path); // Next.js: app/orders/[id]/route.ts
  if (m) return { path: `/${withoutGroups(m[1] ?? '')}`, methodOf: (name) => (VERBS.test(name) ? name : null) };
  m = /(?:^|\/)routes\/(?:(.*)\/)?\+server\.\w+$/.exec(path); // SvelteKit: src/routes/orders/[id]/+server.ts
  if (m) return { path: `/${withoutGroups(m[1] ?? '')}`, methodOf: (name) => (VERBS.test(name) ? name : name === 'fallback' ? 'ALL' : null) };
  m = /(?:^|\/)pages\/(.+)\.\w+$/.exec(path); // Next.js: pages/api/orders.ts has a default export. Astro: src/pages/orders.ts exports GET and POST.
  if (m) return { path: `/${m[1].replace(/(^|\/)index$/, '')}`, methodOf: (name) => (VERBS.test(name) ? name : name === 'default' && m[1].startsWith('api/') ? 'ALL' : null) };
  m = /(?:^|\/)server\/(api|routes)\/(.+)$/.exec(path); // Nuxt: server/api/orders/[id].delete.ts
  if (m) {
    const [, verb] = /\.(get|post|put|patch|delete)\.\w+$/.exec(m[2]) ?? [];
    const rest = m[2].replace(END, '').replace(/\.(get|post|put|patch|delete)$/, '').replace(/(^|\/)index$/, '');
    return { path: `${m[1] === 'api' ? '/api' : ''}/${rest}`, needs: /\b(?:define)?\w*(?:EventHandler|eventHandler)\s*\(/, methodOf: (name) => (name === 'default' ? verb?.toUpperCase() ?? 'ALL' : null) };
  }
  return null;
}
