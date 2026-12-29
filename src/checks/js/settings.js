// Settings that a browser never gets: build tools only hand over those whose name begins with a certain word.
import { shortened } from '../unfinished/words.js';
import { ancestor, keyName, pathOf, propName, staticString, unwrap } from './ast.js';

const BUILT_IN = /^(?:NODE_ENV|PUBLIC_URL|BASE_URL|MODE|DEV|PROD|SSR|LEGACY|FAST_REFRESH|WDS_SOCKET_\w+|CI|VITEST|JEST_WORKER_ID|STORYBOOK\w*|npm_package_\w+)$/;
const TOOLS = [
  { name: 'Vite', has: ['vite'], not: ['next', 'astro', 'nuxt', '@sveltejs/kit', '@remix-run/dev', '@react-router/dev', '@tanstack/react-start', 'electron', 'vike', 'vite-plugin-ssr'], prefix: 'VITE_', settings: /(?:^|\/)vite\.config\.\w+$/, own: /\benvPrefix\b|\bdefine\s*:|\bprocess\.env\b[^\n]*:|EnvironmentPlugin|env-?[cC]ompatible|node-?[pP]olyfills|dotenv/ },
  { name: 'Create React App', has: ['react-scripts'], not: [], prefix: 'REACT_APP_', settings: /(?:^|\/)(?:craco\.config|config-overrides|webpack\.config)\.\w+$/, own: /DefinePlugin|EnvironmentPlugin|dotenv/i },
  { name: 'Vue CLI', has: ['@vue/cli-service'], not: [], prefix: 'VUE_APP_', settings: /(?:^|\/)vue\.config\.\w+$/, own: /DefinePlugin|EnvironmentPlugin|dotenv/i },
  { name: 'Next.js', has: ['next'], not: [], prefix: 'NEXT_PUBLIC_', settings: /(?:^|\/)next\.config\.\w+$/, own: /\benv\s*:\s*\{|DefinePlugin|EnvironmentPlugin/, onlyClient: true },
];
const SECRET = /SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN$|SERVICE_ROLE|DATABASE_URL|MONGO/i;
const isOutside = (path) => /(?:^|\/)(?:api|server|backend|functions|netlify|scripts|tools|config|cypress|e2e|tests?|\.storybook)\/|(?:^|\/)[\w.-]+\.config\.\w+$|(?:^|\/)(?:server|setupTests|middleware|instrumentation)\.\w+$/.test(path);

export function settingRules({ src, hit, file, project, side, text }) {
  if (file.isBuilt) return builtRules(hit);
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

// In finished scripts, the build tool has put all settings in place. What was missing leaves a trace:
// { NODE_ENV: 'production', … }.REACT_APP_API_URL, process.env.NEXT_PUBLIC_API_URL, or an address that begins with "undefined/".
const FILL_IN = 'Enter the setting where the site is built, for example in the settings of your hosting company, and build the site again. Its name has to begin with the word that your build tool wants, such as VITE_, REACT_APP_ or NEXT_PUBLIC_.';
function builtRules(hit) {
  const told = new Set();
  const tell = (name, node, note) => {
    if (told.has(name)) return;
    told.add(name);
    hit('setting-not-in-browser', node, 'confirmed', note, undefined, { fix: FILL_IN });
  };
  // x || 'https://…' and typeof x: the code knows that it may be missing.
  const isExpected = (node) => /^(?:LogicalExpression|UnaryExpression|ConditionalExpression|IfStatement|ChainExpression)$/.test(node.parent.type) || (node.parent.type === 'BinaryExpression' && node.parent.operator !== '+');
  const lost = (text) => /^undefined\/[\w./-]*/.exec(text ?? '')?.[0];
  return {
    MemberExpression(node) {
      const name = propName(node);
      const settings = unwrap(node.object);
      if (!name || isExpected(node)) return;
      if (/^NEXT_PUBLIC_\w/.test(name) && settings?.type === 'MemberExpression' && propName(settings) === 'env') return void tell(name, node, `"${name}" was missing when the site was built, so it is empty for every visitor`);
      if (settings?.type !== 'ObjectExpression') return;
      const names = settings.properties.map((p) => keyName(p));
      if (names.includes(name) || !((names.includes('MODE') && names.includes('BASE_URL')) || (names.includes('NODE_ENV') && names.includes('PUBLIC_URL')))) return;
      if (/^(?:VITE|REACT_APP|VUE_APP)_\w/.test(name)) tell(name, node, `"${name}" was missing when the site was built, so it is empty for every visitor`);
    },
    Literal(node) {
      const path = typeof node.value === 'string' ? lost(node.value) : null;
      if (path) tell('address', node, `The site asks for "${shortened(path, 60)}". The address of the server was missing when the site was built`);
    },
    TemplateLiteral(node) {
      const path = lost(node.quasis[0].value.cooked);
      if (path) tell('address', node, `The site asks for "${shortened(path, 60)}". The address of the server was missing when the site was built`);
    },
    BinaryExpression(node) {
      const isNothing = (node.left.type === 'UnaryExpression' && node.left.operator === 'void') || (node.left.type === 'Identifier' && node.left.name === 'undefined');
      const path = node.operator === '+' && isNothing && /^\//.test(staticString(node.right) ?? '') ? staticString(node.right) : null;
      if (path) tell('address', node, `The site asks for "undefined${shortened(path, 50)}". The address of the server was missing when the site was built`);
    },
  };
}
