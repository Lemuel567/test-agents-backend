// Settings that a browser never gets: build tools only hand over those whose name begins with a certain word.
import { ancestor, pathOf, propName } from './ast.js';

const BUILT_IN = /^(?:NODE_ENV|PUBLIC_URL|BASE_URL|MODE|DEV|PROD|SSR|LEGACY|FAST_REFRESH|WDS_SOCKET_\w+|CI|VITEST|JEST_WORKER_ID|STORYBOOK\w*|npm_package_\w+)$/;
const TOOLS = [
  { name: 'Vite', has: ['vite'], not: ['astro', 'nuxt', '@sveltejs/kit', '@remix-run/dev', '@react-router/dev', '@tanstack/react-start', 'electron', 'vike', 'vite-plugin-ssr'], prefix: 'VITE_', settings: /(?:^|\/)vite\.config\.\w+$/, own: /\benvPrefix\b|\bdefine\s*:|\bprocess\.env\b[^\n]*:|EnvironmentPlugin|env-?[cC]ompatible|node-?[pP]olyfills|dotenv/ },
  { name: 'Create React App', has: ['react-scripts'], not: [], prefix: 'REACT_APP_', settings: /(?:^|\/)(?:craco\.config|config-overrides|webpack\.config)\.\w+$/, own: /DefinePlugin|EnvironmentPlugin|dotenv/i },
  { name: 'Vue CLI', has: ['@vue/cli-service'], not: [], prefix: 'VUE_APP_', settings: /(?:^|\/)vue\.config\.\w+$/, own: /DefinePlugin|EnvironmentPlugin|dotenv/i },
  { name: 'Next.js', has: ['next'], not: [], prefix: 'NEXT_PUBLIC_', settings: /(?:^|\/)next\.config\.\w+$/, own: /\benv\s*:\s*\{|DefinePlugin|EnvironmentPlugin/, onlyClient: true },
];
const SECRET = /SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN$|SERVICE_ROLE|DATABASE_URL|MONGO/i;
const isOutside = (path) => /(?:^|\/)(?:api|server|backend|functions|netlify|scripts|tools|config|cypress|e2e|tests?|\.storybook)\/|(?:^|\/)[\w.-]+\.config\.\w+$|(?:^|\/)(?:server|setupTests|middleware|instrumentation)\.\w+$/.test(path);

export function settingRules({ src, hit, file, project, side, text }) {
  if (side === 'server' || file.isTest || isOutside(file.path) || !/\b(?:process|import\.meta)\.env\b/.test(text)) return {};
  const pkg = project.packageFor(file.path);
  const names = pkg ? Object.keys(project.dependenciesOf(pkg)) : [];
  const tool = TOOLS.find((t) => t.has.some((n) => names.includes(n)) && !t.not.some((n) => names.includes(n)));
  if (!tool || (tool.onlyClient && !/^\s*(?:\/\/[^\n]*\n\s*|\/\*[^]{0,2000}?\*\/\s*)?["']use client["']/.test(text))) return {};
  if (!tool.onlyClient && side !== 'browser' && !/(?:^|\/)(?:src|app|client|frontend)\//.test(file.path)) return {};
  if (/\btypeof process\b|\bprocess\s*=|\bwindow\.process\b/.test(text)) return {};
  if (project.all.some((f) => tool.settings.test(f.path) && tool.own.test(f.text)) || project.files.some((f) => /\.html$/.test(f.path) && /\bprocess\s*=\s*\{/.test(f.text))) return {};
  const told = new Set();
  const tell = (node, name, isMeta) => {
    if (!name || told.has(name) || BUILT_IN.test(name) || (name.startsWith(tool.prefix) && (isMeta || tool.name !== 'Vite'))) return;
    // Next.js runs these on the server: 'use server' inside a function, getServerSideProps
    if (tool.onlyClient && ancestor(node, (n) => /Function/.test(n.type) && n.body?.body?.[0]?.directive === 'use server')) return;
    told.add(name);
    const crashes = tool.name === 'Vite' && !isMeta;
    const right = name.replace(/^(?:VITE|REACT_APP|VUE_APP|NEXT_PUBLIC)_/, '');
    hit('setting-not-in-browser', node, crashes ? 'confirmed' : 'likely', crashes ? `Vite knows no process.env, so the page stops with "process is not defined". It needs import.meta.env.VITE_${right}` : `${tool.name} only hands over names that begin with ${tool.prefix}. ${name} is empty in the browser`, undefined, {
      ...(SECRET.test(name) && { fix: 'By its name, this is a secret. Do not hand it to the browser: use it on a server of your own, and let the page ask that server.', example: '' }),
      ...(!SECRET.test(name) && { example: `# .env\n${tool.prefix}${right}=…\n\n// in the page\nconst value = ${tool.name === 'Vite' ? 'import.meta.env' : 'process.env'}.${tool.prefix}${right}` }),
    });
  };
  return {
    'MemberExpression'(node) {
      const path = pathOf(node);
      if (path?.length === 3 && path[0] === 'process' && path[1] === 'env') tell(node, path[2], false);
    },
    'MetaProperty'(node) {
      const env = node.parent;
      const setting = env?.parent;
      if (tool.name === 'Vite' && env?.type === 'MemberExpression' && propName(env) === 'env' && setting?.type === 'MemberExpression' && setting.object === env) tell(setting, propName(setting), true);
    },
  };
}
