// Classes and functions that a page cannot find: PHP's own classes inside of a namespace, typing mistakes, and files that nobody loads.
import { closest } from './python-lookups.js';
import { isPhpClass, phpFunction } from './php-world.js';

// Classes of additions that a server can have
const ADDED = /^(?:Soap|Memcache|Imagick|Gmagick|COM$|DOTNET$|VARIANT$|Mongo|Redis|AMQP|Swoole|Yaf|Ev|Event|Gearman|Cassandra|Couchbase|RdKafka|Zookeeper|Zend|PHPUnit|WP_|Elementor|Solr|SVM|Stomp|SQLite|Sphinx|Pdo|V8Js|Yar|ZMQ|FFI|Ds\\|parallel\\|OAuth|HttpRequest|IMAP|LDAP|Uuid|Decimal|Random\\|Dom\\|Pcntl|Ssh2|tidy|geos|rar|ui\\|pht\\|xdebug)/i;
const LONG_ENOUGH = 5;

const OUTSIDE = {
  title: 'A class of PHP is not found inside of a namespace', why: 'After "namespace …", PHP looks for every class inside of this namespace. Its own classes, such as PDO or Exception, stand outside of it.', fix: 'Write a backslash in front of the name, or add a line such as "use PDO;" at the top of the file.',
  example: 'namespace App\\Models;\n\nuse PDO;\n\nclass Database {\n    private PDO $pdo;\n}',
};
const NO_CLASS = { title: 'The code uses a class that does not exist', why: 'The page stops with "Class not found" when it gets here.', fix: 'Correct the spelling, or add the file with this class to the app.', example: "require_once 'classes/Cart.php';\n$cart = new Cart();" };
const NOT_LOADED = { title: 'A page uses something from a file that it does not load', why: 'PHP only knows what stands in the page itself and in the files that it loads. The page stops with an error when it gets here.', fix: 'Load the file at the top of the page.', example: "require_once __DIR__ . '/includes/functions.php';" };

export function checkPhpClasses({ info, facts, world, isClosed }, hit) {
  const told = new Set();
  const spaces = world.ownSpaces ??= new Set(world.infos.flatMap((i) => i.classes.map((c) => c.full?.split('\\').slice(0, -1).join('\\').toLowerCase()).filter(Boolean)));
  for (const u of facts.classUses) {
    const key = u.name.toLowerCase();
    const short = u.name.split('\\').at(-1);
    if (world.isClassKnown(u.name) || told.has(key) || u.how === 'name' || world.asksFor.has(key) || world.asksFor.has(short.toLowerCase())) continue;
    // namespace App; … new PDO(…)
    if (u.space && u.isOpen && !u.written.includes('\\') && isPhpClass(short)) {
      told.add(key);
      const full = `${u.space}\\${short}`;
      if (u.how === 'catch') hit('broken-logic', u.line, 'confirmed', `This only catches ${full}, which does not exist. Write \\${short}`, { ...OUTSIDE, title: 'catch does not catch anything', why: 'After "namespace …", PHP looks for every class inside of this namespace. This one does not exist there, so the error goes past the catch and stops the page.' });
      else if (u.how === 'instanceof') hit('broken-logic', u.line, 'confirmed', `This asks for ${full}, which does not exist, so the answer is always no. Write \\${short}`, OUTSIDE);
      else hit('will-crash', u.line, 'confirmed', `PHP looks for ${full}, which does not exist. Write \\${short}`, OUTSIDE);
      continue;
    }
    if (isPhpClass(u.name) || ADDED.test(u.name) || u.how === 'catch' || u.how === 'instanceof' || u.how === 'type') continue;
    const space = u.name.split('\\').slice(0, -1).join('\\').toLowerCase();
    if (space ? !spaces.has(space) : !isClosed) continue;
    const all = world.infos.flatMap((i) => i.classes.filter((c) => c.full && (space ? c.full.toLowerCase().startsWith(`${space}\\`) : !c.full.includes('\\'))).map((c) => c.name));
    const near = short.length >= LONG_ENOUGH ? closest(short, all) : null;
    if (!near && !isClosed) continue;
    told.add(key);
    hit('undefined-name', u.line, near ? 'confirmed' : 'likely', near ? `There is no class ${short}. It is called ${near}` : `There is no class ${short} in the app`, NO_CLASS);
  }
  checkLoaded({ info, facts, world, told }, hit);
}

// The function or class is there, but in a file that this page does not load.
function checkLoaded({ info, facts, world, told }, hit) {
  const around = world.aroundOf(info);
  if (around.isUnclear || around.lacksFile || [...around.infos].some((i) => i.lacksFile)) return;
  const isLoaded = world.loadersOf(info).length > 0;
  const hasOwnLoader = world.hasLoader ??= world.infos.some((i) => i.setsLoader);
  const isPage = facts.page.reads.length + facts.calls.filter((c) => c.scope.kind === 'page').length > 0;
  if (!isPage && !isLoaded) return;
  // function form() { require_once 'field.php'; field('Title'); }
  const loadedLater = new Set([...around.infos].flatMap((i) => i.loads.filter((l) => !l.isPage).flatMap((l) => [...world.loadedWith(l.info)])));
  const find = (list) => (list.length === 1 && !around.infos.has(list[0].info) && !loadedLater.has(list[0].info) ? list[0].info : null);
  for (const c of facts.calls) {
    if (c.isMethod || !c.name || (c.scope.kind !== 'page' && !isLoaded) || told.has(c.name)) continue;
    let from = null;
    if (c.isNew) from = hasOwnLoader ? null : find(world.classesNamed(c.name));
    else if (!phpFunction(c.name) && !world.asksFor.has(c.name)) from = find(world.functionsNamed(c.name));
    if (!from || from.isExample) continue;
    told.add(c.name);
    hit('will-crash', c.line, 'confirmed', `${c.isNew ? `The class ${c.name.split('\\').at(-1)}` : `${c.name}()`} stands in ${from.file.path}, but this page does not load that file`, NOT_LOADED);
  }
}
