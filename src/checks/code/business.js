// The rules of the app itself in Java, Kotlin, C#, Go and Ruby: who sets the price, which amounts are allowed, and what the login page gives away.
import { FREE_AMOUNT, HOW_MANY, inOneStep, LOGIN_PART, MONEY, NAME_PARAM, ORDER, PAYMENT, PRICE, readFirst, REVEALS, STOCK } from '../names.js';
import { brief } from '../text/reading.js';
import { constantOf } from './paths.js';
import { lastName } from './passwords.js';
import { cleanText, codeOf, holds, statementsOf } from './text.js';
import { each, isNumberType, pathOf, textOf, valuesOf } from './trees.js';
import { plainOf } from './words.js';

// What a visitor fills in to log in or to get a new password: LoginRequest, ForgotPasswordDto.
const LOGIN_FORM = /(?:Log-?[iI]n|Sign[iI]n|Forg[eo]t|Reset)\w*(?:Request|Req|Form|Dto|DTO|Input|Model|Body|Command|Payload|Password)\b/;

// A price that comes from the shop's own list, or that is compared with it.
const LOOKED_UP = /product|item|plan|catalog|price_?list|package|menu|service|ticket|room|flight|course|book/i;
const BARE = /^(?:get|set|is)(?=[A-Z])/;
const fieldName = (name) => name.replace(BARE, '').replace(/^_/, '');

