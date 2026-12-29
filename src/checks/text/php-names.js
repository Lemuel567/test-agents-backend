// PHP code that uses variables and functions which nobody made: typing mistakes, and variables of the page inside of a function.
import { hasFrameworkPages } from '../project/php-systems.js';
import { closest } from './python-lookups.js';
import { unsetValues } from './php-unset.js';
import { fills, phpFunction, phpFunctionNames } from './php-world.js';

// Functions of additions that a server can have. They are not part of PHP itself.
const ADDED = /^(?:apcu?|memcache|xdebug|newrelic|imap|oci|sqlsrv|mssql|sybase|ibase|fbird|fbsql|db2|ssh2|yaml|igbinary|msgpack|geoip|radius|rrd|uopz|swoole|co|go|fann|trader|stats|event|ev|eio|inotify|pspell|recode|wddx|xmlrpc|mysql|mcrypt|gnupg|ps|pdf|xhprof|tideways|opencensus|sentry|litespeed|frankenphp|cubrid|ingres|maxdb|mongo|bson|zookeeper|dio|win32|com|cairo|svn|bcompiler|runkit\d?|ncurses|newt|id3|kadm5|openal|vpopmail|solr|sphinx|uuid|zmq|expect|fdf|fam|gupnp|hw|hwapi|imagick|lzf|m_|mailparse|mb_ereg|mqseries|msession|notes|nsapi|parsekit|pcntl|rpm|rar|scream|sdo|spl|stomp|svm|sync|taint|tcpwrap|timezone|tokenizer|udm|v8js|virtual|weakref|wincache|xattr|xdiff|yaz|yaconf|yaf|yp|zip|apache|fastcgi|headers)_/;
// Parts of PHP that later versions no longer have
const GONE = {
  each: ['8', 'Use foreach'], create_function: ['8', 'Write function (…) { … } in its place'], money_format: ['8', 'Use number_format()'], get_magic_quotes_gpc: ['8', 'Remove the question, the answer is always no'],
  get_magic_quotes_runtime: ['8', 'Remove the question, the answer is always no'], set_magic_quotes_runtime: ['7', 'Remove this line'], split: ['7', 'Use explode() or preg_split()'], spliti: ['7', 'Use preg_split()'],
  ereg: ['7', 'Use preg_match()'], eregi: ['7', 'Use preg_match() with the letter i'], ereg_replace: ['7', 'Use preg_replace()'], eregi_replace: ['7', 'Use preg_replace() with the letter i'],
  session_register: ['5.4', 'Write into $_SESSION'], session_is_registered: ['5.4', 'Ask isset($_SESSION[…])'], session_unregister: ['5.4', 'Use unset($_SESSION[…])'], is_real: ['8', 'Use is_float()'],
  convert_cyr_string: ['8', 'Use mb_convert_encoding()'], read_exif_data: ['8', 'Use exif_read_data()'], call_user_method: ['7', 'Use call_user_func()'], restore_include_path: ['8', 'Use ini_restore()'],
};
const BUILT_IN_CLASS = /^(?:PDO|mysqli|Date\w+|\w*Exception|\w*Error|Array\w+|Spl\w+|DOM\w+|SimpleXMLElement|ZipArchive|CURL\w+|stdClass|Closure|Generator|Reflection\w+|Directory\w+|Recursive\w+|Iterator\w*|Collator|NumberFormatter|SoapClient)$/;
const PART = /(?:^|\/)(?:_?includes?|inc|partials?|parts|layouts?|templates?|components?|elements|shared|common)\//i;
const FILLED_BY_METHOD = { bind_result: 0, bindcolumn: 1 };
const NEVER_FILLED = /^(?:bind_param|bindparam|bindvalue|execute|query|prepare|exec|fetch\w*|setattribute|format|modify|getmessage)$/;

const NO_VALUE = {
  title: 'A variable is used that never gets a value',
  why: 'PHP carries on with an empty value and shows a warning. When something is called on it, such as $result->fetch_assoc(), the page stops with an error.',
  fix: 'Correct the spelling, or give the variable a value first.',
  example: "$result = $conn->query('SELECT id, name FROM users');\nwhile ($row = $result->fetch_assoc()) { /* … */ }",
};
const OF_THE_PAGE = {
  title: 'A function uses a variable that it does not know',
  why: 'In PHP, a function does not see the variables of the page around it. Inside of the function, this one is empty.',
  fix: 'Hand the variable over when you call the function.',
  example: 'function countUsers($conn) {\n    return $conn->query(\'SELECT COUNT(*) FROM users\')->fetch_row()[0];\n}\necho countUsers($conn);',
};

