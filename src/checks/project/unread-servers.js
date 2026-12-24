// Server frameworks whose addresses are not read. The report has to say so, or finding no open address would look like a good sign.
const UNREAD = [
  // Name, packages of npm, a sign in the package list of another language, a sign in the code
  ['Feathers', ['@feathersjs/feathers']],
  ['Sails', ['sails']],
  ['Strapi', ['@strapi/strapi', 'strapi']],
  ['Meteor', [], null, /\bMeteor\.(?:methods|publish)\(/],
  ['Egg.js', ['egg']],
  ['FoalTS', ['@foal/core']],
  ['Moleculer', ['moleculer-web']],
  ['KeystoneJS', ['@keystone-6/core', '@keystonejs/keystone']],
  ['Payload', ['payload']],
  ['Medusa', ['@medusajs/medusa']],
  ['Parse Server', ['parse-server'], null, /\bParse\.Cloud\.define\(/],
  ['LoopBack 3', ['loopback']],
  ['ActionHero', ['actionhero']],
  ['Total.js', ['total.js', 'total4', 'total5']],
  ['tinyhttp', ['@tinyhttp/app']],
  ['uWebSockets.js', ['uWebSockets.js', 'hyper-express']],
  ['RedwoodJS', ['@redwoodjs/api']],
  ['Blitz', ['blitz']],
  ['Qwik City', ['@builder.io/qwik-city', '@qwik.dev/router']],
  ['TanStack Start', ['@tanstack/react-start', '@tanstack/solid-start', '@tanstack/start']],
  ['CherryPy', [], null, /\bcherrypy\.(?:expose|quickstart|tree|dispatch)\b/], // Many apps only borrow its server.
  ['web.py', [], null, /\bweb\.application\(\s*urls\b/],
  ['web2py', [], null, /^[ \t]*(?:from|import)[ \t]+gluon\b/m],
  ['Masonite', [], /^[ \t]*["']?masonite\b/im],
  ['TurboGears', [], /^[ \t]*["']?turbogears2\b/im],
  ['BlackSheep', [], /^[ \t]*["']?blacksheep\b/im],
  ['Drupal', [], /"drupal\/core/, /^namespace[ \t]+Drupal\\/m],
  ['Joomla', [], null, /\bdefined\(\s*['"]_JEXEC['"]/],
  ['Magento', [], /"magento\/(?:framework|product-)/, /\\Magento\\Framework\\App\\/],
  ['PrestaShop', [], null, /\bdefined\(\s*['"]_PS_VERSION_['"]/],
  ['Moodle', [], null, /\bdefined\(\s*['"]MOODLE_INTERNAL['"]/],
  ['TYPO3', [], /"typo3\/cms-core"/],
  ['October CMS', [], /"(?:october\/rain|october\/system|winter\/wn-)/],
  ['Craft CMS', [], /"craftcms\/cms"/],
  ['Nette', [], /"nette\/application"/],
  ['Hyperf', [], /"hyperf\/(?:framework|http-server)"/],
  ['ThinkPHP', [], /"topthink\/framework"/],
  ['FuelPHP', [], /"fuel\/core"/],
  ['Struts', [], /\bstruts2?-core\b/, /^import[ \t]+(?:com\.opensymphony\.xwork2|org\.apache\.struts)/m],
  ['JavaServer Faces', [], /\b(?:primefaces|myfaces|jakarta\.faces|javax\.faces|jsf-api)\b/, /^import[ \t]+(?:jakarta|javax)\.faces\./m],
  ['Vaadin', [], /\bcom\.vaadin\b/, /^import[ \t]+com\.vaadin\./m],
  ['Wicket', [], /\bwicket-core\b/],
  ['http4k', [], /\bhttp4k-/],
  ['Jooby', [], /\bio\.jooby\b|\bjooby\b/],
  ['Ratpack', [], /\bratpack\b/],
  ['Helidon', [], /\bhelidon-/],
  ['Armeria', [], /\bcom\.linecorp\.armeria\b/],
  ['FastEndpoints', [], /["']FastEndpoints["']/, /^[ \t]*(?:global[ \t]+)?using[ \t]+FastEndpoints\b/m],
  ['ServiceStack', [], /["']ServiceStack["']/, /^[ \t]*(?:global[ \t]+)?using[ \t]+ServiceStack\b/m],
  ['Nancy', [], /["']Nancy["']/, /:\s*NancyModule\b/],
  ['WCF', [], null, /\[ServiceContract\b/],
  ['Umbraco', [], /["']Umbraco\.Cms["']/],
  ['Beego', [], /\/beego\b/, /"github\.com\/(?:beego|astaxie)\/beego\b/],
  ['go-zero', [], /\/go-zero\b/, /"github\.com\/zeromicro\/go-zero\//],
  ['Kratos', [], /\/go-kratos\/kratos\b/],
  ['GoFrame', [], /\/gogf\/gf\b/],
  ['Huma', [], /\/danielgtaylor\/huma\b/],
  ['Goa', [], /\bgoa\.design\/goa\b/],
  ['PocketBase', ['pocketbase'], /\/pocketbase\/pocketbase\b/, null, 'go'],
  ['Hanami', [], /\bgem\s+["']hanami(?:-\w+)?["']/, /<\s*Hanami::(?:Routes|App|Action)\b/],
  ['Roda', [], /\bgem\s+["']roda["']/, /<\s*Roda\b/],
  ['Padrino', [], /\bgem\s+["']padrino["']/],
  ['Vapor', [], null, null, null, [/(?:^|\/)Package\.swift$/, /vapor\/vapor\b/]],
  ['Hummingbird', [], null, null, null, [/(?:^|\/)Package\.swift$/, /hummingbird-project\/hummingbird\b/]],
  ['Shelf', [], null, null, null, [/(?:^|\/)pubspec\.yaml$/, /^[ \t]+shelf_router[ \t]*:/m]],
  ['Dart Frog', [], null, null, null, [/(?:^|\/)pubspec\.yaml$/, /^[ \t]+dart_frog[ \t]*:/m]],
  ['Serverpod', [], null, null, null, [/(?:^|\/)pubspec\.yaml$/, /^[ \t]+serverpod[ \t]*:/m]],
  ['gRPC', [], null, /\.addService\(\s*\w+(?:\.\w+)*\.service\b|\badd_\w+Servicer_to_server\(|\bRegister\w+Server\(\s*\w+\s*,\s*&|\bextends\s+\w+(?:Grpc)?\.?\w*ImplBase\b|\.MapGrpcService</],
];

// These are read. Without a single address, something about the way in which the app writes them down was not understood.
const JS = /^(?:java|type)script$/;
const READ = [
  ['Express', JS, /\bexpress\(\s*\)/], ['Fastify', JS, /\b[fF]astify\(\s*[{)]/], ['Koa', JS, /\bnew\s+Koa\(/], ['Hono', JS, /\bnew\s+(?:OpenAPI)?Hono\b/], ['NestJS', JS, /\bNestFactory\.create/],
  ['AdonisJS', JS, /['"]@adonisjs\/core\/services\/router['"]/], ['Flask', /^python$/, /\bFlask\(\s*__name__/], ['FastAPI', /^python$/, /\bFastAPI\(/], ['Django', /^python$/, /\bDJANGO_SETTINGS_MODULE\b/],
  ['Spring', /^(?:java|kotlin)$/, /@SpringBootApplication\b/], ['ASP.NET', /^csharp$/, /\bWebApplication\.CreateBuilder\(|\bUseStartup</],
  ['Gin', /^go$/, /\bgin\.(?:Default|New)\(\s*\)/], ['Echo', /^go$/, /\becho\.New\(\s*\)/], ['Fiber', /^go$/, /\bfiber\.New\(/],
  ['Rails', /^ruby$/, /\bRails\.application\.routes\b/], ['Sinatra', /^ruby$/, /<\s*Sinatra::Base\b/], ['Slim', /^php$/, /\bAppFactory::create\(/],
];
// Servers that only hand out files, or hand requests on to another one
const ONLY_FILES = /\bexpress\.static\(|\bserveStatic\b|['"]@fastify\/static['"]|\bsirv\(|\bStaticFiles\(|createProxyMiddleware\(|\bhttp-proxy\b/;

const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);

function uses(project, [, npm, list, code, lang, [file, inFile] = []]) {
  const isListed = npm.length > 0 && project.packages.some((p) => npm.some((n) => Object.hasOwn(p.json.dependencies ?? {}, n)));
  if (isListed && !lang) return true; // With a language: its npm package is only the part for the browser.
  if (list?.test(project.packageText) || (code && code.test(project.codeText))) return true;
  return Boolean(file) && project.all.some((f) => file.test(f.path) && inFile.test(f.text));
}

const known = new WeakMap();
/** Names of the frameworks in an app whose addresses SENTINEL cannot read. */
export function unreadServers(project) {
  if (!known.has(project)) known.set(project, UNREAD.filter((f) => uses(project, f)).map(([name]) => name));
  return known.get(project);
}

const silent = (project) => (ONLY_FILES.test(project.codeText) ? [] : READ.filter(([, lang, sign]) => project.files.some((f) => lang.test(f.lang) && !f.isTest && !f.isExample && sign.test(f.text))).map(([name]) => name));

/** What the report says about addresses that were not read, or null. hasSome: whether other addresses were found. */
export function aboutUnread(project, hasSome) {
  const unread = unreadServers(project);
  const missed = hasSome ? [] : silent(project);
  const says = [];
  if (unread.length) says.push(`This app uses ${names(unread)}. SENTINEL cannot read which addresses ${unread.length > 1 ? 'they answer' : 'it answers'}, so it did not check whether each of them asks for a login.`);
  if (missed.length && !unread.length) says.push(`This app uses ${names(missed)}, but SENTINEL did not find any address in its code. If it answers any, nobody has checked yet whether they ask for a login.`);
  return says.length ? says.join(' ') : null;
}
