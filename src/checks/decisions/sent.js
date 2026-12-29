// Tells whether a piece of code holds something that a visitor sent, and where a function sets a field. Works on text, for every language.
import { closing, splitArguments } from '../text/reading.js';

const SCRIPT = /\b(?:req|request|ctx|context|c|event|evt)\??\.(?:request\??\.|req\??\.)?(?:body|query|params|cookies|headers|rawBody|payload|queryStringParameters)\b|\b(?:req|request|c\.req|ctx\.request)\??\.(?:json|formData|parseBody|query|param|header|get|valid)\s*\(|\bform(?:_?[dD]ata)?\.get\(|\bsearchParams\.get\(|\b(?:readBody|getQuery|readValidatedBody|getRouterParam|getCookie)\(/;
const DIRECT = {
  javascript: SCRIPT,
  typescript: SCRIPT,
  python: /\brequest\.(?:form|json|args|values|data|POST|GET|query_params|cookies|headers|body|get_json\(|get_data\()|\bvalidated_data\b|\bcleaned_data\b/,
  php: /\$_(?:POST|GET|REQUEST|COOKIE)\b|\$request->(?!user\b|session\b|ip\b|method\b|route\b)\w+|\$request\[|\brequest\(\s*['"]|php:\/\/input|\$this->(?:input|request)->(?:post|get|getPost|getVar|getData)\(/,
  java: /\.getParameter\(|\.getHeader\(|\.getCookies\(|\.queryParam\(|\.formParam\(/,
  kotlin: /\.getParameter\(|\.getHeader\(|\bcall\.(?:receive|request|parameters)|\.queryParam\(|\.formParam\(/,
  csharp: /\bRequest\.(?:Form|Query|Headers|Cookies|Body)\b/,
  go: /\.(?:FormValue|PostFormValue|PostForm|Query|QueryParam|DefaultQuery|DefaultPostForm|Param|GetHeader|Cookie|Cookies|FormParams|Params)\(|\.Header\.Get\(|URL\.Query\(\)|\bmux\.Vars\(|\.PathValue\(/,
  ruby: /\bparams\b|\brequest\.(?:headers|body|env)\b|\bcookies\b/,
};
// A part of the address, such as the 5 in /orders/5. It cannot be left out.
const IN_ADDRESS = /(?<!query)\bparams\b(?!\s*\[)|\.param\(|\.Param\(|\.Params\(|mux\.Vars|PathValue|getRouterParam/;
// A schema looked at these values first.
const BY_SCHEMA = /\.(?:parse|safeParse|parseAsync|validate\w*|cast|valid)\s*\(|\bvalidated_data\b|\bcleaned_data\b|->validated?\(|readValidatedBody|plainToInstance/;
const PLAIN_TYPE = /^(?:final\s+)?(?:(?:java\.lang\.)?String|string|int|Integer|long|Long|short|double|Double|float|Float|bool|boolean|Boolean|Bool|Int|decimal|BigDecimal|Guid|UUID|DateTime|LocalDate\w*|byte|char)\??$/;
const NOT_FROM_OUTSIDE = /Service|Repositor|Context|HttpServlet|ServerHttp|Principal|Authentication|Model$|ModelMap|BindingResult|RedirectAttributes|CancellationToken|Pageable|Session|Logger|UriComponents|MultipartFile|IFormFile/;
const IS_SCRIPT = /^(?:javascript|typescript)$/;
// Functions that give back what they were given. What comes out of any other function was not sent: find($_GET['id'])
const CARRIES = /^(?:|String|Number|parseInt|parseFloat|BigInt|Boolean|Date|URLSearchParams|JSON|parse|safeParse|parseAsync|cast|validate\w*|valid|json|formData|text|get\w*|input|post|query|header|param|cookie|cookies|form|any|some|every|includes|pick|omit|assign|merge|extend|fromEntries|entries|keys|values|map|filter|trim|strip|lower|upper|toLowerCase|toUpperCase|strtolower|strtoupper|mb_strtolower|ucfirst|htmlspecialchars|htmlentities|strip_tags|addslashes|stripslashes|filter_var|filter_input|mysqli_real_escape_string|real_escape_string|intval|floatval|strval|int|str|float|bool|dict|list|tuple|set|json_decode|loads|dumps|stringify|file_get_contents|sanitize\w*|escape\w*|clean\w*|xss|normalize\w*|decodeURIComponent|encodeURIComponent|urldecode|unquote|collect|array|array_\w+|Objects|requireNonNull|valueOf|of|ofNullable|orElse|toString|Parse\w*|TryParse|ToInt\w*|ToString|ToLower|ToUpper|Trim|TrimSpace|Atoi|ParseInt|ParseFloat|ParseBool|permit|require|fetch|to_i|to_s|to_h|slice|except|if|return|and|or|not|await|parse_obj|model_validate|\w*(?:Dto|DTO|Request|Schema|Form|Input))$/;

const known = new WeakMap();

export function sentIn(fn) {
  if (!known.has(fn)) known.set(fn, createSent(fn));
  return known.get(fn);
}

function createSent(fn) {
  const { text, lang } = fn;
  const direct = DIRECT[lang] ?? SCRIPT;
  const values = new Map(); // Name → the pieces of code it was given
  const places = new Map(); // Name → where it was given them
  const add = (name, value, index) => {
    if (!values.has(name)) values.set(name, []), places.set(name, []);
    if (values.get(name).length < 6) values.get(name).push(value), places.get(name).push({ value, index });
  };
  // const { email, role: wanted = 'user' } = req.body
  if (IS_SCRIPT.test(lang)) {
    for (const m of text.matchAll(/(?:\b(?:const|let|var)\s*|\(\s*)\{([^{}=;]{1,1500}(?:=[^{}=;]{0,200}){0,20})\}\s*(?::[^=;\n]{1,200})?=(?![=>])\s*/g)) {
      const value = valueAt(text, m.index + m[0].length);
      for (const part of splitArguments(m[1])) {
        const p = /^(\w+)\s*(?::\s*(\w+))?/.exec(part);
        if (p) add(p[2] ?? p[1], value, m.index);
      }
    }
  }
  // The type of a variable stands on the same line. In Python, a colon at the end of a line begins a new part.
  for (const m of text.matchAll(/(?<![\w$.>)\]])[$@]?(\w+)(?:[ \t]*,[ \t]*\w+)?[ \t]*(?::[ \t]*[A-Za-z][\w<>[\]., |?]{0,80}?)?\s*(?::=|=(?![=>~]))\s*/g)) add(m[1], valueAt(text, m.index + m[0].length), m.index);

  // What the framework fills in from the request: a request object, or single values.
  const given = new Map(); // Name → 'whole', 'value' or 'any' of them
  if (fn.fn) for (const p of fn.params) {
    const notes = (p.notes ?? []).map((n) => n.name).join(' ');
    const isMarked = /RequestBody|RequestParam|FromBody|FromForm|FromQuery|RequestHeader|CookieValue|ModelAttribute|FromHeader|FormParam|QueryParam|Body|Query|Field/.test(notes);
    if (/PathVariable|PathParam|FromRoute|FromServices|AuthenticationPrincipal|CurrentUser/.test(notes) || !p.name) continue;
    if (!isMarked && !(fn.routes.length && /^(java|kotlin|csharp)$/.test(lang))) continue;
    if (PLAIN_TYPE.test(p.type ?? '')) given.set(p.name, 'value');
    else if (p.type && !NOT_FROM_OUTSIDE.test(p.type.replace(/(?:Input|View|Edit|Create|Update|Login|Register|Password)Model\??$/, 'Form'))) given.set(p.name, 'whole');
  }
  if (lang === 'go') for (const m of text.matchAll(/(?:Decode|Bind(?:JSON|Query|Body|Form)?|ShouldBind\w*|BodyParser|ReadJSON|Unmarshal)\(\s*(?:\w[\w.]*\s*,\s*)*&?(\w+)\s*\)/g)) given.set(m[1], 'whole');
  if (lang === 'python' && fn.routes.length) for (const p of fn.params) {
    const m = /^(\w+)\s*:\s*(?:schemas\.|models\.)?([A-Z]\w*)\s*(?:=\s*(?:Body|Form)\b.*)?$/.exec(p);
    if (m && !/Request|Response|Session|Depends|User$|Connection|BackgroundTasks|WebSocket/.test(m[2])) given.set(m[1], 'whole');
  }
  if (lang === 'typescript') for (const m of text.slice(0, 2000).matchAll(/@(?:Body|Query)\(\s*(['"]\w+['"])?[^()]*\)\s*(\w+)/g)) given.set(m[2], m[1] ? 'value' : 'whole');
  if (fn.isAction) for (const p of fn.params) {
    // Browsers call a server action with any values they like.
    for (const x of p.slice(0, 1000).split(/:(?![^{]*\})/)[0].matchAll(/[A-Za-z_$][\w$]*/g)) if (!/^_?(?:prev(?:ious)?_?State|state)$/i.test(x[0])) given.set(x[0], 'any');
  }

  // Returns null, or { bySchema, inAddress, isText } for something that was sent.
  const answers = new Map();
  let nothing = null; // What gave no answer in this search. It may hang on something that is still being looked at.
  let depth = 0;
  function look(code) {
    const e = code?.trim().slice(0, 600) ?? '';
    if (!e || depth > 100) return null;
    if (answers.has(e)) return answers.get(e);
    const isFirst = !nothing;
    nothing ??= [];
    answers.set(e, null); // a = a + b does not go round in circles.
    depth++;
    const found = follow(e);
    depth--;
    if (found) answers.set(e, found);
    else nothing.push(e);
    if (isFirst) {
      if (found) for (const x of nothing) answers.delete(x);
      nothing = null;
    }
    return found;
  }

  function follow(e) {
    const parts = branches(e);
    if (parts) {
      for (const p of parts) {
        const found = look(p);
        if (found) return found;
      }
      return null;
    }
    const isText = /^(?:String|Number|parseInt|parseFloat|str|int|BigInt|intval)\(|\.(?:toString|trim|strip)\(/.test(e);
    const m = direct.exec(e);
    if (m && !around(e, m.index + 1).every((a) => a.call === undefined || CARRIES.test(a.call))) return null;
    if (m) return { bySchema: BY_SCHEMA.test(e), inAddress: IN_ADDRESS.test(e) && !(lang === 'ruby'), isText };
    const own = /^(?:await\s+|[(!&*]|new\s+|(?:String|Number|parseInt|int|str|bool|trim|strtolower|mb_strtolower|intval|Boolean|BigInt|Convert\.\w+|Enum\.Parse<?\w*>?|(?!Convert)\w+\.valueOf)\()*[$@]?(\w+)\s*([.\[(?]|->|::)?/.exec(e);
    if (!own) return null;
    const [, name, more] = own;
    if (more === '(') return null;
    if (/^(?:value|any)$/.test(given.get(name)) || (given.get(name) === 'whole' && more)) return { bySchema: false, inAddress: false, isText };
    for (const v of values.get(name) ?? []) {
      // user = await find(req.body.id): what a search gives back was not sent.
      if (v === e || isLookup(v)) continue;
      const found = look(v);
      if (found) return { ...found, isText: found.isText || isText };
    }
    return null;
  }
  return { look, isSent: (code) => Boolean(look(code)), valuesOf: (name) => values.get(name) ?? [], placesOf: (name) => places.get(name) ?? [], given };
}

function branches(code) {
  const choice = choiceIn(code);
  return choice && [choice.yes, choice.no];
}

/** The parts of  condition ? yes : no  and  yes if condition else no, or null */
export function choiceIn(code) {
  const python = code.length < 1000 ? /^(.+?)\s+if\s+(.+?)\s+else\s+(.+)$/s.exec(code) : null;
  if (python) return { condition: python[2], yes: python[1], no: python[3] };
  let depth = 0;
  let from = -1;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++;
    } else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth) continue;
    else if (c === '?' && !/[?.:[]/.test(code[i + 1] ?? '') && code[i - 1] !== '?' && from < 0) from = i + 1;
    else if (c === ':' && from >= 0) return { condition: code.slice(0, from - 1), yes: code.slice(from, i), no: code.slice(i + 1) };
  }
  return null;
}

const isLookup = (code) => /\.(?:find\w*|get(?!_json|Parameter|Header)\w*|first\w*|query\w*|exec\w*|fetch\w*|select|filter\w*|load\w*|create\w*|insert\w*|update\w*|save|one\w*|where)\s*\(/i.test(code.replace(/\b(?:req|request|c\.req|ctx\.request|\$request|form\w*|data|searchParams|params)\??(?:\.|->)get\w*\(|\.get\(\s*["']/gi, ' ')) || /\b(?:find|get|load|fetch)_?\w*(?:user|account|order|member|customer|by)\w*\s*\(/i.test(code);

// The code of one value, from `at` up to the comma, bracket or line end that ends it.
export function valueAt(text, at) {
  let i = at;
  const end = Math.min(text.length, at + 1200);
  for (; i < end; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < end && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '(' || c === '[' || c === '{') {
      const close = closing(text.slice(0, at + 6000), i);
      if (close < 0) return text.slice(at, end).trim();
      i = close;
    } else if (c === ')' || c === ']' || c === '}' || c === ';' || c === ',') break;
    else if (c === '\n' && !/^\s*(?:[.?:&|+]|->|\?\?|and\b|or\b|if\b[^\n]*\belse\b)/.test(text.slice(i + 1, i + 200)) && !/(?:[=(,&|+?:]|=>|\breturn|\bawait)\s*$/.test(text.slice(Math.max(at, i - 12), i))) break;
  }
  return text.slice(at, Math.min(i, end)).trim();
}

// The calls and objects around a place, from the inside out: [{ key: 'where' }, { call: 'findFirst', arg: 0 }]
export function around(bare, index) {
  const out = [];
  let depth = 0;
  let commas = 0;
  for (let i = index - 1; i >= Math.max(0, index - 4000) && out.length < 6; i--) {
    const c = bare[i];
    if (c === ')' || c === ']' || c === '}') depth++;
    else if (c === '(' || c === '[' || c === '{') {
      if (depth) { depth--; continue; }
      const before = bare.slice(Math.max(0, i - 80), i);
      if (c === '(') {
        const call = /([\w$]+)\s*(?:<[^<>()]{0,60}>)?$/.exec(before)?.[1] ?? '';
        if (/^(?:if|while|for|switch|elsif|unless|catch)$/.test(call)) break;
        out.push({ call, arg: commas, at: i });
      } else {
        if (c === '{' && /(?:=>|\)|\belse|\btry|\bdo|\bfinally)\s*$/.test(before)) break; // The code of a function or an if.
        out.push({ key: /["']?([$\w]+)["']?\s*(?::|=>?)\s*$/.exec(before)?.[1] ?? '', at: i });
      }
      commas = 0;
    } else if (depth) continue;
    else if (c === ',') commas++;
    else if (c === ';') break;
  }
  return out;
}

const LOOKS_UP = /^(?:find\w*|get|first\w*|where\w*|and_?where\w*|or_?where\w*|filter\w*|exclude|exists?|count\w*|select\w*|delete\w*|destroy\w*|remove\w*|search\w*|has|includes?|some|every|aggregate|distinct|scan|eq|Eq|find_by\w*|exists_by|one|sign|encode|verify|log|info|debug|warn|error|print\w*)$/i;
// Shown to the visitor or sent on, and not saved.
const SHOWS = /^(?:render\w*|json|jsonp|send\w*|end|jsonify|JsonResponse|Response|HttpResponse|TemplateResponse|make_response|redirect\w*|write\w*|view|View|emit|publish|track|dispatch|Ok|ok|body|respond\w*|setState|useState|flash|append|headers?)$/;
const STORES = /^(?:create\w*|insert\w*|save\w*|add\w*|push|build\w*|make\w*|store\w*|put|register\w*|new\w*|[A-Z]\w*)$/;
const SAVES_TOO = /^(?:find\w*(?:And|Or)(?:Update|Replace|Modify|Create|New)\w*|(?:get|find|update|first)_?or_?(?:create|new|initialize)\w*|update\w*|replace\w*|upsert\w*|set|merge)$/i;

// Whether the place is part of a search, such as findOne({ role: … }), and not of something that is saved.
export function isSearch(bare, index) {
  for (const a of around(bare, index)) {
    if (a.key && /^(?:where|filter|query|params|headers|select|attributes|include|orderBy|conditions)$/i.test(a.key)) return true;
    if (a.key && /^(?:data|\$set|set|defaults|create|update|values)$/i.test(a.key)) return false;
    if (a.call === undefined) continue;
    if (SAVES_TOO.test(a.call)) {
      if (a.arg > 0) return false;
      const end = closing(bare, a.at);
      const rest = end < 0 ? '' : bare.slice(a.at + 1, end);
      return splitArguments(rest).length > 1 && !/\bwhere\b/.test(splitArguments(rest)[1]); // updateOne({ what to search }, { what to save })
    }
    if (LOOKS_UP.test(a.call) || SHOWS.test(a.call)) return true;
    if (STORES.test(a.call)) return false;
  }
  return false;
}

// Every place where a function sets a field with one of these names: { name, value, index, kind }.
// names: the inside of a pattern, such as "role|is_?admin". everywhere: also in what is searched for, shown or sent.
export function settingsIn(fn, names, { everywhere = false } = {}) {
  fn.settings ??= new Map();
  const key = `${names}${everywhere}`;
  if (!fn.settings.has(key)) fn.settings.set(key, findSettings(fn, names, everywhere));
  return fn.settings.get(key);
}

function findSettings(fn, names, everywhere) {
  const { text, lang, bare } = fn;
  const out = [];
  if (!new RegExp(names, 'i').test(text)) return out;
  const put = (name, index, value, kind) => { if (everywhere || !isSearch(bare, index)) out.push({ name, index, value, kind }); };
  // role: x, "role": x, 'role' => x, role = x, user.role = x, $user->role = x, user["role"] = x
  const arrow = /^(?:php|ruby)$/.test(lang) ? '|=>' : ''; // Elsewhere => begins a function.
  for (const m of text.matchAll(new RegExp(`(?<![\\w$-])(["'\`:]?)(${names})["'\`]?\\s*(?:\\]\\s*)?(?::(?![:=])${arrow}|:?=(?![=>~]))[ \\t]*`, 'gi'))) {
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    const isMember = /(?:\.|->|\[)\s*$/.test(before);
    const isKey = /=>|:(?!=)/.test(m[0].slice(m[1].length));
    if (/\b(?:const|let|var|type|interface|enum|class)\s+$/.test(before) || (/\?\s*[\w.]*$/.test(before) && isKey)) continue;
    if (!isMember && !isKey && !/[(,{]\s*$/.test(before) && lang !== 'csharp') continue; // A variable with this name: the field is set later.
    put(m[2], m.index + m[1].length, valueAt(text, m.index + m[0].length), isMember ? 'member' : isKey ? 'key' : 'name');
  }
  // user.setRole(x), User.builder().role(x)
  for (const m of text.matchAll(new RegExp(`(?:\\.|->)(?:set_?)(${names})\\s*\\(\\s*`, 'gi'))) put(m[1][0].toLowerCase() + m[1].slice(1), m.index, valueAt(text, m.index + m[0].length), 'setter');
  if (/^(java|kotlin)$/.test(lang)) for (const m of text.matchAll(new RegExp(`\\.(${names})\\s*\\(\\s*(?=[\\w"])`, 'gi'))) if (/\bbuilder\(\)/.test(text.slice(Math.max(0, m.index - 1200), m.index))) put(m[1], m.index, valueAt(text, m.index + m[0].length), 'setter');
  // User.create({ email, role })
  if (IS_SCRIPT.test(lang) || lang === 'csharp') for (const m of text.matchAll(new RegExp(`(?<=[{,]\\s*)(${names})\\s*(?=[,}])`, 'gi'))) if (isInObject(text, m.index)) put(m[1], m.index, m[1], 'key');
  readSqlSettings(fn, names, put);
  return out;
}

// INSERT INTO users (email, role) VALUES (?, ?)  with the values behind it, and  UPDATE users SET role = ?
function readSqlSettings({ text }, names, put) {
  const isName = new RegExp(`^["'\`[]?(?:${names})["'\`\\]]?$`, 'i');
  const VALUE = /^(?:\?|%s|\$\d+|:\w+|@\w+)$/;
  const behind = (from) => {
    const rest = text.slice(from, from + 700);
    const m = /bind_param\(\s*["']\w+["']\s*,\s*|(?:execute|executemany|query|run|all|get|queryRow|Exec|QueryRow)\w*\(\s*(?:\w+\s*,\s*)?(?:\[|array\()|^[^;]{0,80}?["'`]\s*,\s*[[(]?/.exec(rest);
    if (!m) return [];
    const at = from + m.index + m[0].length;
    const open = /[[(]$/.test(m[0]) ? at - 1 : text.lastIndexOf('(', at);
    const end = closing(text, open);
    return splitArguments(text.slice(at, end < 0 ? at + 500 : end));
  };
  for (const m of text.matchAll(/\binsert\s+into\s+[\w."`[\]]+\s*\(([^()]{1,1500})\)\s*values\s*\(((?:[^()]|\([^()]*\)){1,2000})\)/gi)) {
    const k = m[1].split(',').findIndex((c) => isName.test(c.trim()));
    if (k < 0) continue;
    const list = splitArguments(m[2]);
    const own = list[k]?.trim() ?? '';
    const value = VALUE.test(own) ? behind(m.index + m[0].length)[list.slice(0, k).filter((v) => VALUE.test(v.trim())).length] : own.replace(/^['"]\s*(?:["']\s*[.+]\s*)?|(?:\s*[.+]\s*["'])?\s*['"]$/g, '').replace(/^\{?(\$[^}]*)\}?$/, '$1');
    if (value) put(m[1].split(',')[k].trim(), m.index, value, 'sql');
  }
  for (const m of text.matchAll(/\bupdate\s+[\w."`[\]]+\s+set\s+([^;"`]{1,1500})/gi)) {
    let n = 0;
    // 'UPDATE users SET role = ?' ends at the quote that it began with.
    const quote = /(["'`])\s*$/.exec(text.slice(Math.max(0, m.index - 30), m.index))?.[1];
    const cut = quote ? m[1].indexOf(quote) : -1;
    const sets = cut < 0 ? m[1] : m[1].slice(0, cut);
    const after = m.index + m[0].length - m[1].length + sets.length;
    for (const part of sets.split(/\bwhere\b/i)[0].split(',')) {
      const p = /^\s*["'`[]?(\w+)["'`\]]?\s*=\s*(\S+)/.exec(part);
      if (!p) continue;
      if (isName.test(p[1])) {
        const value = VALUE.test(p[2]) ? behind(after)[n] : p[2].replace(/^['"]\{?|\}?['"]$/g, '');
        if (value) put(p[1], m.index, /^['"]/.test(p[2]) && !/\$/.test(value) ? `'${value}'` : value, 'sql');
      }
      if (VALUE.test(p[2])) n++;
    }
  }
}

// Whether the names between { and } around `at` make an object, and are not taken out of one: const { role } = req.body
function isInObject(text, at) {
  let depth = 0;
  let open = -1;
  for (let i = at - 1; i >= Math.max(0, at - 3000); i--) {
    const c = text[i];
    if (c === '}' || c === ')' || c === ']') depth++;
    else if (c === '{' || c === '(' || c === '[') {
      if (depth === 0) { open = c === '{' ? i : -1; break; }
      depth--;
    }
  }
  if (open < 0) return false;
  const close = closing(text, open);
  if (close < 0) return false;
  const after = text.slice(close + 1, close + 40);
  return !/^\s*(?:=(?!=)|:\s*\w|\)\s*(?::[^=]{1,30})?(?:=>|\{))/.test(after) && !/\b(?:const|let|var|import|export)\s*$/.test(text.slice(Math.max(0, open - 12), open));
}
