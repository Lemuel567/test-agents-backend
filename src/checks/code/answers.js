// What Java, Kotlin, C#, Go and Ruby apps give away in their logs and answers, and what they take in without looking: whole records and files.
import { brief, SECRET_WORD } from '../text/reading.js';
import { FORMATS, shortPath } from './names.js';
import { lastName } from './passwords.js';
import { codeOf, holds, statementsOf } from './text.js';
import { each, pathOf, textOf, valuesOf } from './trees.js';

const LOGS = {
  java: /^(?:\w*[lL]og(?:ger)?|LOG(?:GER)?|Timber)\.(?:trace|debug|info|warn(?:ing)?|error|fatal|severe|fine|log|d|i|w|e|v)\(\)$|^System\.(?:out|err)\.print\w*\(\)$|^println\(\)$/,
  csharp: /^(?:this\.)?(?:_?\w*[lL]og(?:ger)?|Log|Trace|Debug)\.(?:Log\w*|Write\w*|Info\w*|Debug|Warn\w*|Error|Fatal|Verbose)\(\)$|^Console\.Write\w*\(\)$/,
  go: /^(?:\w+\.)?(?:log|\w*[lL]og(?:ger)?|logrus|slog|sugar)\.(?:Print\w*|Fatal\w*|Panic\w*|Info\w*|Debug\w*|Warn\w*|Error\w*|Trace\w*)\(\)$|^fmt\.Print\w*\(\)$/,
  ruby: /^(?:Rails\.logger|\w*log(?:ger)?)\.(?:debug|info|warn|error|fatal)\(\)$|^(?:puts|p|pp)\(\)$/,
};
LOGS.kotlin = LOGS.java;

const BROAD = /^(?:final\s*)?(?:java\.lang\.)?(?:Exception|Throwable|RuntimeException|Error|SQLException|IOException|DataAccessException|SystemException|SqlException|DbException|DbUpdateException|StandardError)$/;
const PASSWORD_FIELD = /^_?(?:password|passwd|pwd|password_?hash|hashed_?password|encrypted_?password|password_?digest|user_?password|salt)$/i;
const HOLDS_POWER = /^_?(?:role|roles|user_?role|is_?admin|admin|balance|credits?|is_?verified|verified|permissions?|authorities|is_?premium|is_?superuser|is_?staff)$/i;
const isHidden = (field) => field.notes.some((n) => /^(JsonIgnore|IgnoreDataMember|Transient|XmlIgnore|NotMapped|JsonView|BindNever|ReadOnly)$/.test(n.name) || (n.name === 'JsonProperty' && n.items.some((w) => /WRITE_ONLY|READ_ONLY/.test(w.v)))) || /json:"-"/.test(field.tag ?? '');

