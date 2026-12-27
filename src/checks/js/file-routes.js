// Frameworks in which a file is an address: Next.js, SvelteKit, Nuxt, Remix and Astro. So are the functions of Netlify, Cloudflare Pages and Vercel.
const VERBS = /^(GET|POST|PUT|PATCH|DELETE|ALL)$/;
const END = /\.\w+$/;
const withoutGroups = (path) => path.replace(/\([^()/]*\)\/?/g, '');

// What the exports of this file answer, or null: { path, methodOf(name of the export) }
export function routesOfFile(filePath, project = null) {
  const path = filePath.replace(/\\/g, '/');
  let m = /(?:^|\/)app\/routes\/(.+)$/.exec(path); // Remix: app/routes/orders.$id.tsx exports action and loader
  if (m) {
    const parts = m[1].replace(END, '').replace(/\/(?:route|index)$/, '').split(/[./]/).filter((p) => !/^_/.test(p) && p !== 'index').map((p) => p.replace(/[_+]$/, '').replace(/^\$$/, '*').replace(/^\$/, ':'));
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
  m = /(?:^|\/)netlify\/(?:edge-)?functions\/([^/]+?)(?:\/(?:index|\1))?\.\w+$/.exec(path); // netlify/functions/orders.ts, or orders/index.ts
  if (m) return { path: `/.netlify/functions/${m[1]}`, methodOf: (name) => (/^(?:default|handler)$/.test(name) ? 'ALL' : null) };
  m = /(?:^|\/)functions\/(.+)\.\w+$/.exec(path); // Cloudflare Pages: functions/orders/[id].js exports onRequestDelete
  if (m) return { path: `/${m[1].replace(/(^|\/)index$/, '')}`, methodOf: (name) => /^onRequest(Get|Post|Put|Patch|Delete)?$/.exec(name)?.slice(1).map((x) => x?.toUpperCase() ?? 'ALL')[0] ?? null };
  m = /^(.*\/)?api\/(.+)\.\w+$/.exec(path.slice(-300)); // Vercel: api/orders/[id].js, at the top or next to vercel.json
  if (m && !/(^|\/)[_.]/.test(m[2]) && (!m[1] || project?.paths.has(`${m[1]}vercel.json`))) {
    return { path: `/api/${m[2].replace(/(^|\/)index$/, '')}`, needs: /^[^{}]{0,150}\(\s*(?:req|request)\b/, methodOf: (name) => (VERBS.test(name) ? name : name === 'default' ? 'ALL' : null) };
  }
  return null;
}
