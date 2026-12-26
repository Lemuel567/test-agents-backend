// Login codes, tokens and cookies that come from an ordinary random generator, also when the number goes through other variables and functions first.
import { follow } from './follow.js';
import { FORMATS, handsOn, PASS, shortPath } from './names.js';
import { holds } from './text.js';
import { each, pathOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

// What gives numbers that can be worked out. SecureRandom and its like do not.
const MAKES = {
  java: /^new (?:Splittable)?Random\(\)\.\w+\(\)|^Math\.random\(\)|^ThreadLocalRandom\.current\(\)\.\w+\(\)/,
  kotlin: /^Random(?:\(\))?\.\w+\(\)|^Math\.random\(\)|^ThreadLocalRandom\.current\(\)\.\w+\(\)|(?<!ecure\w*)\.random\(\)/,
  csharp: /^new (?:System\.)?Random\(\)\.\w+\(\)|^(?:System\.)?Random\.Shared\.\w+\(\)/,
  go: /^rand\.(?!New)\w+\(\)/,
  ruby: /^(?:Kernel\.)?rand(?:\(\))?$|^(?:Kernel\.)?rand(?:\(\))?\.|^Random\.(?:rand|bytes|hex|alphanumeric)\(\)|^Random\.new(?:\(\))?\.\w+|\.(?:sample|shuffle)(?:\(\))?(?:\.|$)/,
  python: /^(?:(?:np|numpy)\.)?random\.(?:random|randint|randrange|randbytes|choices?|sample|getrandbits|uniform|triangular|\w+variate|gauss|rand|integers|bytes)\(\)|^(?:randint|randrange|randbytes|getrandbits|normalvariate|choices)\(\)$/,
};
const MAY_MAKE = /[rR]andom|\brand\b|\.(?:sample|shuffle)\b/;
const GENERATOR = /(?<![\w.$])(@?\w+)\s*(?::\s*[\w.]*Random\??\s*)?:?=\s*(?:new\s+)?(?:[\w.]+\.)?(?:Random\(|Random\.new\b|rand\.New\()/g; // Random random = new Random()
const GENERATOR_IN_PYTHON = /(?:(?<![\w.$])|(?<=\b(?:self|this)\.))(\w+)\s*(?::\s*[\w.]+\s*)?=\s*(?:(?:random\.)?Random|(?:np|numpy)\.random\.(?:default_rng|RandomState))\(/g; // Random.new() is the safe one of another library.
const FILLS_BYTES = /\.(?:nextBytes|NextBytes|Read)\(\)$/;
const COLLECTS = /^(?:append|Append|add|Add|push|insert|WriteString|WriteByte|WriteRune|<<)$/;
const TAKES_ONE = /^(?:charAt|get|elementAt|ElementAt|substring|Substring|at|slice|codePointAt)$/; // LETTERS.charAt(random.nextInt(26))
const CONVERTS = /^(?:(?:Integer|Long|Short|Float|Double|Math|MathF|Character|Convert|strconv|math|BigInteger|BitConverter|Encoding\.\w+|strings|string|int\d*|uint\d*|float\d+|byte|rune|char|format|sprintf)(?:\.\w+)*|String)\(\)$|(?:Base64|Hex|base64|hex)\w*(?:\.|\(\)\.)(?:\w+(?:\(\))?\.)*\w+\(\)$/;
const CONVERTS_IN_PYTHON = /^(?:int|hex|oct|bin|abs|round|float|chr|math\.\w+|hashlib\.\w+|uuid\.UUID|(?:base64\.)?\w*b\d\dencode|(?:binascii\.)?hexlify)\(\)$/;
const COUNTS = /^(?:length|size|count|Length|Count|indices|equals|Equals|equalsIgnoreCase|compareTo|isEmpty|contains|startsWith)$/;
const MAPS = /^(?:Select|SelectMany|map|mapToObj|mapToInt|flatMap|generate|Generate|times|Aggregate)$/; // Enumerable.Range(0, 32).Select(_ => LETTERS[random.Next(26)])
const MAKES_LIST = /(?:^|\.)(?:List|Array|\w*Array|buildString|map\w*|times|collect|generate|joinToString|new)\(?\)?$/; // List(6) { … }

const CODE = /token|secret|passw|otp(?![a-z])|(?:^|_)pin(?![a-z])|[a-z]P(?:in|IN)(?![a-z])|pin_?code|session_?(?:id|key)|api_?key|(?:reset|verif\w*|auth\w*|login|access|activation|confirm\w*|security|recovery|one_?time)_?code|nonce|(?<!re)salt|remember_?me|csrf/i;
const NOT_CODE = /design|css|style|colou?r|type|name$|length|count|index|size|expir|tokeni[sz]|limit|delay|timeout|total/i;
export const isCodeName = (name) => CODE.test(name) && !NOT_CODE.test(name);
const MAKES_CODE = /^(?:generate|gen|create|make|new|random|build|get|next)_?\w*?(?:code|key|password|pwd)$/i; // generateCode(): it may also be for a coupon.

// Whether a value comes from such a generator: NO, TOLD when a place it went through is already in the report, or NEW. One weak generator is one flaw, not one for every place that uses its codes.
const NO = 0;
const TOLD = 1;
const NEW = 2;
const most = (list) => Math.max(NO, ...list);
const gives = new WeakMap(); // Function → the same for what it hands back

// Returns what has to see each statement of a function, or null when there is nothing to watch.
export function watchRandom(app, fn, hit) {
  const { info } = fn;
  const { lang } = info;
  if (!MAKES[lang] || (!(info.mayBeRandom ??= MAY_MAKE.test(info.text)) && !holds(fn, /cookie|session|token|code|pin|otp/i))) return null;
  const makes = lang === 'go' ? goGenerator(info) : MAKES[lang];
  info.generators ??= new Set([...info.text.matchAll(lang === 'python' ? GENERATOR_IN_PYTHON : GENERATOR)].map((m) => m[1].replace(/^@/, '')));
  const numbers = new Map(); // Names that hold such a random value → TOLD or NEW
  let env = null;

  const levelOf = (seq) => most(seq.map((v) => (v.op === undefined ? comesFrom(v) : NO)));
  const plainPath = (v, n) => shortPath(pathOf(v, n), lang).replace(/^(?:this|self)\./, '');
  const isThis = (v) => /^(?:this|self)$/.test(v.name);

  // Goes along a value step by step: Float.toString(number).substring(2)
  function comesFrom(v) {
    let own = NO;
    if (v.kind === 'text') own = most(v.parts.map((p) => (typeof p === 'string' ? NO : levelOf(p))));
    else if (v.kind === 'group' || (v.kind === 'new' && !/Random$/.test(v.name))) own = most((v.args ?? []).map(levelOf));
    else if (v.kind === 'name') own = numbers.get(v.name) ?? (v.args || lang === 'ruby' ? afterCall(v, 0, NO) : NO);
    for (let n = 1; n <= v.steps.length; n++) {
      const step = v.steps[n - 1];
      if (step.index) own ||= most(step.index.map(levelOf));
      else if (step.args || lang === 'ruby') own = afterCall(v, n, own);
      else if (COUNTS.test(step.name)) own = NO;
      else if (n === 1 && isThis(v)) own = numbers.get(step.name) ?? NO;
    }
    return own;
  }

  function afterCall(v, n, on) {
    const step = n === 0 ? v : v.steps[n - 1];
    const args = step.args ?? [];
    if (COUNTS.test(step.name) || args.some((a) => a.some((x) => /ecureRandom/.test(pathOf(x))))) return NO; // sample(8, random: SecureRandom)
    const path = plainPath(v, n);
    if (makes.test(path) || isGenerator(v, n - 1)) return NEW;
    const given = args.length && (TAKES_ONE.test(step.name) || MAPS.test(step.name) || CONVERTS.test(path) || (lang === 'python' && CONVERTS_IN_PYTHON.test(path)) || PASS[lang].test(path) || handsOn(path, lang) || FORMATS.test(path)) ? most(args.map(levelOf)) : NO;
    if (given) return given;
    if (step.block && MAKES_LIST.test(path) && isRandomBlock(step.block)) return NEW;
    return on || most(env.find(step.args ? v : { ...v, args: n ? v.args : [], steps: n ? v.steps.with(n - 1, { ...step, args: [] }) : v.steps, paths: null }, n).map((target) => givesRandom(app, target)));
  }
  // random.nextInt(), this.random.nextInt()
  const isGenerator = (v, n) => v.kind === 'name' && !v.args && (n === 0 ? info.generators.has(v.name.replace(/^@/, '')) : n === 1 && isThis(v) && info.generators.has(v.steps[0].name));
  // List(6) { ('a'..'z').random() }
  const isRandomBlock = (b) => info.statements.slice(b.from, b.to).some((s) => s && levelOf(valuesOf(s, info)));

  // key = random.choice(keys) takes one of several that are there already. random.choice(LETTERS) makes something new.
  const isPicked = (seq) => lang === 'python' && seq.length === 1 && /\.choice\(\)$/.test(pathOf(seq[0])) && !seq[0].steps.at(-1).args[0]?.some((x) => x.kind === 'text' || /ascii|digit|letter|alpha|char|symbol|number/i.test(pathOf(x)));

  const line = (v) => info.file.lineAt(v.s);
  const found = (v, name, what, certainty = 'likely') => hit?.('predictable-token', line(v), certainty, name ? `"${name}" comes from an ordinary random generator` : `${what} comes from an ordinary random generator`);

  return (s, now) => {
    env = now;
    const seq = valuesOf(s, info);
    const at = seq.findIndex((x) => x.op !== undefined && /^(?:=|:=|\+=|<<)$/.test(x.op) && !x.word);
    if (at > 0) assigned(seq.slice(0, at), seq.slice(at + 1), seq[at].op);
    each(seq, (v) => calls(v));
    const back = now.answerIn(s);
    const level = back?.length ? levelOf(back) : NO;
    if (!level) return;
    const isSure = isCodeName(fn.name) && !/^(?:is|has|check|verify|validate|save|send)/i.test(fn.name);
    gives.set(fn, isSure ? TOLD : level);
    if (level === TOLD || !(isSure || (MAKES_CODE.test(fn.name) && !NOT_CODE.test(fn.name)))) return;
    if (!isSure && /cache/i.test(`${info.file.path} ${now.text}`)) return;
    found(back.find((x) => x.op === undefined), null, `What ${fn.name}() gives`, isSure ? 'likely' : 'potential');
  };

  function assigned(left, right, op) {
    const colon = left.findIndex((x) => x.op === ':');
    const target = colon > 0 ? left[colon - 1] : left.findLast((x) => x.op === undefined);
    if (!target || target.kind !== 'name') return;
    const last = target.steps.at(-1) ?? target;
    const key = last.index?.[0]?.[0]; // session[:otp] = …
    const name = (key?.kind === 'text' ? plainOf(key.word) : key?.kind === 'sym' ? key.name.replace(/^:/, '') : last.index ? textBehind(last.index[0]) : last.name).replace(/^@/, '');
    const isPlain = !target.steps.length || (/^(this|self)$/.test(target.name) && target.steps.length === 1);
    const level = isPicked(right) ? NO : levelOf(right);
    if (!level) {
      if (isPlain && (op === '=' || op === ':=')) numbers.delete(name);
      return;
    }
    if (info.generators.has(name) && right.some((x) => /Random\(\)$|rand\.New\(\)$/.test(pathOf(x)))) return;
    const isCookie = last.index && /^(?:response\.)?cookies?\b/i.test(pathOf(target));
    if (level === NEW && isCodeName(name)) found(target, name);
    else if (level === NEW && isCookie) found(target, null, `The "${name}" cookie`);
    numbers.set(isPlain ? name : target.name.replace(/^@/, ''), isCodeName(name) || isCookie ? TOLD : level);
  }

  // name = "remember_me", and then session[name] = …
  function textBehind(seq) {
    const [v] = seq ?? [];
    if (lang !== 'python' || seq?.length !== 1) return '';
    if (v.kind === 'text') return plainOf(v.word);
    return v.kind === 'name' && !v.args && !v.steps.length ? new RegExp(`(?<![\\w.])${v.name}\\s*=\\s*[rbfu]{0,2}["']([\\w-]+)`).exec(env.text)?.[1] ?? '' : '';
  }

  function isNew(seq) {
    return Boolean(seq) && levelOf(seq) === NEW;
  }
  function calls(v) {
    for (let n = 0; n <= v.steps.length; n++) {
      const step = n === 0 ? v : v.steps[n - 1];
      const { args } = step;
      if (!args?.length) continue;
      const path = plainPath(v, n);
      if (FILLS_BYTES.test(path) && (isGenerator(v, n - 1) || makes.test(path))) {
        if (args[0][0]?.kind === 'name') numbers.set(args[0].at(-1).name, NEW);
        continue;
      }
      const added = n === 1 && v.kind === 'name' && !v.args && COLLECTS.test(step.name) ? levelOf(args.at(-1)) : NO;
      if (added) numbers.set(v.name, added);
      const label = args[0][0]?.kind === 'text' ? plainOf(args[0][0].word) : '';
      const value = args[1];
      if (lang === 'python' && /(?:^|\.)set_(?:signed_)?cookie\(\)$/.test(path)) {
        const name = textBehind(args.find((a) => a.label === 'key') ?? args[0]);
        if (!NOT_CODE.test(name) && isNew(args.find((a) => a.label === 'value') ?? value)) found(v, null, name ? `The "${name}" cookie` : 'The value of the cookie');
        continue;
      }
      if (/^(?:new )?(?:Http)?Cookie\(\)$|^ResponseCookie\.from\(\)$|(?:^|\.)Cookies\.Append\(\)$/.test(path)) {
        if (isNew(value)) found(v, null, label ? `The "${label}" cookie` : 'The value of the cookie');
      } else if (/^new http\.Cookie\(\)$/.test(path)) {
        const own = args.find((a) => a.label === 'Value');
        if (isNew(own)) found(v, null, 'The value of the cookie');
      } else if (/(?:^|\.)(?:setAttribute|putValue|SetString|SetInt32)\(\)$/.test(path) && isNew(value)) {
        const name = label || value[0]?.name || '';
        if (isCodeName(label) || isCodeName(name)) found(v, name);
      } else if (/^set\w/.test(step.name) && isCodeName(step.name) && isNew(args[0])) found(v, step.name.slice(3, 4).toLowerCase() + step.name.slice(4)); // user.setOtp(number)
    }
  }
}

// Whether a function of the app hands back such a random value: NO, TOLD or NEW.
function givesRandom(app, fn) {
  if (!gives.has(fn)) {
    gives.set(fn, NO); // Also stops functions that call themselves.
    if (MAY_MAKE.test(fn.info.text)) {
      const watch = watchRandom(app, fn, null);
      if (watch) follow(app, fn, watch, new Map());
    }
  }
  return gives.get(fn);
}

// In Go, "rand" can be the ordinary or the safe one. The name may also be another one: mrand "math/rand".
function goGenerator(info) {
  const m = /(?:\b(\w+)[ \t]+)?"math\/rand(?:\/v2)?"/.exec(info.text);
  if (!m) return /"crypto\/rand"/.test(info.text) ? /(?!)/ : MAKES.go;
  const name = m[1] && m[1] !== 'import' ? m[1] : 'rand';
  return name === 'rand' ? MAKES.go : new RegExp(`^${name}\\.(?!New)\\w+\\(\\)`);
}
