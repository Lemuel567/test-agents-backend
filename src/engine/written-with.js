// What a file is written with, the closest first, such as ['laravel', 'php', 'html'].
// The examples in src/rules/examples/ are written for these names.
import { sideOf } from '../checks/js/side.js';
import { CODE_LANGUAGES, languageOf } from './files.js';

// Libraries that describe the tables of a database in code.
const TABLES = {
  javascript: [['mongoose', /\bmongoose\b/], ['typeorm', /@(?:Entity|Column)\(/], ['drizzle', /['"]drizzle-orm\b/], ['sequelize', /\bDataTypes\b|\bsequelize\b/i], ['knex', /\b(?:table|t)\.(?:increments|string|integer|decimal|float)\(/]],
  python: [['flask-sqlalchemy', /\bdb\.(?:Column|mapped_column)\(/], ['sqlalchemy', /\b(?:Column|mapped_column)\(/]],
};
const tableLibrary = (language, text) => TABLES[language].filter(([, pattern]) => pattern.test(text)).slice(0, 1).map(([name]) => name);

// Every function gets the file's path, its text, the package lists that apply to it and the project.
const FAMILIES = {
  php(path, text, lists) {
    const uses = (inFile, inLists) => inFile.test(text) || inLists.test(lists);
    const own = /\.blade\.php$/i.test(path) ? ['blade', 'laravel']
      : uses(/\buse\s+Illuminate\\/, /"laravel\/(?:lumen-)?framework"/) ? ['laravel']
        : uses(/\buse\s+Symfony\\Bundle\\/, /"symfony\/(?:framework-bundle|symfony)"/) ? ['symfony']
          : uses(/\buse\s+Slim\\/, /"slim\/slim"/) ? ['slim']
            : uses(/\buse\s+CodeIgniter\\/, /"codeigniter4\/\w+"/) ? ['codeigniter 4']
              : uses(/\bextends\s+(?:CI|MY)_\w+|\bdefined\(\s*['"]BASEPATH['"]\s*\)|\$this->input->(?:post|get)\(/, /"codeigniter\/framework"/) ? ['codeigniter 3']
                : /\bYII_(?:DEBUG|ENV)\b|\bYii::/.test(text) ? ['yii']
                  : /\$wpdb\b|\b(?:add_action|add_filter|esc_html|esc_attr|wp_\w{2,40})\s*\(/.test(text) ? ['wordpress'] : [];
    return [...own, 'php', 'html'];
  },

  python(path, text, lists) {
    const own = /^[ \t]*(?:from|import)[ \t]+(django|rest_framework|fastapi|starlette|flask|quart|sanic|bottle|tornado|falcon|pyramid)\b/m.exec(text)?.[1];
    const name = own ?? /\b(django|fastapi|flask)\b/i.exec(lists)?.[1].toLowerCase();
    const tables = tableLibrary('python', text);
    if (name === 'django' || name === 'rest_framework') return ['django', ...tables, 'python'];
    return name === 'fastapi' || name === 'starlette' ? ['fastapi', ...tables, 'python'] : [...tables, 'python'];
  },

  java(path, text, lists, project) {
    if (/^import\s+androidx?\./m.test(text)) return ['android java', 'java'];
    if (/^import\s+(?:javax|jakarta)\.ws\.rs\b/m.test(text)) return ['jax-rs', 'servlet', 'java'];
    if (/\borg\.springframework\b/.test(text)) return ['java'];
    // A plain Java program gets the examples for servlets too: they need nothing from Spring.
    return /\bHttpServlet\b/.test(text) || !/springframework/.test(project?.packageText ?? '') ? ['servlet', 'java'] : ['java'];
  },

  kotlin(path, text) {
    if (/^import\s+androidx?\./m.test(text)) return ['android kotlin', 'kotlin'];
    return /^import\s+io\.ktor\./m.test(text) ? ['ktor', 'kotlin'] : ['kotlin'];
  },

  csharp(path, text, lists) {
    const isNew = /\bMicrosoft\.AspNetCore\b/.test(text) || /Microsoft\.(?:AspNetCore|NET\.Sdk\.Web)\b/.test(lists);
    const isOld = /\busing\s+System\.Web\b/.test(text) || /\bInclude="System\.Web[",]|"Microsoft\.AspNet\.(?:Mvc|WebApi)"/.test(lists);
    return isOld && !isNew ? ['old asp.net', 'csharp'] : ['csharp'];
  },

  ruby(path, text, lists) {
    if (/(^|\/)config\/(?:environments\/|initializers\/|application\.rb$)/.test(path)) return ['rails settings', 'ruby'];
    const isSmall = /\brequire\s+['"]sinatra\b|\bSinatra::/.test(text) || (/\bsinatra\b/.test(lists) && !/\brails\b/.test(lists));
    return isSmall ? ['sinatra', 'ruby'] : ['ruby'];
  },

  html(path, text) {
    const own = /\bth:\w+\s*=|\bxmlns:th\s*=|\[[[(]\s*\$\{/.test(text) ? ['thymeleaf']
      : /\*ng(?:If|For)\b|\[innerHTML\]|\((?:click|submit)\)\s*=/.test(text) ? ['angular']
        : /\bv-(?:html|if|for|model|bind|on)\b[:\w.]*\s*=/.test(text) ? ['vue']
          : /\{\{-?\s*(?:\.|range\b|template\b|define\b|end\b)/.test(text) ? ['go template']
            : /\{%|\{\{/.test(text) ? ['jinja'] : [];
    return [...own, 'html', 'javascript'];
  },

  template(path) {
    const ending = /\.(\w+)$/.exec(path)?.[1].toLowerCase();
    if (/^(ejs|hbs|handlebars|mustache|pug|jade|njk)$/.test(ending)) return [{ ejs: 'ejs', pug: 'pug', jade: 'pug', njk: 'jinja' }[ending] ?? 'handlebars', 'html', 'javascript'];
    if (/^(twig|liquid)$/.test(ending)) return ['twig', 'html', 'php'];
    if (/^(jinja2?|j2)$/.test(ending)) return ['jinja', 'html', 'python'];
    if (/^(erb|rhtml)$/.test(ending)) return ['erb', 'html', 'ruby'];
    if (/^(cshtml|razor)$/.test(ending)) return ['razor', 'html', 'csharp'];
    if (/^(aspx|ascx|master)$/.test(ending)) return ['aspx', 'html', 'old asp.net', 'csharp'];
    if (/^jsp[xf]?$/.test(ending)) return ['jsp', 'html', 'servlet', 'java'];
    return ending === 'gohtml' ? ['go template', 'html', 'go'] : ['freemarker', 'html', 'java'];
  },

  go: (path, text) => (/\bgorm\b/.test(text) ? ['gorm', 'go'] : ['go']),

  javascript(path, text, lists, project) {
    return [...tableLibrary('javascript', text), ...FAMILIES.script(path, text, project)];
  },

  script(path, text, project) {
    if (/\bfrom\s+['"]@nestjs\//.test(text)) return ['nest', 'javascript'];
    if (/\bfrom\s+['"]react-native['"]/.test(text)) return ['react-native', 'react', 'browser', 'javascript'];
    if (/\bfrom\s+['"]@angular\//.test(text)) return ['angular', 'browser', 'javascript'];
    const packages = project ? project.dependenciesOf(project.packageFor(path)) : {};
    const react = /\.[jt]sx$/.test(path) || (Object.hasOwn(packages, 'react') && /<\/[A-Za-z][\w.]*>\s*[);]/.test(text)) ? ['react'] : [];
    const builder = ['next', 'vite', 'react-scripts'].filter((name) => Object.hasOwn(packages, name)).slice(0, 1);
    if (/(^|\/)app\/(?:.*\/)?(?:route|page|layout)\.[jt]sx?$|(^|\/)(?:pages\/api\/.+|next\.config)\.\w+$/.test(path) && builder[0] === 'next') return [...react, 'next', 'javascript'];
    const file = project?.fileAt(path);
    if (file && sideOf(file, project) === 'browser') return [...react, ...builder, 'browser', 'javascript'];
    if (/^[ \t]*['"]use server['"]/m.test(text)) return ['next', 'javascript'];
    const server = /\b(?:res(?:ponse)?|reply)\.(?:send|write|end)\(/.test(text) ? ['express'] : /\bctx\.(?:response\.)?body\s*=/.test(text) ? ['koa'] : /\bc\.html\(/.test(text) ? ['hono'] : /new\s+Response\([\s\S]{0,2000}text\/html/i.test(text) ? ['response'] : [];
    return [...server, ...react, 'javascript'];
  },

  vue: (path, text, lists, project) => ['vue', ...builderOf(path, project), 'browser', 'javascript', 'html'],
  svelte: (path, text, lists, project) => ['svelte', ...builderOf(path, project), 'browser', 'javascript', 'html'],
  astro: () => ['astro', 'javascript', 'html'],

  yaml(path, text, lists) {
    if (/(^|\/)(?:docker-)?compose[^/]*\.ya?ml$/.test(path)) return ['compose'];
    if (/(^|\/)\.github\/workflows\//.test(path)) return ['workflow'];
    if (/^apiVersion:/m.test(text) && /^kind:/m.test(text)) return ['kubernetes'];
    return /"symfony\//.test(lists) ? ['symfony settings'] : ['yaml'];
  },

  docs: (path) => (/(^|\/)requirements[^/]*\.txt$/i.test(path) ? ['requirements'] : []),
  config(path, text) {
    if (/\.properties$/i.test(path)) return ['properties'];
    if (/(^|\/)web(?:\.\w+)?\.config$/i.test(path)) return ['web.config'];
    return /^[ \t]*(?:server|location|http)\b[^\n{]{0,200}\{/m.test(text) ? ['nginx'] : /^[ \t]*(?:<(?:Directory|VirtualHost|IfModule|Files)\b|Options\b)/m.test(text) ? ['apache'] : [];
  },
  json: (path) => (/(^|\/)appsettings[\w.]*\.json$/i.test(path) ? ['appsettings'] : ['json']),
  schema: (path) => (/\.prisma$/.test(path) ? ['prisma'] : []),
  xml: (path, text) => (/\bandroid:/.test(text) ? ['android xml'] : []),
};
FAMILIES.typescript = FAMILIES.javascript;
FAMILIES.other = FAMILIES.config; // .htaccess, nginx/sites-enabled/shop

const builderOf = (path, project) => (project && Object.hasOwn(project.dependenciesOf(project.packageFor(path)), 'vite') ? ['vite'] : []);

// The language that most of an app is written in, after the tool that installs its packages. For findings about the whole app, such as missing tests.
const TOOLS = {
  javascript: [['pnpm', /(^|\/)pnpm-lock\.yaml$/], ['yarn', /(^|\/)yarn\.lock$/], ['bun', /(^|\/)bun\.lockb?$/]],
  java: [['gradle', /(^|\/)build\.gradle(?:\.kts)?$/]],
  kotlin: [['maven', /(^|\/)pom\.xml$/]],
};
export function mainlyWrittenWith(project) {
  const lines = {};
  for (const f of project?.files ?? []) {
    const language = /^(?:typescript|vue|svelte|astro)$/.test(f.lang) ? 'javascript' : f.lang;
    if (CODE_LANGUAGES.has(language)) lines[language] = (lines[language] ?? 0) + f.lines.length;
  }
  const [most] = Object.entries(lines).sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!most) return [];
  const paths = [...project.paths];
  return [...(TOOLS[most] ?? []).filter(([, name]) => paths.some((p) => name.test(p))).slice(0, 1).map(([tool]) => tool), most];
}

export function writtenWith(path, project, check) {
  const file = project?.fileAt(path);
  const language = file?.lang ?? languageOf(path);
  // A script inside a page is JavaScript, whatever made the page.
  if (check === 'code-js' && /^(html|php|template)$/.test(language)) return ['browser', 'javascript'];
  return FAMILIES[language]?.(path, file?.text ?? '', project?.packageTextFor(path) ?? '', project) ?? [language];
}
