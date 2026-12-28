// Works out whether a file runs in the visitor's browser, on a server, or could be either.
const SERVER_MODULES = /(?:from\s+|require\(\s*|import\s+)['"](?:node:)?(express|koa|fastify|@fastify\/[\w-]+|@nestjs\/[\w-]+|hono|restify|http|https|fs|fs\/promises|net|child_process|cluster|worker_threads|mongoose|mongodb|pg|mysql|mysql2(?:\/promise)?|sqlite3|better-sqlite3|sequelize|typeorm|knex|@prisma\/client|jsonwebtoken|bcrypt|bcryptjs|argon2|nodemailer|multer|cors|helmet|dotenv|socket\.io|next\/server|next\/headers|server-only|aws-sdk|ioredis|redis|express-validator|cookie-parser|body-parser)['"]/;
const BROWSER_MODULES = /(?:from\s+|require\(\s*)['"](react-dom(?:\/client)?|react-router-dom|vue|vue-router|svelte|@angular\/core|jquery|react-native|expo[\w-]*|react-redux|@tanstack\/react-query|framer-motion|next\/link|next\/image|next\/navigation|next\/router)['"]/;
const BROWSER_GLOBALS = /\b(document\.(getElementById|getElementsBy\w+|querySelector|createElement|addEventListener|body|cookie|execCommand|write(?:ln)?\(|documentElement|head\b)|window\.|localStorage\.|sessionStorage\.|navigator\.|addEventListener\(\s*['"](DOMContentLoaded|load)['"])/;
const SERVER_PATH = /(^|\/)(server|backend|api|routes?|controllers?|middlewares?|models?|services\/db|functions|lambda|netlify\/functions|supabase\/functions|workers?|cron|jobs)\//i;
const BROWSER_PATH = /(^|\/)(client|frontend|public|static|assets|www|web|components|views|hooks|screens|composables|stores?)\//i;

// export default { fetch(request) { … } } is how servers at Cloudflare, Bun and Deno answer.
const ANSWERS = /\bexport\s+default\s*\{\s*(?:async\s+)?fetch\s*[(:]|\b(?:Bun|Deno)\.serve\(/;

export function sideOf(file, project) {
  if (project.origin === 'site') return 'browser'; // Every visitor gets it.
  const text = file.text;
  const head = text.slice(0, 400);
  const directive = /^\s*(?:\/\*(?:[^*]|\*(?!\/))*\*\/\s*|\/\/.*\n\s*)*['"]use (client|server)['"]/.exec(head)?.[1];
  if (directive) return directive === 'client' ? 'browser' : 'server';
  if (['html', 'vue', 'svelte', 'template', 'php'].includes(file.lang)) return 'browser';
  if (/(^|\/)(pages\/api\/|app\/.*\/route\.\w+$|middleware\.\w+$)/.test(file.path) && project.hasPackage('next')) return 'server';
  const serverCode = SERVER_MODULES.test(text) || ANSWERS.test(text) || /\b(app|router|server)\.(get|post|put|delete|listen|use)\(|module\.exports[\s\S]*\breq\b[\s\S]*\bres\b/.test(text);
  const hasJsx = /\.(jsx|tsx)$/.test(file.path) || /<\/[A-Za-z][\w.]*>|\/>/.test(text);
  const browserCode = BROWSER_MODULES.test(text) || BROWSER_GLOBALS.test(text) || ((hasJsx || /\bcreateElement\(/.test(text)) && /['"]react['"]/.test(text));
  if (serverCode && !browserCode) return 'server';
  if (browserCode && !serverCode) return 'browser';
  if (serverCode && browserCode) return 'both';
  if (project.hasPackage('next') && hasJsx) return 'both';
  const pkg = project.packageFor(file.path);
  const deps = project.dependenciesOf(pkg);
  const isServerPackage = ['express', 'koa', 'fastify', '@nestjs/core', 'hono'].some((d) => d in deps);
  const isBrowserPackage = ['react-dom', 'vue', 'svelte', '@angular/core', 'react-scripts', 'react-native', 'vite'].some((d) => d in deps);
  if (isServerPackage && !isBrowserPackage) return BROWSER_PATH.test(`${file.path}`) && /(^|\/)(public|static|www)\//i.test(file.path) ? 'browser' : 'server';
  if (isBrowserPackage && !isServerPackage) return 'browser';
  if (BROWSER_PATH.test(file.path)) return 'browser';
  if (SERVER_PATH.test(file.path)) return 'server';
  if (hasJsx) return 'browser';
  return 'both';
}

const REACT = /(?:\bfrom\s*|\brequire\(\s*|\bimport\s*\(?\s*)['"](?:[\w@/.-]*\bp?react\b[\w@/.-]*|next(?:\/[\w@/.-]*)?|gatsby|swr)['"]|\bReact\.use[A-Z]|=\s*React\s*[;\n]/;
const NOT_REACT = /(?:\bfrom\s*|\brequire\(\s*)['"](?:#imports|vue|vuex|vue-[\w-]+|pinia|@vueuse\/[\w-]+|svelte|solid-js|@solidjs\/[\w-]+|@builder\.io\/qwik[\w-]*)(?:\/[\w/.-]*)?['"]/;

// Whether a file belongs to pages made with React. Elsewhere, a name that starts with "use" means nothing special.
export function usesReact(file, project) {
  if (REACT.test(file.text)) return true;
  if (/^(vue|svelte|astro)$/.test(file.lang) || NOT_REACT.test(file.text)) return false;
  return /\.[jt]sx$/.test(file.path) || (project.hasPackage('react', 'preact', 'react-native') && sideOf(file, project) !== 'server');
}
