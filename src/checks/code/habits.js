// Habits that make Java, Kotlin, C#, Go and Ruby apps slow or unreliable: values shared by all visitors, files left open, records that are never checked, and errors that nobody sees.
import { MONEY_NAME, PERSON_NAME } from '../names.js';
import { isPhoneApp } from '../phone/index.js';
import { brief } from '../text/reading.js';
import { innerType } from './answers.js';
import { cleanText, codeOf, holds } from './text.js';

const RUNS_ONCE = /^(main|Main|init|Init|Configure\w*|setup|setUp|SetUp|bootstrap|afterPropertiesSet|onStart|contextInitialized|run|seed\w*|Seed\w*|migrate\w*)$/;
const LOOKUP = /categor|\btag|tags?$|role|countr|currenc|status|type|setting|config|language|locale|permission|option|level|plan|region|cit(?:y|ies)|state|faq|menu|feature/i; // Small tables that are meant to be read whole.

export function checkHabits(app, fn, hit) {
  const { info } = fn;
  const { lang } = info;
  const text = codeOf(fn);
  if (!text) return;
  const isServer = app.serverLangs.has(lang) || (lang !== 'kotlin' && /\bextends HttpServlet\b|\bPage_Load\(|\*http\.Request\b|<\s*(?:ApplicationController|ActionController::|Sinatra::)/.test(app.project.codeText));
  const first = fn.isRest ? null : lineOfText(fn, info);
  const at = (index) => (first === null ? fn.line : first + text.slice(0, index).split('\n').length - 1);
  if (fn.isRest) return;

  const isFilling = /seed|InitialData|DataLoader|Bootstrap|Runner$|Job$|Schedul/i.test(fn.cls?.name ?? ''); // Fills the database once.
  leftOpen();
  if (!isFilling) missingRecords();
  if (isServer) {
    loadsAll();
    waits();
    leftovers();
  }
  if (lang === 'go') ignoredErrors();

  function leftOpen() {
    if (/^(java|kotlin)$/.test(lang) && holds(fn, /Cursor/)) for (const m of text.matchAll(/\bCursor\s+(\w+)\s*=\s*[^;]{0,300}?\b(?:rawQuery|query)\s*\(/g)) opened(m, m[1]);
    for (const m of text.matchAll(OPENS[lang])) opened(m, m[1], m[2]);
  }
  function opened(m, name, kind = '') {
    if (fn.cls?.fields.has(name) || name === '_') return;
    const before = text.slice(Math.max(0, m.index - 300), m.index);
    if (/\btry\s*\([^{}]*$|\busing\b[^;{}]*$|\bdefer\b[^\n]*$/.test(before) || /System\.in\b/.test(text.slice(m.index, m.index + 120))) return;
    const after = text.slice(m.index + m[0].length);
    const ends = new RegExp(`\\b${name}(?:\\??\\.Body)?(?:\\?|!!|\\.\\([^()\\n]*\\))?\\.(?:close|Close|Dispose|DisposeAsync|CloseAsync|use|disconnect)\\b|[cC]lose\\w*\\(\\s*${name}\\b|\\b${name}\\s*&\\.close`);
    if (ends.test(after)) return;
    // Someone else may close it: it is returned, kept, or handed to a function of the app.
    if (new RegExp(`\\breturn\\b[^;\\n]*\\b${name}\\b(?!\\.)|=\\s*(?:&|\\*)?${name}\\s*(?:[;,)]|$)|\\bnew\\s+[\\w.<>]+\\([^;]*\\b${name}\\b|\\{[^{}]*\\b\\w+:\\s*${name}\\s*[,}]`, 'm').test(after)) return;
    // bufio.NewScanner(file) only reads it.
    if ([...after.matchAll(new RegExp(`((?:\\w+\\.)?)(\\w+)\\([^()]*\\b${name}\\b(?!\\.)[^()]*\\)`, 'g'))].some((c) => app.byName.has(c[2]) || (/^(set|add|put|register|append|with|New)/.test(c[2]) && !/^(?:bufio|csv|json|xml|gob|gzip|zip|zlib|flate|tar|io|image|binary)\.$/.test(c[1])))) return;
    if (lang === 'go' && /\.Do$|^http\./.test(kind) && !new RegExp(`\\b${name}\\.`).test(after) && !/\breturn\b/.test(after)) return;
    hit('left-open', at(m.index), 'likely', `"${name}" is never closed${lang === 'go' && /^http\.|\.(?:Do|Get|Post)$/.test(kind) ? `. Add defer ${name}.Body.Close()` : ''}`);
  }

  // repository.findById(id).get(), context.Users.First(u => u.Id == id)
  function missingRecords() {
    if (lang === 'java' || lang === 'kotlin') {
      if (holds(fn, /isPresent\(|isEmpty\(|existsById\(|orElse/)) return;
      for (const m of text.matchAll(/\b\w+\.find(?:One)?By\w+\(([^;{}]{0,120}?)\)\s*\.get\(\)/g)) {
        if (/\.get(?:Id|Email|User[nN]ame|Name)\(\)|\b(?:current|principal|auth|saved|logged)\w*/i.test(m[1])) continue; // Something that was there a moment ago.
        if (fn.route || fn.params.some((p) => new RegExp(`\\b${p.name.replace(/\W/g, '')}\\b`).test(m[1]))) return void hit('missing-record', at(m.index), fn.route ? 'likely' : 'potential', `${brief(m[0], 60)} fails when nothing is found`);
      }
      return;
    }
    const LOOKS_UP = { csharp: /(?:\bvar|\b[A-Z]\w*\??)\s+(\w+)\s*=\s*(?:await\s+)?[^;=]{0,200}?\.(?:FindAsync|Find|FirstOrDefaultAsync|FirstOrDefault|SingleOrDefaultAsync|SingleOrDefault)\s*\(/g, ruby: /(?<![\w.])(@?\w+)\s*=\s*[A-Z][\w:]*\.(?:find_by(?:_\w+)?)\b(?!!)/g }[lang];
    if (!LOOKS_UP) return;
    for (const m of text.matchAll(LOOKS_UP)) {
      const name = m[1];
      if (/(?:\b(?:if|elsif|unless|while|until|and|or)|&&|\|\||!)\s*\(*\s*$/.test(text.slice(Math.max(0, m.index - 40), m.index))) continue; // if (user = User.find_by(…))
      const after = text.slice(m.index + m[0].length);
      if (lang === 'csharp' && after.slice(0, Math.max(0, after.search(/;/))).includes('??')) continue; // ?? new Order()
      const use = new RegExp(`(?<![\\w@.])${name}\\.\\w`).exec(after.slice(Math.max(0, after.search(/[;\n]/))));
      if (!use) continue;
      const between = after.slice(0, Math.max(0, after.search(/[;\n]/)) + use.index);
      const line = after.slice(0, after.indexOf('\n', between.length) + 1 || undefined).slice(between.lastIndexOf('\n') + 1);
      if (new RegExp(`(?:\\bif|\\bunless|\\bwhen|\\bswitch|\\bassert\\w*|\\bGuard|ThrowIf\\w*|\\bcase|&&|\\|\\||\\?)[^\\n]*(?<![\\w@])${name}\\b|(?<![\\w@])${name}\\s*(?:\\?|==|!=|is\\b|&\\.|\\?\\?|&&)|\\?\\?\\s*throw|!${name}\\b`).test(`${between}\n${line}`)) continue;
      hit('missing-record', at(m.index), 'likely', `Nothing checks whether "${name}" was found`);
    }
  }

  function loadsAll() {
    if (isFilling || /^(?:init|seed|export|report|sync|count|refresh|reload|rebuild|index(?:All|Into)|migrate|schedul|import|download|clean|purge)/i.test(fn.name)) return;
    if (fn.notes.some((n) => /^(Scheduled|Cacheable|PostConstruct|EventListener|Bean)$/.test(n.name)) || holds(fn, /[pP]age(?:able|Request|Number|Size|Index)?\b|\b[lL]imit\b|paginate|pagy|Take\(|\.per\(/)) return;
    const m = LOADS_ALL[lang].exec(text);
    if (m && !LOOKUP.test(m[1]) && !LOOKUP.test(fn.name)) hit('load-everything', at(m.index), fn.route ? 'likely' : 'potential', `${brief(m[0].replace(/^=\s*/, ''), 50)} has no limit`);
  }

  function waits() {
    if (RUNS_ONCE.test(fn.name)) return;
    const isAsync = fn.head?.items.some((w) => /^(async|suspend)$/.test(w.v));
    const m = lang === 'csharp' ? /\w*Async\([^;{}]{0,200}?\)\s*(?:\.ConfigureAwait\(\s*false\s*\)\s*)?\.(?:Result\b|Wait\(|GetAwaiter\(\)\s*\.GetResult\()/.exec(text)
      : lang === 'kotlin' && isAsync ? /\bThread\.sleep\(|\brunBlocking\b/.exec(text)
        : lang === 'java' && /^(?:Mono|Flux)</.test(fn.type) ? /\.block(?:First|Last)?\(\)|\bThread\.sleep\(/.exec(text) : null;
    if (m) hit('blocking-call', at(m.index), 'likely', `${brief(m[0], 50)} holds a thread until it is done`);
  }

  function leftovers() {
    const m = LEFTOVER[lang]?.exec(text);
    if (m) hit('debug-leftovers', at(m.index), /pry|byebug|debugger|Break\(/.test(m[0]) ? 'confirmed' : 'likely', /pry|byebug|debugger|Break\(/.test(m[0]) ? 'The app stops here and waits for a debugger' : `${m[0].replace(/\($/, '()')} is not kept in the log`);
  }

  // rows, _ := db.Query(…), or a line that only says db.Exec(…)
  function ignoredErrors() {
    for (const m of text.matchAll(/,\s*_\s*:?=\s*((?:\w+\.)*(?:db|DB|Db|tx|conn|rows|stmt|row)\.\w+|(?:os\.(?:Open|Create|ReadFile|OpenFile|WriteFile|Stat)|io(?:util)?\.(?:ReadAll|ReadFile|Copy)|http\.(?:Get|Post|NewRequest)|json\.(?:Marshal|Unmarshal)|\w*[cC]lient\.(?:Do|Get|Post)))\(/g)) {
      if (!/json\.Marshal$|os\.Stat$|\.RowsAffected$/.test(m[1])) hit('swallowed-error', at(m.index), 'likely', `The error of ${m[1]}() is thrown away`);
    }
    for (const m of text.matchAll(/^[ \t]*((?:\w+\.)*(?:db|DB|Db|tx|conn|stmt)\.(?:Exec\w*|Commit)|json\.Unmarshal|\w+\.Scan)\((?![^\n]*\)\.\w)/gm)) if (!/^(?:fmt|bufio)/.test(m[1])) hit('swallowed-error', at(m.index), 'likely', `Nothing looks at the error of ${m[1]}()`);
  }
}

const lineOfText = (fn, info) => {
  const list = fn.list ?? (fn.from === fn.to ? [fn.head] : info.statements.slice(fn.from, fn.to));
  const start = Math.min(...[fn.isBlock ? null : fn.head, ...list].filter((s) => s?.items?.length).map((s) => s.items[0].s));
  return Number.isFinite(start) ? info.file.lineAt(start) : fn.line;
};

const OPENS = {
  java: /(?<![\w.])(\w+)\s*=\s*(?:\(\w+\)\s*)?(new\s+(?:[\w.]+\.)?(?:File(?:Input|Output)Stream|FileReader|FileWriter|BufferedReader|BufferedWriter|RandomAccessFile|Zip(?:Input|Output)Stream|ZipFile|JarFile|Socket)\s*\(|(?:[\w.]+\.)?(?:DriverManager|[dD]ata[sS]ource|ds|\w*[pP]ool)(?:\(\))?\.getConnection\s*\()/g,
  csharp: /(?<![\w.])(\w+)\s*=\s*(new\s+(?:[\w.]+\.)?(?:FileStream|StreamReader|StreamWriter|BinaryReader|BinaryWriter|(?:My|Sqlite|Npg|Ole|Odbc|Oracle)?(?:Sql|SQLite|Db|sql)?Connection)\s*\(|File\.(?:Open\w*|Create|AppendText|CreateText)\s*\()/g,
  go: /(?<![\w.])(\w+)\s*,\s*\w+\s*:?=\s*(os\.(?:Open|Create|OpenFile)|http\.(?:Get|Post|PostForm|Head)|\w*[cC]lient\.(?:Do|Get|Post)|(?:\w+\.)*(?:db|DB|Db|tx|conn|stmt)\.(?:Query|QueryContext|Queryx))\(/g,
  ruby: /(?<![\w.@])(\w+)\s*=\s*(File\.open|TCPSocket\.new|PG\.connect|Mysql2::Client\.new)\((?![^\n]*\bdo\b|[^\n]*\{\s*\|)/g,
};
OPENS.kotlin = /(?<![\w.])(\w+)\s*=\s*((?:[\w.]+\.)?(?:File(?:Input|Output)Stream|FileReader|FileWriter|RandomAccessFile|Zip(?:Input|Output)Stream|ZipFile|Socket)\(|(?:[\w.]+\.)?(?:DriverManager|[dD]ataSource)\.getConnection\()(?![^\n]*\.use\b)/g;

const LOADS_ALL = {
  java: /\b(\w*)(?:[rR]epo(?:sitory)?|[dD]ao)\.findAll\(\s*\)/,
  csharp: /\b_?\w*(?:[cC]ontext|[dD]b)\.(\w+)(?:\.AsNoTracking\(\))?\.ToList(?:Async)?\(\s*\w*\s*\)/,
  go: /\b(?:db|DB|\w+\.(?:db|DB))\.Find\(\s*&(\w+)\s*\)/,
  ruby: /=\s*([A-Z]\w+)\.all\b(?!\s*\.)/,
};
LOADS_ALL.kotlin = LOADS_ALL.java;

const LEFTOVER = {
  java: /\b\w+\.printStackTrace\(\s*\)/,
  kotlin: /\b\w+\.printStackTrace\(\s*\)/,
  csharp: /\bDebugger\.Break\(/,
  ruby: /\bbinding\.(?:pry|irb|break)\b|^[ \t]*(?:byebug|debugger)\s*$/m,
};

// --- Values that belong to one visitor, kept where all visitors share them ---
const ONE_FOR_ALL = /^(Controller|RestController|WebServlet|Service|Component|Repository|ControllerAdvice|Singleton|ApplicationScoped)$/;
const OWN_COPY = /^(Scope|RequestScope|SessionScope|RequestScoped|SessionScoped|ViewScoped|ConversationScoped)$/;
const TOOL = /(?:Service|Repository|Repo|Provider|Client|Factory|Manager|Cache|Config\w*|Url|Uri|Path|Key|Count\w*|Expir\w*|Template|Mapper|Encoder|Validator|Handler|Dao|Dto|Builder|Generator|Store|Logger|Table|Pattern|Limit|Timeout|Prefix|Header)$/i;

export function checkShared(app, info, hit) {
  const { lang } = info;
  const project = app.project;
  if (isPhoneApp(project) && !app.routes.length) return;
  if (lang === 'go') return sharedInGo(app, info, hit);
  if (lang === 'ruby') {
    if (!/_controller\.rb$|controllers\/concerns\/|_helper\.rb$/.test(info.file.path)) return;
    for (const m of cleanText(info).matchAll(/(@@\w+|(?<![\w$])\$[a-z]\w+)\s*(?:\|\|)?=(?![=~])/g)) if (PERSON_NAME.test(m[1].replace(/^\W+/, '')) && !TOOL.test(m[1])) hit('shared-between-visitors', info.file.lineAt(m.index), 'likely', `"${m[1]}" is the same for everybody`);
    return;
  }
  const seen = new Set();
  for (const cls of info.classes) {
    const names = cls.notes.map((n) => n.name);
    const own = cls.name.replace(/\W/g, '') || '(?!)'; // Matches nothing when the name is missing
    const isShared = lang === 'csharp' ? new RegExp(`AddSingleton<[^>]*\\b${own}\\b`).test(project.codeText)
      : (names.some((n) => ONE_FOR_ALL.test(n)) || cls.bases.some((b) => /HttpServlet$|HttpJspBase$/.test(b)) || (lang === 'kotlin' && cls.kind === 'object' && app.routes.length > 0)) && !names.some((n) => OWN_COPY.test(n));
    for (const [name, field] of cls.fields) {
      if (!isShared && !(field.isStatic && app.serverLangs.has(lang))) continue;
      if (field.notes.length || /^(?:final|const|readonly)/.test(field.type) || TOOL.test(name) || TOOL.test(innerType(field.type)) || !(PERSON_NAME.test(name) || /^(?:User|Account|Customer|Member|Cart|Session|Principal)$/.test(innerType(field.type)))) continue;
      for (const m of cls.methods) {
        if (m.name === cls.name || m.isBlock || RUNS_ONCE.test(m.name) || (m.name.toLowerCase() === `set${name.toLowerCase().replace(/^_/, '')}` && m.params.length === 1 && !m.route) || m.notes.some((n) => /^(PostConstruct|Autowired|Scheduled|EventListener|Bean)$/.test(n.name))) continue;
        const text = codeOf(m);
        const plain = name.replace(/\W/g, '');
        const set = new RegExp(`(?<![\\w.])((?:this|${own})\\.)?${plain}\\s*(?:=(?!=)|\\+=)\\s*([^;\\n]*)`).exec(text);
        if (!set || seen.has(name) || (!set[1] && (m.params.some((p) => p.name === name) || new RegExp(`[\\w>\\]]\\s+${plain}\\s*[=;,)]`).test(text.replace(/\b(?:return|else)\s/g, ''))))) continue;
        if (/^(?:null|""|0|false|true)\s*$/.test(set[2])) continue;
        seen.add(name);
        hit('shared-between-visitors', lineOfText(m, info) + text.slice(0, set.index).split('\n').length - 1, 'likely', `"${name}" is the same for everybody`);
      }
    }
  }
}

function sharedInGo(app, info, hit) {
  const text = cleanText(info);
  if (!app.infos.some((i) => i.package === info.package && i.functions.some((f) => f.route)) && !/\*http\.Request|\*gin\.Context|echo\.Context|\*fiber\.Ctx/.test(text)) return;
  const names = new Map();
  for (const m of text.matchAll(/^(?:var[ \t]+|[ \t]+(?=\w+[ \t]*=[ \t]*(?:make\()?map\[))(\w+)[ \t]*([^=\n]*)(?:=[ \t]*([^\n]*))?$/gm)) names.set(m[1], { isMap: /^\s*(?:make\()?map\[/.test(m[3] ?? '') || /^map\[/.test(m[2]), type: m[2] });
  if (!names.size) return;
  const hasLock = app.infos.some((i) => i.package === info.package && /\bsync\.(?:RW)?Mutex\b|\bsync\.Map\b/.test(i.text));
  for (const [name, { isMap, type }] of names) {
    if (TOOL.test(name) || /func|\*sql|\*gorm|\*mongo|\*redis|sessions?\.|regexp|template/.test(type)) continue;
    const isPersonal = PERSON_NAME.test(name);
    if (!(isMap ? !hasLock : isPersonal)) continue;
    for (const fn of app.infos.filter((i) => i.package === info.package).flatMap((i) => i.functions)) {
      if (fn.name === 'init' || fn.name === 'main' || !(fn.route || fn.params.some((p) => /http\.Request|gin\.Context|echo\.Context|fiber\.Ctx/.test(p.type)))) continue;
      const own = codeOf(fn);
      const set = new RegExp(isMap ? `(?<![\\w.])(?:${name}\\[[^\\]\\n]*\\]\\s*(?:=(?!=)|\\+=|\\+\\+)|delete\\(\\s*${name}\\s*,)` : `(?<![\\w.])${name}\\s*=(?!=)`).exec(own);
      if (!set || new RegExp(`(?<![\\w.])(?:var\\s+${name}\\b|${name}(?:\\s*,\\s*\\w+)?\\s*:=)`).test(own)) continue;
      hit('shared-between-visitors', lineOfText(fn, fn.info) + own.slice(0, set.index).split('\n').length - 1, 'likely', isMap ? `Several visitors can change the map "${name}" at the same moment. Go stops the app when that happens` : `"${name}" is the same for everybody`, undefined, fn.info.file.path);
      break;
    }
  }
}

// --- Money in types that round ---
const ROUNDS = { java: /^(?:double|float|Double|Float)$/, kotlin: /^(?:Double|Float)\??$/, csharp: /^(?:double|float|Double|Single)\??$/, go: /^\*?float(?:32|64)$/ };

export function checkMoneyTypes(app, info, hit) {
  const type = ROUNDS[info.lang];
  if (!type) return;
  for (const cls of info.classes) for (const [name, field] of cls.fields) if (MONEY_NAME.test(name) && type.test(field.type)) hit('money-rounding', field.line, 'likely', `"${name}" is a ${field.type.replace(/[?*]/g, '')}`);
}
