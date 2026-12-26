// Where input does harm in Java, Kotlin, C#, Go and Ruby: queries, commands, files, pages, addresses and code.
import { LDAP, LDAP_SPOT, LDAP_TEXT, ROBOT, TYPED, XPATH, XPATH_SPOT, XPATH_TEXT } from '../text/lookups.js';
import { brief, sureOfPage, VALUE_SPOT } from '../text/reading.js';
import { checkAlgorithm } from './algorithms.js';
import { FORMATS, looksLikeQuery, shortPath } from './names.js';
import { holds } from './text.js';
import { each, isNumberType, pathOf, textOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

const SHELLS = /["'`](?:\/(?:usr\/)?bin\/)?(?:sh|bash|zsh|ash|cmd|cmd\.exe|powershell|powershell\.exe|pwsh)["'`]/i;
const TAG = /<\/?[a-z!][^>]*>?/i;
const NOT_PAGE = /application\/(?:json|xml|pdf|octet-stream)|text\/(?:plain|csv|xml)|MediaType\.(?:APPLICATION_JSON|TEXT_PLAIN)|\.json\b.{0,300}Content-Disposition/i;
const OWN_ADDRESS = /refer+er|UrlReferrer|\.(?:url|fullpath|original_url|path|Path|URL\.String\(\)|URL\.Path|RequestURI|getRequestURI\(\)|getRequestURL\(\)|getServletPath\(\)|GetDisplayUrl\(\)|GetEncodedUrl\(\)|RawUrl|Url)$/i;
const JVM = { java: true, kotlin: true };

// Whether a file path is checked in the function that uses it.
const PATH_CHECKED = {
  java: /getCanonical|toRealPath|\.normalize\(\)|\.startsWith\(|getFileName\(\)|FilenameUtils\.getName|\.contains\(\s*"\.\."|cleanPath|isValid\w*\(/,
  csharp: /GetFullPath|GetFileName\w*\(|\.StartsWith\(|IndexOfAny|GetInvalid\w+Chars|\.Contains\(\s*"\.\."/,
  go: /(?:filepath|path)\.(?:Base|Clean|Rel|IsLocal|Abs|EvalSymlinks)\(|strings\.(?:Contains|HasPrefix)\(|fs\.ValidPath|os\.OpenRoot/,
  ruby: /basename|expand_path|start_with\?|realpath|cleanpath|include\?\(\s*['"]\.\./,
};
PATH_CHECKED.kotlin = PATH_CHECKED.java;

// [call, which argument holds the path]
const FILES = {
  java: [[/^new (?:java\.io\.)?(?:File|FileInputStream|FileOutputStream|FileReader|FileWriter|RandomAccessFile|FileSystemResource|PrintWriter)\(\)$|^Paths\.get\(\)$|^Path\.of\(\)$|\.resolve\(\)$|^Files\.\w+\(\)$|\.(?:getResourceAsStream|getRealPath)\(\)$/, 'all']],
  csharp: [[/(?:^|\.)File\.(?:Read\w+|Open\w*|Delete|Copy|Move|Write\w+|Append\w+|Create\w*)\(\)$|^new (?:System\.IO\.)?(?:FileStream|StreamReader|StreamWriter|FileInfo|DirectoryInfo)\(\)$|(?:^|\.)Directory\.\w+\(\)$|(?:^|\.)PhysicalFile\(\)$|\.(?:WriteFile|TransmitFile|SaveAs)\(\)$/, 0]],
  go: [[/^(?:os|ioutil)\.(?:Open|OpenFile|Create|ReadFile|WriteFile|Remove|RemoveAll|ReadDir|Mkdir\w*|Rename)\(\)$/, 0], [/^http\.ServeFile\(\)$/, 2], [/^(?:c|ctx|gc)\.(?:File|FileAttachment|SendFile|Download|Attachment)\(\)$/, 0], [/\.(?:SaveUploadedFile|SaveFile)\(\)$/, 1]],
  ruby: [[/^(?:File|IO|Dir|FileUtils|Pathname|CSV)\.(?:open|read|readlines|new|delete|unlink|write|binread|binwrite|foreach|rm\w*|cp|mv|mkdir\w*|glob|entries|children)\(\)$|^(?:send_file|open|load|require|require_relative)\(\)$/, 'all']],
};
FILES.kotlin = [...FILES.java, [/^(?:File|FileInputStream|FileReader)\(\)$/, 'all']];

const REDIRECTS = {
  java: [[/\.sendRedirect\(\)$|^new RedirectView\(\)$|(?:^|\.)(?:redirect|respondRedirect|seeOther|temporaryRedirect|location)\(\)$/, 0]],
  csharp: [[/(?:^|\.)(?:Redirect|RedirectPermanent|RedirectPreserveMethod\w*)\(\)$|^new RedirectResult\(\)$/, 0]],
  go: [[/^http\.Redirect\(\)$/, 2], [/^(?:c|ctx|gc|ec)\.Redirect\(\)$/, 'all']],
  ruby: [[/^(?:redirect_to|redirect)\(\)$/, 0]],
};
REDIRECTS.kotlin = REDIRECTS.java;
const REDIRECT_CHECKED = /[iI]s_?(?:Local|Relative|Safe|Allowed|Valid|Internal|Trusted)\w*(?:Url|URL|Path|Redirect|Host|Link)\w*\(|IsLocalUrl|LocalRedirect|getHost\(\)|\.Host\b|\.host\b|startsWith\(\s*"\/|StartsWith\(\s*"\/|HasPrefix\([^)]*"\/|start_with\?\(?\s*['"]\/|url_from|only_path|url\.Parse/;

const ADDRESSES = {
  java: [[/^new (?:java\.net\.)?UR[LI]\(\)$|^URI\.create\(\)$/, 0, /open(?:Stream|Connection)|getContent\(|ImageIO|HttpClient|HttpRequest|restTemplate|IOUtils|copyURLToFile|readFrom/], [/(?:^|\.)(?:getForObject|getForEntity|postForObject|postForEntity|exchange)\(\)$|^Jsoup\.connect\(\)$|^new Http(?:Get|Post|Put|Delete)\(\)$|(?:^|\.)uri\(\)$/, 0], [/\.url\(\)$/, 0, /okhttp|Request\.Builder/]],
  csharp: [[/\.(?:GetAsync|GetStringAsync|GetStreamAsync|GetByteArrayAsync|PostAsync|PutAsync|DownloadString\w*|DownloadData\w*|DownloadFile\w*|OpenRead\w*|UploadString\w*|GetFromJsonAsync|PostAsJsonAsync)\(\)$|(?:^|\.)WebRequest\.Create\w*\(\)$/, 0], [/^new HttpRequestMessage\(\)$/, 1]],
  go: [[/^http\.(?:Get|Post|PostForm|Head)\(\)$|(?:^|\.)\w*[cC]lient\.(?:Get|Post|Head|PostForm)\(\)$/, 0], [/^http\.NewRequest\(\)$/, 1], [/^http\.NewRequestWithContext\(\)$/, 2]],
  ruby: [[/^Net\.HTTP\.\w+\(\)$|^URI\.open\(\)$|^(?:HTTParty|Faraday|RestClient|Excon|Typhoeus|HTTP|OpenURI|Down)\.\w+\(\)$/, 0]],
};
ADDRESSES.kotlin = [...ADDRESSES.java, [/^\w*[cC]lient\.(?:get|post|request)\(\)$/, 0], [/^URL\(\)$/, 0, /readText|open(?:Stream|Connection)|readBytes/]];
const ADDRESS_CHECKED = /[aA]llowed|ALLOWED|[wW]hitelist|WHITELIST|getHost\(\)|\.Host\b|\.host\b|isPrivate|IsPrivate|isLoopback|IsLoopback/;

const QUERIES = {
  java: [[/\.(?:executeQuery|executeUpdate|executeLargeUpdate|execute|addBatch|prepareStatement|prepareCall|createQuery|createNativeQuery|createSQLQuery|queryForObject|queryForList|queryForMap|queryForRowSet|queryForStream|query|update|batchUpdate|rawQuery|execSQL)\(\)$/, 0]],
  csharp: [[/^new (?:[\w.]+\.)?\w*(?:Sql|SQL|Sqlite|SQLite|MySql|Npgsql|Oracle|OleDb|Odbc)\w*(?:Command|Adapter)\(\)$|^(?!new ).*\.(?:FromSqlRaw|ExecuteSqlRaw\w*|SqlQueryRaw|ExecuteSqlCommand\w*|SqlQuery|Query|QueryAsync|QueryFirst\w*|QuerySingle\w*|Execute|ExecuteAsync|ExecuteScalar\w*|ExecuteReader\w*)\(\)$|^SqlHelper\.\w+\(\)$/, 0]],
  go: [[/\.(?:Query|QueryRow|Queryx|QueryRowx|Exec|MustExec|Prepare|Raw|Where|Order|Having|Joins|Group)\(\)$/, 0], [/\.(?:Query|QueryRow|Exec|Prepare)Context\(\)$/, 1]],
  ruby: [[/\.(?:where|not|find_by_sql|order|reorder|having|joins|group|pluck|exists\?|select|from|execute|exec_query|select_all|select_rows|select_value|select_one|count_by_sql|delete_all|update_all|destroy_all|find_by|calculate|sum|average|minimum|maximum|lock)\(\)$|^(?:where|order|find_by_sql|joins|having|group|select)\(\)$/, 0]],
};
QUERIES.kotlin = QUERIES.java;
const SAFE_QUERY = /(?:FromSqlInterpolated|ExecuteSqlInterpolated\w*|FromSql|ExecuteSql(?:Async)?|SqlQuery)\(\)$/; // C#: these turn {x} into a parameter.

const RUNS_CODE = {
  java: [[/\.eval\(\)$|^new GroovyShell\(\)\.\w+\(\)$|\.evaluate\(\)$/, 0, 'code-from-input', /ScriptEngine|Groovy|javax\.script|Nashorn|MVEL|JexlEngine/], [/\.parseExpression\(\)$|^Ognl\.\w+\(\)$|^MVEL\.\w+\(\)$/, 0, 'code-from-input'], [/^Class\.forName\(\)$|\.loadClass\(\)$/, 0, 'code-from-input'], [/^Velocity\.evaluate\(\)$|(?:^|\.)evaluate\(\)$/, 3, 'template-injection', /Velocity/], [/^new Template\(\)$/, 1, 'template-injection', /freemarker/]],
  csharp: [[/^CSharpScript\.\w+\(\)$|^(?:System\.)?Activator\.CreateInstance\(\)$|^Type\.GetType\(\)$|^Assembly\.Load\w*\(\)$/, 0, 'code-from-input'], [/Razor\w*(?:\.\w+)*\.(?:Parse|RunCompile|Compile\w*)\(\)$/, 0, 'template-injection']],
  go: [[/^template\.New\(\)(?:\.\w+\(\))*\.Parse\(\)$|^template\.Must\(\)$/, 0, 'template-injection'], [/\.(?:RunString|RunScript|Eval|DoString|Run)\(\)$/, 0, 'code-from-input', /dop251\/goja|robertkrimen\/otto|gopher-lua|traefik\/yaegi|v8go/]],
  ruby: [[/^(?:eval|instance_eval|class_eval|module_eval)\(\)$|\.(?:instance_eval|class_eval|module_eval|eval)\(\)$|\.(?:send|public_send|__send__|const_get)\(\)$|^(?:send|public_send)\(\)$/, 0, 'code-from-input'], [/^ERB\.new\(\)$|^(?:Slim|Haml|Liquid)\.\w+\.(?:new|parse)\(\)$/, 0, 'template-injection']],
};
RUNS_CODE.kotlin = RUNS_CODE.java;

// Text that becomes a search in MongoDB: [call, argument]
const TEXT_SEARCHES = {
  java: [[/(?:^|\.)(?:BasicDBObject|Document|BsonDocument|JSON)\.parse\(\)$|^new (?:BasicQuery|BasicUpdate)\(\)$/, 0]],
  kotlin: [[/(?:^|\.)(?:BasicDBObject|Document|BsonDocument|JSON)\.parse\(\)$|^(?:BasicQuery|BasicUpdate)\(\)$/, 0]],
  csharp: [[/(?:^|\.)BsonDocument\.Parse\(\)$|^new JsonFilterDefinition\w*\(\)$/, 0]],
  go: [[/^bson\.UnmarshalExtJSON\(\)$/, 0]],
  ruby: [],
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

const SEARCHES_IN_TEXT = [
  { needs: LDAP, shape: LDAP_TEXT, spot: LDAP_SPOT, rule: 'ldap-injection' },
  { needs: XPATH, shape: XPATH_TEXT, spot: XPATH_SPOT, rule: 'xpath-injection' },
];
const searchesIn = (info) => (info.searches ??= SEARCHES_IN_TEXT.filter((x) => x.needs.test(info.text) && (x.needs === LDAP || !ROBOT.test(info.text))));

const isLooseText = (v) => v.kind === 'text' || v.kind === 'num' || v.kind === 'sym' || v.kind === 'block';
const isFixed = (v) => isLooseText(v) ? !v.parts?.some((p) => typeof p !== 'string') : v.kind === 'name' && /^[A-Z][A-Z0-9_]+$/.test(v.steps.at(-1)?.name ?? v.name);

export function checkSinks(s, env, hit) {
  const { info, lang, fn, text, inputsIn, checked } = env;
  const seq = valuesOf(s, info);
  const line = (v) => info.file.lineAt(v.s);
  const bad = (list, use) => inputsIn(list).find((x) => !x.safeFor.has(use) && !checked(x));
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
        if (looksLikeQuery(plain)) built(t, list, k, step, v);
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
    const found = holes.map((h) => inputsIn(h.seq).find((x) => !x.safeFor.has('search') && !checked(x))).find(Boolean);
    if (found) hit(rule, line(t), 'likely', `${env.name(found)} becomes part of the question`);
    else {
      const weak = holes.find((h) => changes(h.seq) && !isCleaned(h.seq, 'search') && TYPED.test(textOfAll(h.seq)));
      if (weak) hit(rule, line(t), 'potential', `${brief(textOfAll(weak.seq))} becomes part of the question`);
    }
  }
  function textOfAll(list) {
    return info.text.slice(list.find((x) => x.op === undefined).s, list.findLast((x) => x.op === undefined).e);
  }
  // Input, but made harmless for this use
  function isCleaned(list, use) {
    const own = inputsIn(list);
    return own.length > 0 && own.every((x) => x.safeFor.has(use));
  }

  function built(t, list, k, step, v) {
    const holes = holesOf(t, list, k, step, v);
    if (!holes.length) return;
    const found = holes.map((h) => inputsIn(h.seq).find((x) => !x.safeFor.has('sql') && !checked(x))).find(Boolean);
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
      if (x.cast && isNumberType(x.cast)) return false;
      if (x.kind === 'name' && !x.args && !x.steps.length && isNumberType(env.typeOf(x.name))) return false;
      if (/(?:^|\.)(?:join|Join|repeat|placeholders?|size|length|\w+Name|\w*TABLE\w*|quote\w*|sanitize\w*|to_i|toString\(\)\.length)(?:\(\))?$|^(?:this\.)?\w*(?:[tT]able|[cC]olumns?|[sS]chema|[lL]imit|[oO]ffset|[pP]refix)\w*$/.test(pathOf(x))) return false;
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
      if (!from || from.isObject || (from.isWhole && lang !== 'ruby')) continue;
      const isPlain = lang === 'ruby' && /(?:order|reorder|pluck|select|group|sum|average|minimum|maximum|calculate)\(\)$/.test(path) && arg.length === 1 && arg[0].kind !== 'text';
      const isWhole = lang === 'ruby' && /(?:where|find_by|exists\?|not)\(\)$/.test(path) && arg.length === 1 && arg[0].kind === 'name';
      hit('sql-injection', line(v), isPlain || isWhole ? 'potential' : 'likely', `${env.name(from)} goes into the query`);
    }
    commands(path, args, v, own);
    if (JVM[lang]) checkAlgorithm(path, args, v, env, hit);
    if (SEARCHES.test(path) && /mongo|bson/i.test(info.text)) { // Mongo: { "name": { "$ne": "" } } sent in place of a name
      const from = args.map((a) => bad(a, 'code')).find((x) => x?.isWhole && !x.isObject && /^(?:primitive\.|bson\.)[MD]$|^map\[|^interface|^Map<|Document$|^JObject$/.test(x.type ?? ''));
      if (from) hit('nosql-injection', line(v), 'likely', `${env.name(from)} goes into the search as it was sent`);
    }
    if (USES_MONGO.test(info.text)) for (const [re, which] of TEXT_SEARCHES[lang]) {
      const from = re.test(path) ? pick(args, which).map((a) => bad(a, 'code')).find(Boolean) : null;
      if (from) hit('nosql-injection', line(v), 'likely', `${env.name(from)} becomes part of the search`);
    }
    for (const [re, which] of FILES[lang]) {
      if (!re.test(path) || own()) continue;
      const from = pick(args, which).map((a) => bad(a, 'file')).find((x) => x && !/\b(?:Body|InputStream|getInputStream\(\)|getReader\(\)|body|raw_post)$/.test(x.from) && !/Stream$/.test(x.type ?? ''));
      if (from && !holds(fn, PATH_CHECKED[lang])) hit('path-traversal', line(v), 'likely', `${env.name(from)} is part of the file path`);
    }
    if (lang === 'ruby' && path === 'render()') {
      const file = args.find((a) => /^(file|template|partial|action)$/.test(a.label ?? '')) ?? (args[0] && !args[0].label ? args[0] : null);
      const from = file && bad(file, 'file');
      if (from && !holds(fn, PATH_CHECKED.ruby)) hit('path-traversal', line(v), 'likely', `${env.name(from)} decides which file is shown`);
      const inline = args.find((a) => a.label === 'inline');
      const part = inline && bad(inline, 'code');
      if (part) hit('template-injection', line(v), 'likely', `${env.name(part)} becomes part of the template`);
      const html = args.find((a) => /^(html|body)$/.test(a.label ?? ''));
      if (html) page(v, [{ seq: html }]);
    }
    for (const [re, which] of REDIRECTS[lang]) {
      if (!re.test(path) || own()) continue;
      const from = pick(args, which).map((a) => bad(a, 'url')).find((x) => x && !OWN_ADDRESS.test(x.from));
      if (from && !from.isWhole && !holds(fn, REDIRECT_CHECKED)) hit('open-redirect', line(v), 'likely', `${env.name(from)} decides where visitors are sent`);
    }
    if (JVM[lang] && /\.(?:setHeader|addHeader)\(\)$/.test(path) && args[0]?.[0]?.kind === 'text' && /^location$/i.test(plainOf(args[0][0].word)) && args[1]) {
      const from = bad(args[1], 'url');
      if (from && !holds(fn, REDIRECT_CHECKED)) hit('open-redirect', line(v), 'likely', `${env.name(from)} decides where visitors are sent`);
    }
    for (const [re, which, needs] of ADDRESSES[lang]) {
      if (!re.test(path) || (needs && !holds(fn, needs)) || own()) continue;
      const from = pick(args, which).map((a) => bad(a, 'link')).find(Boolean);
      if (from && !from.isWhole && !OWN_ADDRESS.test(from.from) && !holds(fn, ADDRESS_CHECKED)) hit('ssrf', line(v), 'likely', `${env.name(from)} decides which address is opened`);
    }
    for (const [re, which, rule, needs] of RUNS_CODE[lang]) {
      if (!re.test(path) || (needs && !needs.test(info.text)) || own()) continue;
      const from = pick(args, which).map((a) => bad(a, 'code')).find(Boolean);
      if (from) hit(rule, line(v), 'likely', `${env.name(from)} ${rule === 'template-injection' ? 'becomes part of the template' : /forName|loadClass|GetType|CreateInstance|send|const_get/.test(path) ? 'decides which code runs' : 'is run as code'}`);
    }
    if (READS_OBJECTS[lang]?.test(path) || (lang === 'csharp' && /\.Deserialize\(\)$/.test(path) && /^(?:BinaryFormatter|SoapFormatter|LosFormatter|NetDataContractSerializer|ObjectStateFormatter)$/.test(env.typeOf(v.name)))) {
      const from = args.map((a) => bad(a, 'data')).find(Boolean);
      if (from) hit('unsafe-deserialization', line(v), 'likely', `${env.name(from)} is turned into objects. This can run code hidden in the data`);
    }
    if (SESSION_ENTRY.test(path) && args.length === 2 && !own()) sessionEntry(args[0], v);
    pages(path, args, v);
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

  function command(v, all, path) {
    const args = all.filter((a) => !a.label || /^(Arguments|FileName)$/.test(a.label));
    if (!args.length) return;
    const listed = args.length === 1 && args[0].length === 1 && ((args[0][0].kind === 'group' && args[0][0].name !== '(') || (args[0][0].kind === 'new' && args[0][0].isList) || /^(?:Arrays\.asList|List\.of|listOf|arrayOf)\(\)$/.test(pathOf(args[0][0]))) ? args[0][0].args ?? args[0][0].steps[0].args : null;
    const places = args.length === 1 && !listed ? env.placesOf(args[0]) : null; // List<String> command, filled one by one
    const words = listed ?? places ?? args;
    const badIn = (word) => (places ? word.inputs.find((x) => !x.safeFor.has('shell')) : bad(word, 'shell'));
    const usesShell = holds(fn, SHELLS);
    const from = words.map(badIn).find(Boolean);
    if (from) {
      const first = badIn(words[0]);
      // A fixed program with separate arguments does not go through a shell.
      if (words.length > 1 && !first && !usesShell && lang !== 'csharp') return;
      hit('command-injection', line(v), usesShell || first || lang !== 'csharp' ? 'likely' : 'potential', `${env.name(from)} goes into the command`);
    } else if (!places && (words.length === 1 || usesShell)) {
      const weak = words.find((a) => (a.length > 1 || a[0]?.parts?.length > 1) && changes(a.flatMap((x) => (x.parts ? x.parts.filter((p) => typeof p !== 'string').flat() : [x]))));
      if (weak && !/^new /.test(path)) hit('command-string-building', line(v), 'potential', `${brief(info.text.slice(weak.s ?? v.s, weak.e ?? v.e))} is run as a command`);
    }
  }

  // --- Pages ---
  function pages(path, args, v) {
    if (holds(fn, NOT_PAGE)) return;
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
    if (/^(?:Http\w+\.(?:Current\.)?)?[sS]ession\[\]$/.test(pathOf(target ?? right[0])) && list[at].op === '=') sessionEntry(target.steps.at(-1).index[0], target);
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
    const first = back.find((x) => x.op === undefined);
    if (JVM[lang] && first?.kind === 'text' && /^(?:redirect|forward):(?:https?:\/\/)?$/.test(plainOf(first.word)) && back.length > 1) {
      const from = inputsIn(back.slice(back.indexOf(first) + 2)).find((x) => !x.safeFor.has('file') && !checked(x) && !OWN_ADDRESS.test(x.from));
      if (from && !holds(fn, REDIRECT_CHECKED)) hit('open-redirect', line(first), 'likely', `${env.name(from)} decides where visitors are sent`);
      return;
    }
    if (!fn.route || holds(fn, NOT_PAGE) || NOT_PAGE.test(noteText(fn))) return;
    const isText = back.some((x) => x.op === '+') || first?.parts?.length > 1 || FORMATS.test(first ? pathOf(first) : '');
    const sendsText = (JVM[lang] && fn.route.answersText && /^String$/.test(fn.type)) || (lang === 'ruby' && fn.route.isBlock);
    const inEntity = JVM[lang] && first && /^(?:new )?ResponseEntity(?:\.|\()/.test(pathOf(first)) && TAG.test(textOf(info, first));
    if (!(sendsText && isText) && !inEntity) return;
    const list = inEntity ? [first, ...first.steps].flatMap((x) => (x.args ?? []).flatMap((a) => inputsIn(a))) : inputsIn(back);
    const from = list.find((x) => !x.safeFor.has('html') && !checked(x));
    if (from) hit('xss-from-input', line(first), TAG.test(textOf(info, first)) || TAG.test(info.text.slice(back[0].s, s.end)) ? sureOfPage(from.from) : 'potential', `${env.name(from)} is written into the page`);
  }
}

const noteText = (fn) => fn.info.text.slice(fn.head.start, fn.head.items.find((w) => w.t === 'block')?.s ?? fn.head.end);