export function checkAnswers(app, fn, hit) {
  const { info } = fn;
  const { lang } = info;
  const text = codeOf(fn);
  const line = (v) => info.file.lineAt(v.s);
  const isAnswer = Boolean(fn.route) || fn.notes.some((n) => n.name === 'ExceptionHandler') || /\b(?:HttpServletResponse|ResponseWriter|gin\.Context|echo\.Context|fiber\.Ctx|HttpContext)\b/.test(fn.params.map((p) => p.type).join(' ')) || (lang === 'csharp' && /\.as[cp]x\.cs$/i.test(info.file.path)) || (lang === 'ruby' && /_controller\.rb$/.test(info.file.path));
  const handled = fn.notes.some((n) => n.name === 'ExceptionHandler') ? fn.params.find((p) => BROAD.test(p.type)) : null;

  for (const s of statementsOf(fn)) {
    if (!s) continue;
    const seq = valuesOf(s, info);
    each(seq, (v) => {
      for (let n = 0; n <= v.steps.length; n++) {
        const step = n === 0 ? v : v.steps[n - 1];
        if (step.args) logged(shortPath(pathOf(v, n), lang).replace(/::/g, '.'), step, v);
      }
    });
    if (isAnswer) errorsShown(s, seq);
  }
  if (isAnswer) usersSent();
  if (fn.route || isAnswer) wholeRecords();
  uploads();

  // "pass" can also be one pass over a list. A hash that is shown is no password.
  function isPassOver(x) {
    return /^pass$/i.test(wordOf(x)) && !holds(fn, /passw|log_?in(?!fo)|sign_?in|credential|user_?name/i);
  }
  function isHashed(x) {
    return x.kind === 'name' && !x.steps.length && holds(fn, new RegExp(`\\b${x.name.replace(/\W/g, '')}\\b[^\\n=]*=[^\\n=]*(?:[hH]ash|bcrypt|BCrypt|[eE]ncrypt|[dD]igest|[mM]ask|[rR]edact)`));
  }
  function logged(path, step, v) {
    if (!LOGS[lang].test(path)) return;
    for (const a of step.args) {
      const shown = shownIn(a).find((x) => SECRET_WORD.test(wordOf(x)) && !/^token$/i.test(wordOf(x)));
      if (shown && (isPassOver(shown) || isHashed(shown))) continue;
      if (shown) return hit('personal-data-in-logs', line(v), 'confirmed', `${brief(textOf(info, shown), 50)} is logged`);
    }
  }

  // The text of an error, sent to the visitor.
  function errorsShown(s, seq) {
    const caught = handled?.name ?? caughtIn(s, info);
    if (!caught) return;
    const code = info.text.slice(s.items[0]?.s ?? s.start, s.end);
    const word = caught.replace(/\W/g, '');
    const whole = new RegExp(`\\b${word}\\.printStackTrace\\((?!\\s*\\))|\\bgetStackTraceAsString\\(\\s*${word}|\\bgetStackTrace\\(\\s*${word}|\\b${word}\\.(?:StackTrace\\b|backtrace\\b|ToString\\(\\))`).test(code);
    const part = new RegExp(`\\b${word}\\.(?:getMessage\\(\\)|getLocalizedMessage\\(\\)|toString\\(\\)|Message\\b|InnerException\\b|message\\b|Error\\(\\)|localizedMessage\\b|inspect\\b|to_s\\b)|#\\{${word}\\}`).test(code) || (lang !== 'go' && /\breturn\b|print|write|body\(/i.test(code) && new RegExp(`[(+,]\\s*${word}\\s*[),+]`).test(code) && !/log|throw|raise/i.test(code));
    if (!whole && !part) return;
    const names = seq.length ? seq.filter((x) => x.op === undefined).map((x) => pathOf(x)).join(' ') : '';
    if (/^(?:throw|raise)\b/.test(code) || LOGS[lang].test(names) || /^(?:this\.)?_?\w*(?:[lL]og(?:ger)?|LOG(?:GER)?)\b/.test(code)) return;
    const sends = {
      java: /^\s*return\b|\.(?:getWriter|getOutputStream)\(\)\s*\.|^\s*(?:out|writer|pw)\.(?:print|write|append)|\.sendError\(|\.(?:addAttribute|setAttribute|addObject|addFlashAttribute|put)\(\s*"/,
      csharp: /^\s*return\b|Response\.Write|\b(?:lbl|lit|label|msg|txt)\w*\.(?:Text|InnerHtml)\s*=|(?:ViewBag|ViewData|TempData)\b/i,
      go: /http\.Error\(|\.(?:JSON|String|AbortWithStatusJSON|AbortWithError|SendString|Status|HTML|IndentedJSON)\(|fmt\.Fprint\w*\(\s*(?:w|rw|res\w*)\b|\bw\.Write\(|[rR]espond\w*\(|[wW]riteError\w*\(|[sS]endError\w*\(/,
      ruby: /\brender\b|\bjson\b|\bflash\b|\bhalt\b|\bbody\b/,
    }[lang === 'kotlin' ? 'java' : lang];
    if (!sends.test(code) && !(lang === 'kotlin' && /call\.respond/.test(code))) return;
    // A mistake in what the visitor typed may be explained. A failure of the server may not.
    if (lang === 'go' && (!/\b5\d\d\b|InternalServerError/.test(code) || /json\.Marshal|\.Encode\(|\.Execute(?:Template)?\(/.test(beforeOf(s, info)))) return;
    if (/\b4\d\d\b|BAD_REQUEST|badRequest\(|UNPROCESSABLE|NOT_FOUND|CONFLICT/.test(code) && !whole) return;
    hit('error-details-leak', s.line, whole ? 'confirmed' : 'likely', whole ? 'The answer holds the full error report' : 'The text of any error is sent to the visitor');
  }

  // Answers that hold a whole user, with the password field.
  function usersSent() {
    if (project().hidesPasswords) return;
    const spots = [];
    const typed = fn.route?.answersText || /ResponseEntity|ActionResult/.test(fn.type) ? innerType(fn.type) : '';
    if (typed && fn.route) spots.push({ type: typed, line: fn.line });
    for (const s of statementsOf(fn)) if (s) each(valuesOf(s, info), (v) => {
      for (let n = 0; n <= v.steps.length; n++) {
        const step = n === 0 ? v : v.steps[n - 1];
        if (!step.args?.length) continue;
        const path = pathOf(v, n);
        const which = { java: /ResponseEntity\.(?:ok|status\(\)\.body)\(\)$|\.body\(\)$|^new ResponseEntity\(\)$|(?:^|\.)respond\(\)$/, csharp: /^(?:Ok|Json|new JsonResult|new OkObjectResult|new ObjectResult)\(\)$/, go: /\.NewEncoder\(\)\.Encode\(\)$|^json\.Marshal\w*\(\)$|\.(?:JSON|IndentedJSON|PureJSON)\(\)$/, ruby: /^render\(\)$/ }[lang === 'kotlin' ? 'java' : lang];
        if (!which.test(path)) continue;
        const arg = lang === 'ruby' ? step.args.find((a) => a.label === 'json') : step.args.at(lang === 'go' ? -1 : 0);
        const value = arg?.find((x) => x.op === undefined);
        if (!value || (lang === 'ruby' && step.args.some((a) => /^(only|except|serializer|each_serializer|methods)$/.test(a.label ?? '')))) continue;
        spots.push({ type: typeOfValue(value), line: line(v) });
      }
    });
    for (const spot of spots) {
      const cls = spot.type && userClass(spot.type);
      if (!cls) continue;
      hit('whole-user-sent', spot.line, 'likely', `The answer holds a whole ${cls.name}, with "${cls.secret}"`);
      return;
    }
  }

  function typeOfValue(v) {
    if (v.kind !== 'name' && v.kind !== 'new') return '';
    if (v.kind === 'new') return v.name;
    if (lang === 'ruby') {
      if (/^[A-Z]/.test(v.name)) return /^(?:all|find|find_by!?|where|first|last)$/.test(v.steps[0]?.name ?? '') && v.steps.length <= 2 ? v.name : '';
      if (v.steps.length || v.args) return '';
      const made = new RegExp(`(?<![\\w@])${v.name}\\s*(?:\\|\\|)?=\\s*([A-Z]\\w*)\\.(?:all|find|find_by!?|where|first|last|new|create!?)\\b(?![^\\n]*\\.(?:select|pluck|map|as_json))`).exec(info.text);
      return made?.[1] ?? (/^@?current_user$/.test(v.name) ? 'User' : '');
    }
    if (v.args || v.steps.length) return '';
    const p = fn.params.find((x) => x.name === v.name);
    if (p) return innerType(p.type);
    const name = v.name.replace(/\W/g, '');
    const declared = lang === 'go' ? new RegExp(`\\bvar\\s+${name}\\s+((?:\\[\\])?\\*?[\\w.]+)|\\b${name}(?:\\s*,\\s*\\w+)?\\s*:=\\s*&?((?:\\[\\])?\\*?[\\w.]+)\\{`).exec(text) : lang === 'kotlin' ? new RegExp(`\\b${name}\\s*:\\s*([\\w<>?]+)`).exec(text) : new RegExp(`(?:^|[;{(\\s])((?:List|Set|Optional|IEnumerable|ICollection|IList|Page)?<?[A-Z]\\w*(?:>|\\[\\])?)\\??\\s+${name}\\s*[=;:]`).exec(text);
    if (declared) return innerType(declared[1] ?? declared[2]);
    // var user = await _context.Users.FindAsync(id)
    const table = lang === 'csharp' ? new RegExp(`\\b${name}\\s*=\\s*(?:await\\s+)?_?\\w*(?:[cC]ontext|[dD]b)\\.(\\w+)\\.(?![^;]*\\.Select\\()`).exec(text)?.[1] : null;
    return table ? innerType(tableType(table)) : '';
  }

  function tableType(name) {
    for (const i of app.infos) for (const c of i.classes) if (c.bases.some((b) => /DbContext$/.test(b)) && c.fields.has(name)) return c.fields.get(name).type;
    return '';
  }

  // A class of the app that holds a password which is not kept out of answers.
  function userClass(type) {
    const cls = app.classOf(type);
    if (!cls) return null;
    if (lang === 'ruby') {
      const own = cls.info.text;
      if (!/has_secure_password/.test(own) || /as_json|serializable_hash|to_json|Serializer/.test(own) || app.classes.has(`${cls.name}Serializer`)) return null;
      return { name: cls.name, secret: 'password_digest' };
    }
    if (/Dto$|DTO$|Response$|View(?:Model)?$|Request$|Input$/i.test(cls.name) || cls.notes.some((n) => n.name === 'JsonIgnoreProperties' && n.items.some((w) => w.t === 'str' && /pass/i.test(JSON.stringify(w.parts))))) return null;
    for (const [name, field] of cls.fields) if (PASSWORD_FIELD.test(name) && !isHidden(field) && !getterHidden(cls, name)) return { name: cls.name, secret: name };
    return null;
  }

  // A record of the database that is filled from everything the visitor sends.
  function wholeRecords() {
    if (lang === 'ruby') return;
    if (lang === 'go') {
      for (const m of text.matchAll(/(?:Decode|Bind(?:JSON|Query|Body)?|ShouldBind\w*|BodyParser)\(\s*&(\w+)\s*\)/g)) {
        const type = new RegExp(`\\bvar\\s+${m[1]}\\s+\\*?([\\w.]+)|\\b${m[1]}\\s*:=\\s*&?([\\w.]+)\\{`).exec(text);
        const cls = type && app.classOf(type[1] ?? type[2]);
        const field = cls && [...cls.fields].find(([name, f]) => HOLDS_POWER.test(name) && !isHidden(f))?.[0];
        if (field && new RegExp(`\\.(?:Create|Save|Updates|Insert\\w*)\\(\\s*&?${m[1]}\\b`).test(text) && !new RegExp(`\\b${m[1]}\\.${field}\\s*=`).test(text)) hit('mass-assignment', fn.line, 'likely', `Visitors can also set "${field}" of a ${cls.name}`);
      }
      return;
    }
    if (!fn.route) return;
    for (const p of fn.params) {
      const cls = app.classOf(p.type);
      if (!cls || p.notes.some((n) => /^(Bind|AuthenticationPrincipal|SessionAttribute|PathVariable)$/.test(n.name))) continue;
      const isRecord = cls.notes.some((n) => /^(Entity|Table|Document|Node)$/.test(n.name)) || (lang === 'csharp' && app.infos.some((i) => i.classes.some((c) => c.bases.some((b) => /DbContext$/.test(b)) && [...c.fields.values()].some((f) => innerType(f.type) === cls.name))));
      if (!isRecord) continue;
      const field = [...cls.fields].find(([name, f]) => HOLDS_POWER.test(name) && !isHidden(f))?.[0];
      if (!field) continue;
      const name = p.name.replace(/\W/g, '');
      const isSaved = new RegExp(`\\.(?:save\\w*|saveAndFlush|insert\\w*|persist|merge|create\\w*|register\\w*|update\\w*|add\\w*|Add\\w*|Update\\w*|Entry|Attach|Create\\w*|Save\\w*)\\(\\s*${name}\\b`).test(text);
      const isSetAfter = new RegExp(`\\b${name}\\.(?:set${field[0].toUpperCase()}${field.slice(1)}\\(|${field}\\s*=(?!=))`).test(text);
      if (isSaved && !isSetAfter) hit('mass-assignment', fn.line, 'likely', `Visitors can also set "${field}" of a ${cls.name}`);
    }
  }

  function uploads() {
    const isFile = fn.params.some((p) => /\b(?:MultipartFile|FilePart|IFormFile\w*|HttpPostedFile\w*|Part|multipart\.\w*File\w*)\b/.test(p.type)) || holds(fn, /\.(?:FormFile|getPart|SaveAs|getSubmittedFileName|getOriginalFilename)\(|\.original_filename\b|\.PostedFile\b/);
    if (!isFile) return;
    const stores = { java: /transferTo\(|Files\.(?:write|copy)\(|FileOutputStream\(|FileCopyUtils|copyInputStreamToFile|writeByteArrayToFile/, csharp: /\.CopyTo(?:Async)?\(|\.SaveAs\(|new FileStream\(|File\.(?:WriteAllBytes|Create)\w*\(/, go: /os\.(?:Create|OpenFile|WriteFile)\(|SaveUploadedFile\(|SaveFile\(|ioutil\.WriteFile\(/, ruby: /File\.(?:open|binwrite|write|new)\(|FileUtils\.(?:cp|mv|copy|move)|IO\.(?:binwrite|write)/ }[lang === 'kotlin' ? 'java' : lang];
    const m = stores.exec(text);
    if (!m || app.checksFiles) return;
    app.checksFiles = app.infos.some((i) => i.lang === lang && i.functions.some((f) => TAKES_FILE.test(codeOf(f)) && CHECKS_FILE.test(codeOf(f))));
    if (!app.checksFiles) hit('upload-unrestricted', fn.line + text.slice(0, m.index).split('\n').length - 1, 'likely', 'The type of the file is never checked');
  }

  function project() {
    return app.project;
  }
}

const TAKES_FILE = /MultipartFile|FilePart|IFormFile|HttpPostedFile|FileUpload|PostedFile|\bPart\b|FormFile\(|multipart\.|original_filename|getPart\(/;
const CHECKS_FILE = /[cC]ontent-?_?[tT]ype|[eE]xtension|\bExt\(|extname|endsWith|EndsWith|HasSuffix|mime|Mime|MIME|Tika|[aA]llowed|ALLOWED|DetectContentType|isImage|IsImage|ImageIO\.read|Image\.(?:FromStream|Load|Decode)|isValid|IsValid|validat|Validat/;

// The values that a text shows: also those inside String.format(…) and "…" + x.
function shownIn(seq) {
  return seq.flatMap((x, k) => {
    if (x.op !== undefined || /^(==|!=|<|>|\?)$/.test(seq[k + 1]?.op ?? '') || /^(==|!=)$/.test(seq[k - 1]?.op ?? '')) return [];
    if (x.kind === 'text') return [...x.parts.flatMap((p) => (typeof p === 'string' ? [] : shownIn(p))), ...x.steps.flatMap((s) => (/^(format|formatted)$/.test(s.name) ? s.args.flatMap(shownIn) : []))];
    if (x.kind === 'group' || (x.args && FORMATS.test(pathOf(x))) || x.steps.some((s, i) => s.args && FORMATS.test(pathOf(x, i + 1)))) return [...(x.args ?? []), ...x.steps.flatMap((s) => s.args ?? [])].flatMap(shownIn);
    return [x];
  });
}
// user.getPassword() → password, userPassword → password
const wordOf = (v) => lastName(v).replace(/^(?:get|is)(?=[A-Z])/, '').replace(/^(?:user|new|old|plain|raw|my|db|the)_?(?=[Pp]ass)/i, '');

const getterHidden = (cls, name) => cls.methods.some((m) => m.name.toLowerCase() === `get${name.toLowerCase()}` && m.notes.some((n) => /^JsonIgnore$/.test(n.name)));

// "ResponseEntity<List<User>>" → "User"
export function innerType(type) {
  let t = type.replace(/^[*&[\]]+/, '');
  for (let m; (m = /^(?:[\w.]*\.)?(?:ResponseEntity|HttpEntity|ActionResult|Task|ValueTask|List|Set|Collection|Iterable|Optional|Page|Slice|Mono|Flux|CompletableFuture|IEnumerable|IList|ICollection|IQueryable|DbSet|IActionResult|MutableList|ArrayList)<(.+)>\??$/.exec(t));) t = m[1];
  return t.replace(/\?$|\[\]$/g, '').split('.').at(-1);
}

// The code just before the block that a statement is in: "b, err := json.Marshal(data)".
function beforeOf(s, info) {
  const owner = s.inside?.owner;
  return owner ? info.text.slice(info.statements[Math.max(0, owner.index - 1)].start, s.inside.s) : '';
}

// The name of the error inside catch (Exception e) { … }, if err != nil { … } and rescue => e.
function caughtIn(s, info) {
  if (info.lang === 'ruby') {
    if (!s.inside) return null;
    for (let i = s.index - 1; i >= s.inside.from; i--) {
      const x = info.statements[i];
      if (x.level !== s.level || x.items[0]?.v !== 'rescue') continue;
      const code = info.text.slice(x.items[0].s, x.end);
      const m = /^rescue\s*(?:(?:StandardError|Exception|ActiveRecord::StatementInvalid)\s*)?=>\s*(\w+)/.exec(code);
      return m?.[1] ?? null;
    }
    return null;
  }
  for (let b = s.inside; b; b = b.owner.inside) {
    const { items } = b.owner;
    const at = items.indexOf(b);
    if (info.lang === 'go') {
      const head = info.text.slice(items[0].s, b.s);
      const m = /\b(\w*[eE]rr)\s*!=\s*nil\s*$/.exec(head);
      if (m) return m[1];
    } else if (items[at - 1]?.t === 'group' && items[at - 2]?.v === 'catch') {
      const words = items[at - 1].items.filter((w) => w.t === 'id' || w.v === '.').map((w) => w.v);
      const [name, type] = info.lang === 'kotlin' ? [words[0], words.slice(1).join('')] : [words.at(-1), words.slice(0, -1).join('')];
      return BROAD.test(type) || (info.lang === 'csharp' && /^System\./.test(type) && BROAD.test(type.slice(7))) ? name : null;
    }
    info.heads ??= new Set(info.functions.map((f) => f.head));
    if (info.heads.has(b.owner)) return null;
  }
  return null;
}