// @Version and [Timestamp]: the database refuses to save over a newer entry.
const isVersioned = (project) => project.ask('versioned entries', (code) => /@Version\b|@Lock\(|\[(?:Timestamp|ConcurrencyCheck)\]|\.IsRowVersion\(|\.IsConcurrencyToken\(|\block_version\b|\bIsolation(?:Level)?\.S(?:ERIALIZABLE|erializable)\b/.test(code));

export function checkBusiness(app, fn, hit) {
  if (fn.isRest || !fn.head) return;
  const { info } = fn;
  const { lang } = info;
  const text = codeOf(fn);
  const line = (v) => info.file.lineAt(v.s);
  const { project } = app;

  // Values that reach this function from outside: its own numbers, and what a request object holds.
  const sent = new Map();
  for (const p of fn.params) {
    if (isNumberType(p.type) || /^(?:java\.math\.)?BigDecimal$|^decimal(?:\.Decimal)?\??$|^Money$/.test(p.type)) sent.set(p.name, { isNumber: true });
    else {
      const cls = app.classOf(p.type);
      if (cls && !isRecord(cls)) sent.set(p.name, { cls });
    }
  }
  if (lang === 'go') for (const m of text.matchAll(/(?:Decode|Bind(?:JSON|Query|Body)?|ShouldBind\w*|BodyParser|ReadJSON)\(\s*(?:\w+\s*,\s*)*&(\w+)\s*\)/g)) {
    const type = new RegExp(`\\bvar\\s+${m[1]}\\s+\\*?([\\w.]+)|\\b${m[1]}\\s*:=\\s*&?([\\w.]+)\\{`).exec(text);
    sent.set(m[1], { cls: type && app.classOf(type[1] ?? type[2]) });
  }

  // "request.getAmount()" or "amount", when that is what a visitor sent: { name, from }.
  function sentNumber(v, depth = 0) {
    if (!v || v.op !== undefined || depth > 6) return null;
    if (v.kind === 'group' || (v.kind === 'name' && /^(?:Math|Decimal|decimal|BigDecimal|Convert|Number|int|float64|float32|Integer|Double)$/.test(v.name)) || v.kind === 'new') {
      for (const a of [...(v.args ?? []), ...v.steps.flatMap((s) => s.args ?? [])]) for (const x of a) { const found = sentNumber(x, depth + 1); if (found) return found; }
      return null;
    }
    if (v.kind !== 'name') return null;
    // stripe.Int64(amount), aws.Float64(price): the same number in another form
    if (lang === 'go' && v.steps.length === 1 && /^(?:Int64|Float64|Int|String|NewFromFloat|NewFromInt|NewFromString)$/.test(v.steps[0].name) && v.steps[0].args) return firstSentIn(v.steps[0].args, depth);
    const own = sent.get(v.name);
    const steps = v.steps.filter((s) => !/^(?:multiply|setScale|doubleValue|intValue|to_[a-z]|toInt|toDouble|round|abs|Mul|negate)$/.test(s.name));
    if (own?.isNumber && !steps.length && !v.args) return { name: v.name, from: v.name };
    if (own && !own.isNumber && steps.length === 1) return { name: fieldName(steps[0].name), from: textOf(info, v), cls: own.cls };
    if (lang === 'ruby' && v.name === 'params' && steps.length) return { name: lastName({ ...v, steps }), from: brief(textOf(info, v), 40) };
    if (/^(?:request|req|r|c|ctx|Request)$/.test(v.name) && steps.length && /Param|Form|Query/.test(pathOf(v))) return { name: lastName({ ...v, steps }), from: brief(textOf(info, v), 40) };
    if (!steps.length && !v.args) { // double amount = Double.parseDouble(request.getParameter("amount"))
      const made = new RegExp(`(?<![\\w.])${v.name.replace(/\W/g, '')}(?:\\s*,\\s*\\w+)?\\s*:?=\\s*([^;\\n]*(?:getParameter|FormValue|PostForm|\\.Query|Request\\.Form|Request\\[|params\\[)[^;\\n]*)`).exec(text);
      if (made) return { name: v.name, from: v.name };
    }
    return null;
  }
  function firstSentIn(args, depth) {
    for (const x of args.flat()) { const found = sentNumber(x, depth + 1); if (found) return found; }
    return null;
  }
  function firstSent(seq) {
    for (const x of seq) { const found = sentNumber(x); if (found) return found; }
    return null;
  }

  const inside = fn.name + (fn.cls?.name ?? '');
  const told = new Set(); // Once per function is enough.
  for (const s of statementsOf(fn)) {
    if (!s) continue;
    const seq = valuesOf(s, info);
    money(seq);
    each(seq, (v) => {
      for (let n = 0; n <= v.steps.length; n++) {
        const step = n === 0 ? v : v.steps[n - 1];
        if (step.args) call(v, n, step);
      }
    });
  }
  if (LOGIN_PART.test(inside) || LOGIN_PART.test(fn.route?.path ?? '') || fn.params.some((p) => LOGIN_FORM.test(p.type ?? ''))) loggingIn();

  // account.Balance -= amount, account.setBalance(account.getBalance() - amount)
  function money(seq) {
    const at = seq.findIndex((x) => /^(?:=|\+=|-=)$/.test(x.op ?? ''));
    let target = at > 0 ? seq[at - 1] : null;
    let value = at > 0 ? seq.slice(at + 1) : null;
    let isStep = at > 0 && seq[at].op !== '=';
    if (at < 0) {
      const v = seq.find((x) => x.op === undefined && /^set[A-Z]/.test(x.steps?.at(-1)?.name ?? '') && x.steps.at(-1).args?.length === 1);
      if (!v) return;
      target = { ...v, steps: [...v.steps.slice(0, -1), { ...v.steps.at(-1), name: fieldName(v.steps.at(-1).name), args: null }] };
      value = v.steps.at(-1).args[0];
    }
    if (!target || target.op !== undefined || !target.steps?.length) return;
    const name = fieldName(target.steps.at(-1).name);
    if (!(MONEY.test(name) || STOCK.test(name)) || /^(this|self)$/.test(target.name)) return;
    const again = new RegExp(`(?:get)?${name}\\b`, 'i');
    const written = value.length ? info.text.slice(value[0].s, value.at(-1).e) : '';
    isStep ||= again.test(written) && /[-+]|\.(?:subtract|add|minus|plus|Sub|Add)\(/.test(written);
    if (!isStep) return;
    const list = value.flatMap((x) => (x.op === undefined ? [x, ...x.steps.flatMap((st) => (st.args ?? []).flat())] : []));
    const found = firstSent(list);
    if (found && !hasMinimum(found) && !told.has('amount')) {
      told.add('amount');
      hit('negative-amount', line(target), fn.route ? 'likely' : 'potential', `Nothing checks that ${found.from} is above zero`);
    }
    if (!told.has('race') && !inOneStep(`${codeOf(fn)} ${notesText()}`) && !isVersioned(project) && holds(fn, /\.(?:save\w*|Save\w*|update\w*|Update\w*|merge|persist)\b/)) {
      told.add('race');
      hit('race-on-balance', line(target), 'likely', readFirst(brief(textOf(info, target).replace(/\(.*$/s, '()'), 40), `${codeOf(fn)} ${notesText()}`));
    }
  }

  function notesText() {
    return [...fn.notes, ...(fn.cls?.notes ?? [])].map((n) => n.name).join(' ');
  }

  function hasMinimum({ name, cls }) {
    const plain = name.replace(/\W/g, '');
    const area = `${text}\n${cls ? cleanText(cls.info) : ''}\n${fn.params.flatMap((p) => p.notes.map((n) => n.name)).join(' ')}`;
    if (/\b(?:Positive|Min|DecimalMin|Range)\b/.test(area) || /gt=0|gte=|min=\d/.test(area)) return true;
    const v = `\\b(?:get)?${plain}\\b(?:\\(\\))?`;
    // "amount > balance" only asks whether there is enough money.
    const least = '(?:(?<![\\w.])[01](?:\\.0*)?[a-z]?(?![\\w.])|(?:\\w+\\.)*_?min\\w*|(?:\\w+\\.)*(?:zero|one)\\b)';
    return new RegExp(`${v}\\s*(?:<=?|>=?)\\s*${least}|${least}\\s*(?:<=?|>=?)\\s*[\\w.]*${v}|${v}\\.(?:(?:compareTo|Cmp|equals|GreaterThan\\w*|LessThan\\w*)\\(\\s*${least}|(?:signum|IsNegative|IsPositive|positive\\?|negative\\?|Sign)\\b)|\\babs\\(|:?${plain}\\b[^\\n]*(?:greater_than|numericality)`, 'i').test(lang === 'ruby' ? `${text}\n${project.codeText.match(/validates\b[^\n]*/g)?.join('\n') ?? ''}` : area);
  }

  // new Order { Total = model.Total }, order.setTotal(request.getTotal()), Stripe::Charge.create(amount: params[:amount])
  function call(v, n, step) {
    const path = pathOf(v, n).replace(/::/g, '.');
    const names = path.split('.').map((x) => x.replace(/^new |\(\)$/g, ''));
    const model = v.kind === 'new' && n === 0 ? v.name.split('.').at(-1) : names.at(-2) ?? '';
    const isOrder = (ORDER.test(model) && (v.kind === 'new' || /^(?:create!?|new|build|insert\w*)$/.test(step.name)));
    const isPayment = PAYMENT.test(path) && /^(?:create!?|charge|post|Post|New|new|pay|initiali[sz]e\w*|setAmount|setUnitAmount|\w*Params|\w*Options|\w*Request)$/.test(step.name.split('.').at(-1));
    const setter = /^set([A-Z]\w*)$/.exec(step.name)?.[1];
    if (setter && PRICE.test(setter) && step.args.length === 1 && (ORDER.test(typeName(v)) || (isPayment && /amount/i.test(setter)))) return price(step.args[0], setter, v, isPayment);
    if (!isOrder && !isPayment) return;
    for (const a of step.args) if (a.label && PRICE.test(a.label)) return price(a, a.label, v, isPayment);
  }
  // The type of the thing a setter belongs to: "Order" for order.setTotal(…).
  function typeName(v) {
    if (v.steps.length > 1) return fieldName(v.steps.at(-2).name);
    const name = v.name.replace(/\W/g, '');
    return new RegExp(`\\b([A-Z]\\w*)\\s+${name}\\s*[=;,)]|\\b${name}\\s*:\\s*([A-Z]\\w*)|\\b${name}\\s*=\\s*(?:new\\s+)?([A-Z]\\w*)\\(`).exec(text)?.slice(1).find(Boolean) ?? v.name;
  }

  function price(seq, key, v, isPayment) {
    const isTimes = (x) => x?.op === '*';
    const found = firstSent(seq.filter((x, i) => !((isTimes(seq[i - 1]) || isTimes(seq[i + 1])) && HOW_MANY.test(sentNumber(x)?.name ?? '')))); // product.getPrice() * request.getQuantity()
    if (!found || (found.name && new RegExp(`\\b${found.name.replace(/\W/g, '')}\\b(?:\\(\\))?\\s*(?:!=|==)|(?:!=|==)\\s*[\\w.]*\\b(?:get)?${found.name.replace(/\W/g, '')}\\b|\\.compareTo\\(|\\.equals\\(`, 'i').test(text))) return;
    const isFree = FREE_AMOUNT.test(info.file.path) || holds(fn, FREE_AMOUNT) || (isPayment && !LOOKED_UP.test(project.codeText));
    if (!fn.route && !isPayment) return;
    hit('price-from-browser', line(v), isFree ? 'potential' : 'likely', `${found.from} is used as the ${key}`);
  }

  function loggingIn() {
    if (/regist|sign_?up|invite|logout|sign_?out/i.test(fn.name) || (/create/i.test(fn.name) && !/Session|Login|Auth/.test(fn.cls?.name ?? ''))) return;
    const takesName = NAME_PARAM.test(fn.params.map((p) => `${p.name} ${p.type}`).join(' ')) || holds(fn, /(?:getParameter|FormValue|PostForm|params\[)\W*(?:e?mail|user|login|phone)|\.(?:get)?(?:Email|UserName|Username|Login|Phone\w*)\b/i);
    if (takesName && fn.name !== 'loadUserByUsername') { // Spring keeps this one to itself.
      for (const s of statementsOf(fn)) if (s) {
        const code = info.text.slice(s.items[0]?.s ?? s.start, s.end);
        if (/^\s*(?:this\.)?_?\w*log(?:ger)?\w*\.|^\s*(?:Console|System\.out|fmt)\./i.test(code)) continue;
        let shown = null;
        each(valuesOf(s, info), (v) => {
          if (shown) return;
          const last = v.steps?.at(-1)?.name ?? v.name;
          const known = v.kind === 'text' ? plainOf(v.word) : /^[A-Z][A-Z\d_]+$/.test(last ?? '') ? constantOf(app, last, fn.cls) : null;
          const value = typeof known === 'string' ? known.trim() : '';
          if (value.length < 120 && REVEALS.test(value)) shown = { v, value };
        });
        if (shown) { hit('login-reveals-users', line(shown.v), 'likely', `One of the answers is "${shown.value}"`); break; }
      }
    }
    // A session that was there before the visitor logged in.
    if (lang === 'java' && !project.ask('uses Spring Security', (code) => /springframework\.security/.test(code))) {
      const m = /\bgetSession\([^)]*\)\s*\.setAttribute\(\s*"([^"]*(?:user|login|auth|account)[^"]*)"|\b(?:session|ses|sess)\.setAttribute\(\s*"([^"]*(?:user|login|auth|account)[^"]*)"/i.exec(text);
      if (m && !holds(fn, /changeSessionId\(|\.invalidate\(/)) hit('session-not-renewed', lineOf(m.index), 'likely', `"${m[1] ?? m[2]}" is set without starting a new session`);
    }
    if (lang === 'ruby') {
      const m = /\bsession\[:(\w*(?:user|account|login)\w*)\]\s*=(?!\s*nil)/.exec(text);
      if (m && !holds(fn, /reset_session/)) hit('session-not-renewed', lineOf(m.index), 'potential', `session[:${m[1]}] is set without reset_session`);
    }
  }
  function lineOf(index) {
    const at = info.file.text.indexOf(text.slice(index, index + 60).split('\n')[0], fn.head.items[0]?.s ?? 0);
    return at < 0 ? fn.line : info.file.lineAt(at);
  }
}

const isRecord = (cls) => cls.notes.some((n) => /^(Entity|Table|Document)$/.test(n.name));
