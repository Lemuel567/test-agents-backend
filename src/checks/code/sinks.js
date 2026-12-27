// Where input does harm in Java, Kotlin, C#, Go, Ruby and Python: queries, commands, files, pages, addresses and code.
import { TYPED } from '../text/lookups.js';
import { brief, sureOfPage, VALUE_SPOT } from '../text/reading.js';
import { checkAlgorithm } from './algorithms.js';
import { checkFor, cleansFor, FORMATS, looksLikeQuery, shortPath } from './names.js';
import { createPythonHarm } from './python-harm.js';
import { filledIn, percentValues } from './python-texts.js';
import { searchesIn } from './searches.js';
import { holds } from './text.js';
import { each, isNumberType, pathOf, textOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

const SHELLS = /["'`](?:\/(?:usr\/)?bin\/)?(?:sh|bash|zsh|ash|cmd|cmd\.exe|powershell|powershell\.exe|pwsh)["'`]/i;
const TAG = /<\/?[a-z!][^>]*>?/i;
const NOT_PAGE = /application\/(?:json|xml|pdf|octet-stream)|text\/(?:plain|csv|xml)|MediaType\.(?:APPLICATION_JSON|TEXT_PLAIN)|\.json\b.{0,300}Content-Disposition/i;
const OWN_ADDRESS = /refer+er|UrlReferrer|\.(?:url|full_?path|original_url|path|Path|URL\.String\(\)|URL\.Path|RequestURI|getRequestURI\(\)|getRequestURL\(\)|getServletPath\(\)|GetDisplayUrl\(\)|GetEncodedUrl\(\)|RawUrl|Url)$/i;
const JVM = { java: true, kotlin: true };


// [call, which argument holds the path]
const FILES = {
  java: [[/^new (?:java\.io\.)?(?:File|FileInputStream|FileOutputStream|FileReader|FileWriter|RandomAccessFile|FileSystemResource|PrintWriter)\(\)$|^Paths\.get\(\)$|^Path\.of\(\)$|\.resolve\(\)$|^Files\.\w+\(\)$|\.(?:getResourceAsStream|getRealPath)\(\)$/, 'all']],
  csharp: [[/(?:^|\.)File\.(?:Read\w+|Open\w*|Delete|Copy|Move|Write\w+|Append\w+|Create\w*)\(\)$|^new (?:System\.IO\.)?(?:FileStream|StreamReader|StreamWriter|FileInfo|DirectoryInfo)\(\)$|(?:^|\.)Directory\.\w+\(\)$|(?:^|\.)PhysicalFile\(\)$|\.(?:WriteFile|TransmitFile|SaveAs)\(\)$/, 0]],
  go: [[/^(?:os|ioutil)\.(?:Open|OpenFile|Create|ReadFile|WriteFile|Remove|RemoveAll|ReadDir|Mkdir\w*|Rename)\(\)$/, 0], [/^http\.ServeFile\(\)$/, 2], [/^(?:c|ctx|gc)\.(?:File|FileAttachment|SendFile|Download|Attachment)\(\)$/, 0], [/\.(?:SaveUploadedFile|SaveFile)\(\)$/, 1]],
  ruby: [[/^(?:File|IO|Dir|FileUtils|Pathname|CSV)\.(?:open|read|readlines|new|delete|unlink|write|binread|binwrite|foreach|rm\w*|cp|mv|mkdir\w*|glob|entries|children)\(\)$|^(?:send_file|open|load|require|require_relative)\(\)$/, 'all']],
  python: [[/^(?:(?:io|codecs|aiofiles|gzip|bz2|builtins)\.)?open\(\)$|^(?:flask\.)?send_file\(\)$|^(?:FileResponse|FileSystemStorage)\(\)$|^os\.(?:remove|unlink|listdir|rename|open|scandir|walk|rmdir|makedirs|mkdir)\(\)$|^shutil\.(?:copy|copy2|copyfile|copytree|move|rmtree|make_archive|unpack_archive|chown)\(\)$|^(?:zipfile\.)?ZipFile\(\)$|^tarfile\.open\(\)$/, 0]],
};
FILES.kotlin = [...FILES.java, [/^(?:File|FileInputStream|FileReader)\(\)$/, 'all']];

const REDIRECTS = {
  java: [[/\.sendRedirect\(\)$|^new RedirectView\(\)$|(?:^|\.)(?:redirect|respondRedirect|seeOther|temporaryRedirect|location)\(\)$/, 0]],
  csharp: [[/(?:^|\.)(?:Redirect|RedirectPermanent|RedirectPreserveMethod\w*)\(\)$|^new RedirectResult\(\)$/, 0]],
  go: [[/^http\.Redirect\(\)$/, 2], [/^(?:c|ctx|gc|ec)\.Redirect\(\)$/, 'all']],
  ruby: [[/^(?:redirect_to|redirect)\(\)$/, 0]],
  python: [[/^(?:flask\.|bottle\.|shortcuts\.)?redirect\(\)$|^(?:http\.)?HttpResponse(?:Permanent)?Redirect\(\)$|(?:^|\.)RedirectResponse\(\)$|^self\.redirect\(\)$|^web\.HTTP(?:Found|SeeOther|MovedPermanently|TemporaryRedirect)\(\)$/, 0]],
};
REDIRECTS.kotlin = REDIRECTS.java;

const ADDRESSES = {
  java: [[/^new (?:java\.net\.)?UR[LI]\(\)$|^URI\.create\(\)$/, 0, /open(?:Stream|Connection)|getContent\(|ImageIO|HttpClient|HttpRequest|restTemplate|IOUtils|copyURLToFile|readFrom/], [/(?:^|\.)(?:getForObject|getForEntity|postForObject|postForEntity|exchange)\(\)$|^Jsoup\.connect\(\)$|^new Http(?:Get|Post|Put|Delete)\(\)$|(?:^|\.)uri\(\)$/, 0], [/\.url\(\)$/, 0, /okhttp|Request\.Builder/]],
  csharp: [[/\.(?:GetAsync|GetStringAsync|GetStreamAsync|GetByteArrayAsync|PostAsync|PutAsync|DownloadString\w*|DownloadData\w*|DownloadFile\w*|OpenRead\w*|UploadString\w*|GetFromJsonAsync|PostAsJsonAsync)\(\)$|(?:^|\.)WebRequest\.Create\w*\(\)$/, 0], [/^new HttpRequestMessage\(\)$/, 1]],
  go: [[/^http\.(?:Get|Post|PostForm|Head)\(\)$|(?:^|\.)\w*[cC]lient\.(?:Get|Post|Head|PostForm)\(\)$/, 0], [/^http\.NewRequest\(\)$/, 1], [/^http\.NewRequestWithContext\(\)$/, 2]],
  ruby: [[/^Net\.HTTP\.\w+\(\)$|^URI\.open\(\)$|^(?:HTTParty|Faraday|RestClient|Excon|Typhoeus|HTTP|OpenURI|Down)\.\w+\(\)$/, 0]],
  python: [
    [/^(?:requests|httpx)\.(?:get|post|put|patch|delete|head|options|stream)\(\)$|^(?:urllib\d?\.)?(?:request\.)?(?:urlopen|urlretrieve)\(\)$|^urllib\d?\.(?:request\.)?Request\(\)$|^httpx\.(?:Async)?Client\(\)\.(?:get|post|put|patch|delete|head)\(\)$|^requests\.[sS]ession\(\)\.(?:get|post|put|patch|delete|head)\(\)$/, 0],
    [/^(?:self\.)?_?(?:session|client)\.(?:get|post|put|patch|delete|head)\(\)$/, 0, /httpx|aiohttp|requests/],
    [/^(?:requests|httpx)\.request\(\)$/, 1], [/^(?:self\.)?_?(?:session|client)\.request\(\)$/, 1, /httpx|aiohttp|requests/],
  ],
};
ADDRESSES.kotlin = [...ADDRESSES.java, [/^\w*[cC]lient\.(?:get|post|request)\(\)$/, 0], [/^URL\(\)$/, 0, /readText|open(?:Stream|Connection)|readBytes/]];

const QUERIES = {
  java: [[/\.(?:executeQuery|executeUpdate|executeLargeUpdate|execute|addBatch|prepareStatement|prepareCall|createQuery|createNativeQuery|createSQLQuery|queryForObject|queryForList|queryForMap|queryForRowSet|queryForStream|query|update|batchUpdate|rawQuery|execSQL)\(\)$/, 0]],
  csharp: [[/^new (?:[\w.]+\.)?\w*(?:Sql|SQL|Sqlite|SQLite|MySql|Npgsql|Oracle|OleDb|Odbc)\w*(?:Command|Adapter)\(\)$|^(?!new ).*\.(?:FromSqlRaw|ExecuteSqlRaw\w*|SqlQueryRaw|ExecuteSqlCommand\w*|SqlQuery|Query|QueryAsync|QueryFirst\w*|QuerySingle\w*|Execute|ExecuteAsync|ExecuteScalar\w*|ExecuteReader\w*)\(\)$|^SqlHelper\.\w+\(\)$/, 0]],
  go: [[/\.(?:Query|QueryRow|Queryx|QueryRowx|Exec|MustExec|Prepare|Raw|Where|Order|Having|Joins|Group)\(\)$/, 0], [/\.(?:Query|QueryRow|Exec|Prepare)Context\(\)$/, 1]],
  ruby: [[/\.(?:where|not|find_by_sql|order|reorder|having|joins|group|pluck|exists\?|select|from|execute|exec_query|select_all|select_rows|select_value|select_one|count_by_sql|delete_all|update_all|destroy_all|find_by|calculate|sum|average|minimum|maximum|lock)\(\)$|^(?:where|order|find_by_sql|joins|having|group|select)\(\)$/, 0]],
  python: [[/\.(?:execute|executemany|executescript|execute_sql|raw|exec_driver_sql)\(\)$|^(?:(?:sqlalchemy|sa|db)\.)?(?:text|literal_column)\(\)$|^RawSQL\(\)$|(?:^|\.)read_sql(?:_query)?\(\)$|^(?:psycopg\d?\.)?sql\.SQL\(\)$/, 0]],
};
QUERIES.kotlin = QUERIES.java;
// Names of calls that say nothing about a database by themselves
const ANY_QUERY = { java: /\.(?:execute|query|update|batchUpdate)\(\)$/, csharp: /\.(?:Query|QueryAsync|QueryFirst\w*|QuerySingle\w*|Execute|ExecuteAsync)\(\)$/ };
ANY_QUERY.kotlin = ANY_QUERY.java;
const DATABASE_NAME = /jdbc|template|statement|stmt|^st$|^ps$|conn|database|db|^em$|entityManager|dao|^tx$|transaction|session|runner|handle|sql|jooq|dsl|^ctx$|repo|^cn$|^c$|dapper/i;
const SAFE_QUERY = /(?:FromSqlInterpolated|ExecuteSqlInterpolated\w*|FromSql|ExecuteSql(?:Async)?|SqlQuery)\(\)$/; // C#: these turn {x} into a parameter.

const RUNS_CODE = {
  java: [[/\.eval\(\)$|^new GroovyShell\(\)\.\w+\(\)$|\.evaluate\(\)$/, 0, 'code-from-input', /ScriptEngine|Groovy|javax\.script|Nashorn|MVEL|JexlEngine/], [/\.parseExpression\(\)$|^Ognl\.\w+\(\)$|^MVEL\.\w+\(\)$/, 0, 'code-from-input'], [/^Class\.forName\(\)$|\.loadClass\(\)$/, 0, 'code-from-input'], [/^Velocity\.evaluate\(\)$|(?:^|\.)evaluate\(\)$/, 3, 'template-injection', /Velocity/], [/^new Template\(\)$/, 1, 'template-injection', /freemarker/]],
  csharp: [[/^CSharpScript\.\w+\(\)$|^(?:System\.)?Activator\.CreateInstance\(\)$|^Type\.GetType\(\)$|^Assembly\.Load\w*\(\)$/, 0, 'code-from-input'], [/Razor\w*(?:\.\w+)*\.(?:Parse|RunCompile|Compile\w*)\(\)$/, 0, 'template-injection']],
  go: [[/^template\.New\(\)(?:\.\w+\(\))*\.Parse\(\)$|^template\.Must\(\)$/, 0, 'template-injection'], [/\.(?:RunString|RunScript|Eval|DoString|Run)\(\)$/, 0, 'code-from-input', /dop251\/goja|robertkrimen\/otto|gopher-lua|traefik\/yaegi|v8go/]],
  ruby: [[/^(?:eval|instance_eval|class_eval|module_eval)\(\)$|\.(?:instance_eval|class_eval|module_eval|eval)\(\)$|\.(?:send|public_send|__send__|const_get)\(\)$|^(?:send|public_send)\(\)$/, 0, 'code-from-input'], [/^ERB\.new\(\)$|^(?:Slim|Haml|Liquid)\.\w+\.(?:new|parse)\(\)$/, 0, 'template-injection']],
  python: [[/^(?:flask\.)?render_template_string\(\)$|^(?:jinja2\.|(?:tornado\.)?template\.|mako\.template\.)?Template\(\)$|(?:^|\.)from_string\(\)$/, 0, 'template-injection', /^(?![\s\S]*(?:\bfrom\s+string\s+import\b[^\n]*\bTemplate\b|\b\w*Sandbox\w*Environment\b))/]],
};
RUNS_CODE.kotlin = RUNS_CODE.java;

// Text that becomes a search in MongoDB: [call, argument]
const TEXT_SEARCHES = {
  java: [[/(?:^|\.)(?:BasicDBObject|Document|BsonDocument|JSON)\.parse\(\)$|^new (?:BasicQuery|BasicUpdate)\(\)$/, 0]],
  kotlin: [[/(?:^|\.)(?:BasicDBObject|Document|BsonDocument|JSON)\.parse\(\)$|^(?:BasicQuery|BasicUpdate)\(\)$/, 0]],
  csharp: [[/(?:^|\.)BsonDocument\.Parse\(\)$|^new JsonFilterDefinition\w*\(\)$/, 0]],
  go: [[/^bson\.UnmarshalExtJSON\(\)$/, 0]],
  ruby: [],
  python: [],
};
const USES_MONGO = /mongo|bson|BasicDBObject|\bBasicQuery\b/i;

const SEARCHES = /\.(?:Find|FindOne|FindOneAnd\w+|UpdateOne|UpdateMany|DeleteOne|DeleteMany|CountDocuments|find|findOne|updateOne|updateMany|deleteOne|deleteMany|countDocuments)\(\)$/;

const READS_OBJECTS = {
  java: /^new ObjectInputStream\(\)$|\.fromXML\(\)$|^new Yaml\(\)\.load\w*\(\)$|(?:^|\.)yaml\.load\w*\(\)$|^new XMLDecoder\(\)$|\.deserialize\(\)$/,
  csharp: /^new (?:BinaryFormatter|SoapFormatter|LosFormatter|NetDataContractSerializer|ObjectStateFormatter)\(\)\.Deserialize\(\)$/,
  ruby: /^(?:Marshal\.(?:load|restore)|(?:YAML|Psych)\.(?:load|unsafe_load|load_stream)|Oj\.load)\(\)$/,
};
READS_OBJECTS.kotlin = READS_OBJECTS.java;

const SESSION_ENTRY = /(?:^|\.)(?:\w*[sS]ession|getSession\(\))\.(?:setAttribute|putValue|SetString|SetInt32|Set)\(\)$/;

// _environment = OwnEnvironment(…), where class OwnEnvironment(SandboxedEnvironment) may be in another file
const inSandbox = (name, project) => project.ask(`sandbox ${name}`, (text) => {
  const made = new RegExp(`\\b${name.replace(/\W/g, '')}\\s*(?::[^=\\n]{1,60})?=\\s*(?:\\w+\\.)*(\\w+)\\(`).exec(text)?.[1];
  return Boolean(made) && (/Sandbox/.test(made) || new RegExp(`\\bclass\\s+${made}\\s*\\([^)]*Sandbox`).test(text));
});
const isLooseText = (v) => v.kind === 'text' || v.kind === 'num' || v.kind === 'sym' || v.kind === 'block';
const isFixed = (v) => isLooseText(v) ? !v.parts?.some((p) => typeof p !== 'string') : v.kind === 'name' && /^[A-Z][A-Z0-9_]+$/.test(v.steps.at(-1)?.name ?? v.name);
// Python: settings.X, app.config["X"], os.environ["X"]. And calls whose result only changes when their values do.
const OWN_SETTING = /^(?:self\.)?(?:settings|config|conf|(?:current_)?app\.config|os\.environ|environ|os\.getenv\(\)|os\.path\.dirname\(\)|sys\.(?:executable|prefix|argv)|tempfile\.\w+\(\)|__file__|os\.getcwd\(\)|os\.getpid\(\)|(?:datetime\.)*(?:now|today|utcnow)\(\)|time\.\w+\(\)|True|False|None)(?![\w(])/;
const SAME_FOR_SAME = /^(?:_|(?:\w+\.)?(?:n|p|np|lazy_|u)?gettext(?:_lazy|_noop)?|str|repr|format|bytes|dict|list|tuple|sorted|""\.format|""\.join|(?:os\.)?path\.\w+|(?:pathlib\.)?Path|shlex\.(?:quote|join|split)|dedent|textwrap\.dedent|compile|ast\.\w+)\(\)(?:\.\w+\(\))*$/;

export function checkSinks(s, env, hit) {
  const { info, lang, fn, text, inputsIn, checked } = env;
  const seq = valuesOf(s, info);
  const line = (v) => info.file.lineAt(v.s);
  const bad = (list, use) => inputsIn(list).find((x) => !x.safeFor.has(use) && !checked(x));
  const python = lang === 'python' ? createPythonHarm({ env, hit, line, bad, upTo, changes, command, path: (from, v) => pathPart(from, v) }) : null;
  // Python's own web server: self.path is the address, but parse_qs(urlparse(self.path).query) is what visitors add to it.
  const isOwnAddress = (from) => OWN_ADDRESS.test(from) && !(from === 'self.path' && /\bparse_qsl?\(|\bsplit\(\s*["']\?/.test(info.text));
  const pick = (args, which) => (which === 'all' ? args.filter((a) => !a.label) : [args.filter((a) => !a.label)[which]]).filter(Boolean);

  queries(seq, null);
  each(seq, (v, list, outer) => {
    for (let n = 0; n <= v.steps.length; n++) {
      const step = n === 0 ? v : v.steps[n - 1];
      const isProperty = lang === 'ruby' && n > 0 && !step.index && !step.args;
      if (!step.args && !isProperty) continue;
      const path = shortPath(pathOf(v, n).replace(/::/g, '.'), lang);
      check(path, step, v, n, list, outer, isProperty);
    }
    if (v.kind === 'text' && v.word.v === '`' && lang === 'ruby') command(v, [Object.assign([v], { label: null })], '`…`');
  });
  assigned(seq);
  answered();

  // --- Queries, and searches in directories (LDAP) and XML files (XPath), that are built from text ---
  function queries(list, outer, step = null, v = null) {
    for (let k = 0; k < list.length; k++) {
      const t = list[k];
      if (t.op !== undefined) continue;
      if (t.kind === 'text') {
        const plain = plainOf(t.word, '1');
        if (looksLikeQuery(plain) || (python && isPiece(plain, v, step))) built(t, list, k, step, v);
        else for (const look of searchesIn(info)) if (look.shape.test(plain)) searches(look, t, holesOf(t, list, k, step, v));
      }
      for (const a of t.args ?? []) queries(a, t, t, t);
      for (const p of t.parts ?? []) if (typeof p !== 'string') queries(p, t);
      t.steps.forEach((x) => {
        for (const a of x.args ?? []) queries(a, t, x, t);
        for (const a of x.index ?? []) queries(a, t);
      });
    }
  }

  // SQLAlchemy: text("name = '%s'") is a part of a query.
  function isPiece(plain, v, step) {
    return step === v && v?.name === 'text' && /\b\w+\s*(?:=|<|>|\blike\b|\bin\b)/i.test(plain) && /\bfrom\s+sqlalchemy[\w.]*\s+import\b[^\n]*\btext\b/.test(info.text);
  }

  // The values that become part of a text, each with the text in front of it.
  function holesOf(t, list, k, step, v) {
    const holes = [];
    let plain = '';
    for (const p of t.parts) if (typeof p === 'string') plain += p; else holes.push({ seq: p, before: plain });
    const path = v && step ? pathOf(v, step === v ? 0 : v.steps.indexOf(step) + 1) : '';
    if (lang === 'csharp' && holes.length && SAFE_QUERY.test(path)) return [];
    for (let i = k + 1; i < list.length && list[i].op === '+'; i += 2) {
      const next = list[i + 1];
      if (!next || next.op !== undefined) break;
      if (next.kind === 'text') plain += plainOf(next.word);
      else holes.push({ seq: [next], before: plain });
    }
    if (list[k + 1]?.op === '%' && lang === 'ruby') holes.push({ seq: list.slice(k + 2), before: plain.split(/%[sd]/)[0] });
    if (python) {
      const own = t.steps[0]?.name === 'format' ? t.steps[0].args : null;
      const filled = own ? filledIn(plain, '{', own) : list[k + 1]?.op === '%' && list[k + 2] ? filledIn(plain, '%', percentValues([list[k + 2]])) : [];
      return [...holes, ...filled.filter((p) => !p.isNumber).map((p) => ({ seq: p.seq, before: p.before ?? plain }))];
    }
    if (FORMATS.test(path)) {
      const spots = plain.split(/%[-\d.]*[svdq]|\{\d+[^}]{0,40}\}/);
      const others = step.args.filter((a) => a !== list && !(a.length === 1 && a[0].kind === 'text' && a[0] === t));
      const from = step.args.indexOf(list) + 1;
      step.args.slice(from).forEach((a, i) => others.includes(a) && holes.push({ seq: a, before: spots.slice(0, i + 1).join('x') }));
    }
    const own = t.steps.findIndex((x) => /^(format|formatted)$/.test(x.name) && x.args);
    if (own >= 0) t.steps[own].args.forEach((a, i) => holes.push({ seq: a, before: plain.split(/%[-\d.]*[svdq]/).slice(0, i + 1).join('x') }));
    if (v && step && /^(append|Append|insert)$/.test(step.name)) for (const x of v.steps.slice(v.steps.indexOf(step) + 1)) if (/^append$/i.test(x.name) && x.args?.[0]) { // text.append("… = ").append(id)
      if (x.args[0][0]?.kind === 'text' && x.args[0].length === 1) plain += plainOf(x.args[0][0].word);
      else holes.push({ seq: x.args[0], before: plain });
    }
    return holes;
  }

  function searches({ rule, spot }, t, all) {
    const holes = all.filter((h) => spot.test(h.before));
    const found = holes.map((h) => inputsIn(h.seq).find((x) => !x.safeFor.has('search') && !staysIn(h, x, 'search') && !checked(x))).find(Boolean);
    if (found) hit(rule, line(t), 'likely', `${env.name(found)} becomes part of the question`);
    else {
      const weak = holes.find((h) => changes(h.seq) && !isCleaned(h.seq, 'search', h) && TYPED.test(textOfAll(h.seq)));
      if (weak) hit(rule, line(t), 'potential', `${brief(textOfAll(weak.seq))} becomes part of the question`);
    }
  }
  function textOfAll(list) {
    return info.text.slice(list.find((x) => x.op === undefined).s, list.findLast((x) => x.op === undefined).e);
  }
  // Made harmless for this use
  function isCleaned(list, use, hole = null) {
    const own = inputsIn(list);
    if (own.length) return own.every((x) => x.safeFor.has(use) || (hole && staysIn(hole, x, use)));
    return list.every((x) => x.op !== undefined || isLooseText(x) || cleansFor(pathOf(x), lang).includes(use));
  }
  // Between quotes, a value without quotes stays a value.
  function staysIn(hole, input, use) {
    return (input.safeFor.has('quoted') || (use === 'sql' && input.safeFor.has('doubled'))) && /['"]%?\s*$/.test(hole.before);
  }

  function built(t, list, k, step, v) {
    const holes = holesOf(t, list, k, step, v);
    if (!holes.length) return;
    const found = holes.map((h) => inputsIn(h.seq).find((x) => !x.safeFor.has('sql') && !staysIn(h, x, 'sql') && !checked(x))).find(Boolean);
    if (found) hit('sql-injection', line(t), 'likely', `${env.name(found)} goes into the query`);
    else {
      const weak = holes.find((h) => VALUE_SPOT.test(h.before) && changes(h.seq) && !isCleaned(h.seq, 'sql'));
      if (weak) hit('sql-string-building', line(t), /['"]%?\s*$/.test(weak.before) ? 'likely' : 'potential', `${brief(textOfAll(weak.seq))} is joined into the query`);
    }
  }

  // Whether a value can be something else each time: not a constant, a number or a "?".
  function changes(list) {
    return list.some((x) => {
      if (x.op !== undefined || isFixed(x) || env.fixedOf([x])) return false;
      if (python) {
        const path = pathOf(x);
        if (OWN_SETTING.test(path) || /^(?:int|float|len|bool|round|abs)\(\)$/.test(path)) return false;
        if (x.kind === 'text') return x.parts.some((p) => typeof p !== 'string' && changes(p)) || x.steps.some((step) => step.args?.some(changes));
        if (x.kind === 'group' && !x.steps.length) return x.args.some(changes);
        if (SAME_FOR_SAME.test(path)) return [x, ...x.steps].some((step) => step.args?.some(changes));
      }
      if (x.cast && isNumberType(x.cast)) return false;
      if (x.kind === 'name' && !x.args && !x.steps.length && isNumberType(env.typeOf(x.name))) return false;
      if (/(?:^|\.)(?:join|Join|repeat|\w*[pP]laceholders?|size|length|\w+Name|\w*TABLE\w*|quote\w*|sanitize\w*|to_i|toString\(\)\.length)(?:\(\))?$|^(?:this\.)?\w*(?:[tT]able|[cC]olumns?|[sS]chema|[lL]imit|[oO]ffset|[pP]refix)\w*$/.test(pathOf(x))) return false;
      const known = x.kind === 'name' && !x.args && !x.steps.length ? new RegExp(`\\b${x.name.replace(/\W/g, '')}\\s*=\\s*(?:["'?][^"'\\n]*["']|\\d[\\d_]*(?:\\.\\w+)*|(?:Time|Date|DateTime)\\.(?:now|current|today)(?:\\.\\w+)*)\\s*[;\\n]`).test(text) : false; // Also 90.days.ago
      return !known;
    });
  }

  // --- Calls ---
  function check(path, step, v, n, list, outer, isProperty) {
    const args = step.args ?? [];
    if (isProperty) {
      if (/\.html_safe$/.test(path)) page(v, [{ value: v, upTo: n - 1 }]);
      else if (/\.(?:constantize|safe_constantize)$/.test(path)) {
        const from = upTo(v, n - 1).find((x) => !checked(x));
        if (from) hit('code-from-input', line(v), 'likely', `${env.name(from)} decides which code runs`);
      }
      return;
    }
    if (python) python.call(path, step, v, n);
    if (!args.length && !/html_safe|constantize/.test(path)) return;
    const own = () => env.find(v, n).length > 0;
    for (const [re, which] of QUERIES[lang]) {
      if (!re.test(path) || own()) continue;
      let [arg] = pick(args, which);
      if (!arg || arg.label) continue;
      if (arg.length === 1 && arg[0].kind === 'group' && arg[0].name === '[') arg = arg[0].args[0] ?? arg;
      if (lang === 'ruby' && (arg[0]?.kind === 'group' || arg[0]?.op === 'label' || arg[0]?.kind === 'block')) continue;
      if (lang === 'go' && arg.some((x) => x.kind === 'new' || x.op === 'ref')) continue;
      const from = bad(arg, 'sql');
      if (!from || from.isObject || (from.isWhole && lang !== 'ruby') || (ANY_QUERY[lang]?.test(path) && !isDatabase(v, n, arg))) continue;
      const isPlain = lang === 'ruby' && /(?:order|reorder|pluck|select|group|sum|average|minimum|maximum|calculate)\(\)$/.test(path) && arg.length === 1 && arg[0].kind !== 'text';
      const isWhole = lang === 'ruby' && /(?:where|find_by|exists\?|not)\(\)$/.test(path) && arg.length === 1 && arg[0].kind === 'name';
      hit('sql-injection', line(v), isPlain || isWhole ? 'potential' : 'likely', `${env.name(from)} goes into the query`);
    }
    if (!python) commands(path, args, v, own);
    if (JVM[lang]) checkAlgorithm(path, args, v, env, hit);
    if (SEARCHES.test(path) && /mongo|bson/i.test(info.text)) { // Mongo: { "name": { "$ne": "" } } sent in place of a name
      const from = args.map((a) => bad(a, 'code')).find((x) => x?.isWhole && !x.isObject && /^(?:primitive\.|bson\.)[MD]$|^map\[|^interface|^Map<|Document$|^JObject$/.test(x.type ?? ''));
      if (from) hit('nosql-injection', line(v), 'likely', `${env.name(from)} goes into the search as it was sent`);
    }
    if (TEXT_SEARCHES[lang].length && (info.usesMongo ??= USES_MONGO.test(info.text))) for (const [re, which] of TEXT_SEARCHES[lang]) {
      const from = re.test(path) ? pick(args, which).map((a) => bad(a, 'code')).find(Boolean) : null;
      if (from) hit('nosql-injection', line(v), 'likely', `${env.name(from)} becomes part of the search`);
    }
    for (const [re, which] of FILES[lang]) {
      if (!re.test(path) || own()) continue;
      const from = pick(args, which).filter((a) => !(a.length === 1 && a[0].kind === 'name' && !a[0].args && !a[0].steps.length && /(?:Stream|Reader|Writer)$|^byte\[\]$/.test(env.typeOf(a[0].name)))).map((a) => bad(a, 'file')).find((x) => x && !/\b(?:Body|InputStream|getInputStream\(\)|getReader\(\)|body|raw_post)$/.test(x.from) && !/Stream$/.test(x.type ?? ''));
      pathPart(from, v);
    }
    if (lang === 'ruby' && path === 'render()') {
      const file = args.find((a) => /^(file|template|partial|action)$/.test(a.label ?? '')) ?? (args[0] && !args[0].label ? args[0] : null);
      const from = file && bad(file, 'file');
      if (from && !holds(fn, checkFor('file', lang))) hit('path-traversal', line(v), 'likely', `${env.name(from)} decides which file is shown`);
      const inline = args.find((a) => a.label === 'inline');
      const part = inline && bad(inline, 'code');
      if (part) hit('template-injection', line(v), 'likely', `${env.name(part)} becomes part of the template`);
      const html = args.find((a) => /^(html|body)$/.test(a.label ?? ''));
      if (html) page(v, [{ seq: html }]);
    }
    for (const [re, which] of REDIRECTS[lang]) {
      if (!re.test(path) || own()) continue;
      const from = pick(args, which).map((a) => bad(a, 'url')).find((x) => x && !OWN_ADDRESS.test(x.from));
      if (from && !from.isWhole && !holds(fn, checkFor('url', lang))) hit('open-redirect', line(v), 'likely', `${env.name(from)} decides where visitors are sent`);
    }
    if (JVM[lang] && /\.(?:setHeader|addHeader)\(\)$/.test(path) && args[0]?.[0]?.kind === 'text' && /^location$/i.test(plainOf(args[0][0].word)) && args[1]) {
      const from = bad(args[1], 'url');
      if (from && !holds(fn, checkFor('url', lang))) hit('open-redirect', line(v), 'likely', `${env.name(from)} decides where visitors are sent`);
    }
    for (const [re, which, needs] of ADDRESSES[lang]) {
      if (!re.test(path) || (needs && !holds(fn, needs)) || own()) continue;
      const from = pick(args, which).map((a) => bad(a, 'link')).find(Boolean);
      if (from && lang === 'csharp' && !opensAddress(v, n, args[which])) continue;
      if (from && !from.isWhole && !isOwnAddress(from.from) && !holds(fn, checkFor('link', lang))) hit('ssrf', line(v), from.by ? 'potential' : 'likely', `${env.name(from)} decides which address is opened`);
    }
    for (const [re, which, rule, needs] of RUNS_CODE[lang]) {
      if (!re.test(path) || (needs && !needs.test(info.text)) || own()) continue;
      const from = pick(args, which).map((a) => bad(a, 'code')).find(Boolean);
      if (lang === 'python' && n && /from_string\(\)$/.test(path) && inSandbox(v.name, env.app.project)) continue;
      if (from) hit(rule, line(v), 'likely', `${env.name(from)} ${rule === 'template-injection' ? 'becomes part of the template' : /forName|loadClass|GetType|CreateInstance|send|const_get/.test(path) ? 'decides which code runs' : 'is run as code'}`);
    }
    if (READS_OBJECTS[lang]?.test(path) || (lang === 'csharp' && /\.Deserialize\(\)$/.test(path) && /^(?:BinaryFormatter|SoapFormatter|LosFormatter|NetDataContractSerializer|ObjectStateFormatter)$/.test(env.typeOf(v.name)))) {
      const from = args.map((a) => bad(a, 'data')).find(Boolean);
      if (from) hit('unsafe-deserialization', line(v), 'likely', `${env.name(from)} is turned into objects. This can run code hidden in the data`);
    }
    if (SESSION_ENTRY.test(path) && args.length === 2 && !own()) sessionEntry(args[0], v);
    pages(path, args, v);
  }

  // Other things have calls named query() and execute() too: searchBuilder.query(keyword), payments.execute(request)
  function isDatabase(v, n, arg) {
    const name = arg.length === 1 && arg[0].kind === 'name' && !arg[0].args && !arg[0].steps.length ? env.typeOf(arg[0].name) : '';
    if (name && name !== 'var' && !/^(?:final\s+)?(?:String\w*|string|Object|CharSequence|Text|val)\??$/.test(name)) return false;
    const on = n === 0 ? '' : n === 1 ? v.name : v.steps[n - 2].name;
    const type = n === 1 && v.kind === 'name' && !v.args ? env.typeOf(v.name) : '';
    return n === 0 || DATABASE_NAME.test(type || on) || (arg[0]?.kind === 'text' && looksLikeQuery(plainOf(arg[0].word, '1')));
  }

  function pathPart(from, v) {
    if (from && !holds(fn, checkFor('file', lang))) hit('path-traversal', line(v), from.by ? 'potential' : 'likely', `${env.name(from)} is part of the file path`);
  }

  // C#: client.GetAsync(url), and not cache.GetAsync<string>(key) or File.OpenRead(path)
  function opensAddress(v, n, arg) {
    if (n === 0) return true;
    const on = n === 1 ? v.name : v.steps[n - 2].name;
    const type = n === 1 && v.kind === 'name' && !v.args ? env.typeOf(v.name) : '';
    if (/^(?:File|FileInfo|FileSystem|IFileSystem|Directory)$/.test(type || on)) return false;
    if (!/^(?:Get|Post|Put)(?:Async|String|Stream|Byte|From|AsJson)|^OpenRead/.test(v.steps[n - 1].name)) return true;
    return /http|client|web|rest|api|proxy|fetch|flurl/i.test(`${type} ${on}`) || /(?:url|uri|link|address|endpoint|href)$/i.test(pathOf(arg?.findLast((x) => x.op === undefined) ?? { name: '', steps: [] }));
  }

  function sessionEntry(name, v) {
    const from = name.length === 1 || name[0]?.parts?.length < 2 ? bad(name, 'code') : null;
    if (from) hit('session-entry-from-input', line(v), 'likely', `${env.name(from)} decides which entry is written`);
  }

  function upTo(v, n) {
    return env.inputsOf({ ...v, steps: v.steps.slice(0, n), paths: null });
  }

  // --- Commands ---
  function commands(path, args, v, own) {
    if (JVM[lang]) {
      const isRun = /^(?:Runtime\.getRuntime\(\)|\w+)\.exec\(\)$/.test(path) && /Runtime/.test(info.text);
      if (isRun && !own()) {
        command(v, args.slice(0, 1), path); // exec(command, settings, folder)
        const from = args[1] && bad(args[1], 'shell');
        if (from) hit('command-injection', line(v), 'likely', `${env.name(from)} goes into the settings of the command`);
      } else if ((/^new ProcessBuilder\(\)$|^ProcessBuilder\(\)$/.test(path) || (/\.command\(\)$/.test(path) && /ProcessBuilder/.test(info.text))) && !own()) command(v, args, path);
    } else if (lang === 'csharp') {
      if (/(?:^|\.)Process\.Start\(\)$|^new (?:System\.Diagnostics\.)?ProcessStartInfo\(\)$/.test(path)) command(v, args, path);
    } else if (lang === 'go') {
      if (/^exec\.Command\(\)$|^syscall\.Exec\(\)$/.test(path)) command(v, args, path);
      else if (/^exec\.CommandContext\(\)$/.test(path)) command(v, args.slice(1), path);
    } else if (/^(?:Kernel\.)?(?:system|exec|spawn)\(\)$|^(?:IO\.popen|Open3\.\w+|Process\.spawn|PTY\.spawn)\(\)$/.test(path)) command(v, args, path);
  }

  function command(v, all, path, isShell = null) {
    const args = all.filter((a) => !a.label || /^(Arguments|FileName)$/.test(a.label));
    if (!args.length) return;
    const listed = args.length === 1 && args[0].length === 1 && ((args[0][0].kind === 'group' && args[0][0].name !== '(') || (args[0][0].kind === 'new' && args[0][0].isList) || /^(?:Arrays\.asList|List\.of|listOf|arrayOf)\(\)$/.test(pathOf(args[0][0]))) ? args[0][0].args ?? args[0][0].steps[0].args : null;
    const places = args.length === 1 && !listed ? env.placesOf(args[0]) : null; // List<String> command, filled one by one
    const words = listed ?? places ?? args;
    const badIn = (word) => (places ? word.inputs.find((x) => !x.safeFor.has('shell')) : bad(word, 'shell'));
    const usesShell = isShell || holds(fn, SHELLS);
    const from = words.map(badIn).find(Boolean);
    if (from) {
      const first = badIn(words[0]);
      // A fixed program with separate arguments does not go through a shell.
      if (words.length > 1 && !first && !usesShell && lang !== 'csharp') return;
      hit('command-injection', line(v), usesShell || first || lang !== 'csharp' ? 'likely' : 'potential', `${env.name(from)} goes into the command`);
    } else if (!places && (words.length === 1 || usesShell)) {
      if (python && !isShell) return;
      const weak = words.find((a) => (python || a.length > 1 || a[0]?.parts?.length > 1) && !(lang === 'ruby' && a.length === 2 && a[0]?.op === '*') && changes(python ? a : a.flatMap((x) => (x.parts ? x.parts.filter((p) => typeof p !== 'string').flat() : [x]))));
      if (weak && !/^new /.test(path)) hit('command-string-building', line(v), 'potential', `${brief(info.text.slice(weak.s ?? v.s, weak.e ?? v.e))} is run as a command`);
    }
  }

  // --- Pages ---
  function pages(path, args, v) {
    if (python || holds(fn, NOT_PAGE)) return;
    if (JVM[lang]) {
      const isPage = /\.getWriter\(\)\.(?:print\w*|write|append|format)\(\)$|^(?:out|writer|pw|printWriter)\.(?:print\w*|write|append|format)\(\)$/.test(path);
      if (isPage && /HttpServlet|HttpServletResponse|JspWriter/.test(info.text)) page(v, args.map((seq) => ({ seq })), /text\/html/.test(info.text) || holds(fn, TAG) ? null : 'potential');
    } else if (lang === 'csharp') {
      if (/(?:^|\.)Response\.(?:Write|WriteAsync)\(\)$|^new (?:Mvc)?HtmlString\(\)$|(?:^|\.)Html\.Raw\(\)$|HtmlString\.Create\(\)$/.test(path)) page(v, args.map((seq) => ({ seq })));
      else if (/(?:^|\.)Content\(\)$/.test(path) && args.slice(1).some((a) => /text\/html/.test(a[0]?.word ? plainOf(a[0].word) : ''))) page(v, [{ seq: args[0] }]);
    } else if (lang === 'go') {
      const writes = /^fmt\.F(?:printf|print|println)\(\)$|^io\.WriteString\(\)$/.test(path);
      if (writes && args[0]?.length === 1 && (/ResponseWriter/.test(env.typeOf(args[0][0].name)) || /^(w|rw|writer|res|c\.Writer|ctx\.Writer)$/.test(pathOf(args[0][0])))) page(v, args.slice(1).map((seq) => ({ seq })), holds(fn, TAG) || holds(fn, /text\/html/) ? null : 'potential');
      else if (/^(?:w|rw|res)\.Write\(\)$/.test(path) || /^template\.(?:HTML|JS|URL|CSS|HTMLAttr)\(\)$/.test(path)) page(v, args.map((seq) => ({ seq })), /^template/.test(path) || holds(fn, TAG) || holds(fn, /text\/html/) ? null : 'potential');
      else if (/\.Data\(\)$/.test(path) && args[1]?.[0]?.word && /text\/html/.test(plainOf(args[1][0].word))) page(v, [{ seq: args[2] }]);
      else if (/^(?:c|ctx|ec)\.HTML\(\)$/.test(path) && args.length === 2) page(v, [{ seq: args[1] }]);
    } else if (/^raw\(\)$|\.html_safe\(\)$/.test(path)) page(v, path === 'raw()' ? args.map((seq) => ({ seq })) : [{ value: v, upTo: v.steps.length - 1 }]);
  }

  function page(v, parts, certainty = null) {
    for (const p of parts) {
      const list = p.seq ? inputsIn(p.seq) : upTo(p.value, p.upTo);
      const from = list.find((x) => !x.safeFor.has('html') && !checked(x));
      if (!from) continue;
      hit('xss-from-input', line(v), certainty ?? sureOfPage(from.from), `${env.name(from)} is written into the page`);
      return;
    }
  }

  // --- Settings that take a value: info.Arguments = x, label.Text = x ---
  function assigned(list) {
    const at = list.findIndex((x) => x.op === '=' || x.op === '+=');
    if (at < 1) return;
    const target = list.slice(0, at).findLast((x) => x.op === undefined);
    const right = list.slice(at + 1);
    const field = target?.steps.at(-1)?.name;
    if ((python ? /^(?:flask\.|bottle\.|self\.)?(?:_?request\.)?session\[\]$/ : /^(?:Http\w+\.(?:Current\.)?)?[sS]ession\[\]$/).test(pathOf(target ?? right[0])) && list[at].op === '=') sessionEntry(target.steps.at(-1).index[0], target);
    if (!field || target.steps.at(-1).args) return;
    if (lang === 'csharp') {
      if (field === 'CommandText') {
        const from = bad(right, 'sql');
        if (from) hit('sql-injection', line(target), 'likely', `${env.name(from)} goes into the query`);
      }
      if (/^(Arguments|FileName)$/.test(field) && /ProcessStartInfo|Process\b/.test(info.text) && (field === 'Arguments' || /StartInfo/.test(pathOf(target)))) command(target, [Object.assign([...right], { label: null })], field);
      const type = env.typeOf(target.name);
      if (field === 'InnerHtml' || (field === 'Text' && (/(?:Label|Literal|LinkButton|HyperLink)$/.test(type) || (!type && /^(lbl|lit|label)/i.test(target.name))) && /\.as[cp]x(\.cs)?$/i.test(info.file.path))) page(target, [{ seq: right }]);
    }
    if (lang === 'go' && field === 'Path' && holds(fn, /exec\.Cmd/)) command(target, [Object.assign([...right], { label: null })], field);
  }

  // --- What a function sends back as a page or as an address ---
  function answered() {
    const back = env.answerIn(s);
    if (!back) return;
    if (python) {
      if (back.length) python.answered(back);
      return;
    }
    const first = back.find((x) => x.op === undefined);
    if (JVM[lang] && first?.kind === 'text' && /^(?:redirect|forward):(?:https?:\/\/)?$/.test(plainOf(first.word)) && back.length > 1) {
      const from = inputsIn(back.slice(back.indexOf(first) + 2)).find((x) => !x.safeFor.has('file') && !checked(x) && !OWN_ADDRESS.test(x.from));
      if (from && !holds(fn, checkFor('url', lang))) hit('open-redirect', line(first), 'likely', `${env.name(from)} decides where visitors are sent`);
      return;
    }
    if (!fn.route || holds(fn, NOT_PAGE) || NOT_PAGE.test(noteText(fn))) return;
    const isText = back.some((x) => x.op === '+') || first?.parts?.length > 1 || FORMATS.test(first ? pathOf(first) : '');
    const sendsText = (JVM[lang] && fn.route.answersText && /^String$/.test(fn.type)) || (lang === 'ruby' && fn.route.isBlock);
    const isItself = sendsText && back.length === 1 && first?.kind === 'name' && !first.steps.length;
    const inEntity = JVM[lang] && first && /^(?:new )?ResponseEntity(?:\.|\()/.test(pathOf(first)) && TAG.test(textOf(info, first));
    if (!(sendsText && isText) && !isItself && !inEntity) return;
    const list = inEntity ? [first, ...first.steps].flatMap((x) => (x.args ?? []).flatMap((a) => inputsIn(a))) : inputsIn(back);
    const from = list.find((x) => !x.safeFor.has('html') && !checked(x));
    if (from) hit('xss-from-input', line(first), TAG.test(textOf(info, first)) || TAG.test(info.text.slice(back[0].s, s.end)) ? sureOfPage(from.from) : 'potential', `${env.name(from)} is written into the page`);
  }
}

const noteText = (fn) => fn.info.text.slice(fn.head.start, fn.head.items.find((w) => w.t === 'block')?.s ?? fn.head.end);