/** Whether a call puts a new value into the variable that it gets: true, false, or null when that is not known. */
export function fillsVariable(call, index, world) {
  if (!call.name) return null;
  const at = (params) => { const p = params[index] ?? (params.at(-1)?.isRest ? params.at(-1) : null); return Boolean(p?.isRef); };
  const name = call.name.toLowerCase();
  if (call.isNew) {
    const cls = world.classNamed(name);
    const own = cls && world.methodOf(cls, '__construct');
    return own ? at(own.params) : cls && world.isWhole(cls) ? false : BUILT_IN_CLASS.test(call.name) ? false : null;
  }
  if (call.isMethod) {
    if (name in FILLED_BY_METHOD) return index >= FILLED_BY_METHOD[name];
    const own = world.infos.length < 4000 ? world.methodsNamed(name) : [];
    if (own.some((fn) => at(fn.params))) return true;
    return own.length || NEVER_FILLED.test(name) ? false : null;
  }
  const own = world.functionsNamed(name);
  if (own.length) return own.some((fn) => at(fn.params));
  const is = phpFunction(name);
  return is ? fills(is, index) : null;
}

/** facts: what readScopes() gave for this file. world: createPhpWorld() */
export function checkPhpNames({ info, facts, world, project }, tell) {
  // includes/header.php expects the variables of a page. When no page loads it, nobody sees the mistake.
  const isLeftOver = PART.test(info.file.path) && !world.loadersOf(info).length;
  const hit = isLeftOver ? (rule, line, certainty, note, more) => tell(rule, line, 'potential', `${note}. No page loads this file`, more) : tell;
  const hasOtherPages = hasFrameworkPages(project);
  const around = world.aroundOf(info);
  const pageNames = new Set([...around.infos].flatMap((i) => [...i.pageNames]));
  const withFiles = new Set(facts.includes.map((i) => i.scope).filter((s) => s.kind !== 'page')); // What a file sets that is loaded inside of a function belongs to the function.
  const filled = new Map();
  const readBy = new Map();
  for (const scope of facts.scopes) {
    const names = new Set();
    const reads = [...scope.reads];
    for (const h of scope.handed) {
      const is = fillsVariable(h.call, h.index, world);
      if (is === false) reads.push({ name: h.name, line: h.line, use: h.isEntry ? 'entry' : 'value' });
      else names.add(h.name);
    }
    filled.set(scope, names);
    readBy.set(scope, reads);
  }
  const knows = (scope, name) => {
    for (let s = scope; s; s = s.parent) if (s.sets.has(name) || filled.get(s).has(name) || s.asked.has(name) || s.isOpen || withFiles.has(s) || (s.kind === 'page' && (pageNames.has(name) || world.globalsSet.has(name)))) return true;
    return false;
  };
  for (const scope of facts.scopes) {
    let outer = scope;
    while (outer.parent) outer = outer.parent;
    if (outer.kind === 'page' && (hasOtherPages || around.isUnclear)) continue;
    const told = new Set();
    for (const r of readBy.get(scope).toSorted((a, b) => a.line - b.line)) {
      if (told.has(r.name) || knows(scope, r.name)) continue;
      told.add(r.name);
      const isObject = readBy.get(scope).some((x) => x.name === r.name && x.use === 'object');
      const near = closest(r.name, [...outer.sets.keys(), ...(outer.kind === 'page' ? pageNames : [])]);
      const isOfPage = outer.kind !== 'page' && (pageNames.has(r.name) || world.isPageName(r.name));
      const field = outer.cls?.props.has(r.name) ? `The class has "$this->${r.name}"` : null;
      const where = outer.kind === 'closure' ? `The function in line ${outer.line} only knows it with use ($${r.name})` : `The function ${outer.name}() does not know it`;
      if (isOfPage && !near && !field) hit('undefined-name', r.line, 'confirmed', `"$${r.name}" belongs to the page. ${where}`, { ...OF_THE_PAGE, severity: isObject ? 'high' : 'medium' });
      else hit('undefined-name', r.line, 'confirmed', `"$${r.name}" never gets a value${field ? ` here. ${field}` : near ? `. There is "$${near}"` : ''}`, { ...NO_VALUE, severity: isObject ? 'high' : 'medium' });
    }
  }
  checkUnset({ info, facts, world, hasOtherPages, isUnclear: around.isUnclear }, hit);
  checkCalls({ info, facts, world, project }, hit);
}

function checkUnset({ info, facts, world, hasOtherPages, isUnclear }, hit) {
  const others = new Set(world.globalsSet);
  for (const i of world.aroundOf(info).infos) if (i !== info) for (const name of i.pageNames) others.add(name);
  const tools = {
    fills: (call, index) => fillsVariable(call, index, world),
    ends: (name, isMethod) => (isMethod ? world.methodsNamed(name) : world.functionsNamed(name)).some((fn) => fn.ends),
  };
  for (const scope of facts.scopes) {
    if (scope.kind === 'page' && (hasOtherPages || isUnclear)) continue;
    for (const x of unsetValues(scope, { ...tools, others: scope.kind === 'page' ? others : NOTHING })) {
      if (x.how === 'change') hit('value-not-set', x.line, 'confirmed', `"$${x.name}" has no starting value`, { severity: 'low' });
      else if (x.how === 'loop') hit('value-not-set', x.line, 'likely', `Only the loop in line ${x.from} gives "$${x.name}" a value. When it finds nothing, there is none`, { severity: 'low' });
      else hit('value-not-set', x.line, 'confirmed', `"$${x.name}" only gets a value inside of the condition in line ${x.from}`);
    }
  }
}
const NOTHING = new Set();

/** Whether every function and class of the app stands in the project: no framework, no packages, no missing file */
export function holdsEverything(world, project) {
  return world.isClosed ??= !hasFrameworkPages(project) && !world.infos.some((i) => i.lacksFile || i.setsLoader) && !/"require(?:-dev)?"\s*:\s*\{[^{}]*"[\w.-]+\/[\w.-]+"/.test(project.packageText) && !project.copied.some((c) => c.isSystem);
}

const LONG_ENOUGH = 6;
function checkCalls({ info, facts, world, project }, hit) {
  const isClosed = holdsEverything(world, project);
  const told = new Set();
  for (const c of facts.calls) {
    if (!c.name) continue;
    if (!c.isMethod && !c.isNew) {
      const own = world.functionsNamed(c.name);
      const is = own.length ? null : phpFunction(c.name);
      if (!own.length && !is) {
        if (told.has(c.name) || world.asksFor.has(c.name) || c.node.what.resolution !== 'uqn' || facts.importsFunctions?.has(c.name)) continue;
        told.add(c.name);
        const gone = GONE[c.name];
        if (gone) {
          hit('removed-function', c.line, 'confirmed', `${c.name}() is gone since PHP ${gone[0]}. ${gone[1]}`, { why: 'Newer versions of PHP no longer have these functions, so the page stops with an error.', fix: 'Use what the note next to each place says.' });
          continue;
        }
        if (ADDED.test(c.name)) continue;
        const written = c.node.what.name;
        const near = c.name.length >= LONG_ENOUGH ? closest(c.name, [...world.functionNames(), ...(isClosed ? phpFunctionNames() : [])].filter((n) => n.length >= LONG_ENOUGH)) : null;
        if (near) hit('undefined-name', c.line, isClosed ? 'confirmed' : 'likely', `There is no function ${written}(). It is called ${near}()`, NO_FUNCTION);
        else if (isClosed) hit('undefined-name', c.line, 'likely', `There is no function ${written}(), neither in the app nor in PHP`, NO_FUNCTION);
        continue;
      }
      if (c.isLoose) continue;
      if (is && (c.count < is.least || c.count > is.most)) hit('will-crash', c.line, 'confirmed', `${c.name}() ${amount(is.least, is.most)}, but gets ${c.count || 'none'}`);
      if (own.length === 1) tooFew(own[0], c, `${own[0].name}()`, hit);
    } else if (c.isNew && !c.isLoose) {
      const cls = world.classNamed(c.name);
      const make = cls && world.isWhole(cls) ? world.methodOf(cls, '__construct') : null;
      if (make) tooFew(make, c, `new ${cls.name}()`, hit);
    }
  }
  // $_POST[email], if ($role == admin)
  for (const b of facts.bareNames ?? []) {
    if (!/^[a-z_]\w*$/.test(b.name) || /^(?:true|false|null|self|static|parent|stdclass|array|iterable|object|mixed)$/i.test(b.name) || world.constants.has(b.name)) continue;
    hit('undefined-name', b.line, isClosed || b.isEntry ? 'confirmed' : 'likely', `The quotes around "${b.name}" are missing`, {
      title: 'The quotes around a word are missing', why: 'Without quotes, PHP looks for a constant with this name. There is none, so the page stops with an error since PHP 8.', fix: 'Put the word in quotes.', example: "$email = $_POST['email'];",
    });
  }
}

const NO_FUNCTION = { title: 'The code calls a function that does not exist', why: 'The page stops with "Call to undefined function" when it gets here.', fix: 'Correct the spelling, or write the function.', example: 'while ($row = mysqli_fetch_assoc($result)) { /* … */ }' };

export function amount(least, most) {
  const n = (x) => `${x} value${x === 1 ? '' : 's'}`;
  if (least === most) return most === 0 ? 'takes no values' : `needs ${n(least)}`;
  return most === Infinity ? `needs at least ${n(least)}` : `takes ${least} to ${most} values`;
}

export function tooFew(fn, call, name, hit) {
  const needed = fn.params.findLastIndex((p) => !p.hasDefault && !p.isRest) + 1;
  if (call.count < needed) hit('will-crash', call.line, 'confirmed', `${name} needs ${needed} value${needed === 1 ? '' : 's'}, but gets ${call.count || 'none'}`);
}
