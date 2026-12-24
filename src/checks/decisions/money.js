// Money in Python and PHP: who decides what an order costs, which amounts are allowed, and whether two requests at once can spend the same money.
// The other languages have this in code/business.js and js/logic.js.
import { FREE_AMOUNT, IN_ONE_STEP, PAYMENT } from '../names.js';
import { brief, closing, splitArguments } from '../text/reading.js';
import { around, sentIn, settingsIn, valueAt } from './sent.js';
import { asksAdmin } from './words.js';

const PRICES = '(?:grand|sub|order|cart|final)?_?total(?:_?(?:price|amount|cost))?|(?:\\w{1,20}_)?price|amount|cost|unit_?amount';
const HOLDS_MONEY = '(?:\\w{1,20}_)?balance|wallet|credits?|points|coins|funds|(?:count_?in_?|\\w{1,20}_)?stock|inventory|seats(?:_\\w{1,20})?|(?:available|remaining)_?(?:seats|tickets|quantity)|tickets_?(?:left|available|remaining)';
const ORDERS = /order|booking|purchase|reservation|invoice|payment|transaction|sale|checkout/i;
const HAS_PRICES = /product|item|plan|catalog|price_?list|package|menu|service|ticket|room|flight|course|book/i;
const SAVES = /(?:->|\.)(?:save|update|commit|execute|flush|persist|push|update_one|query)\s*\(|\bmysqli_query\s*\(|\bpg_query\s*\(/;
// The database does it in one step, or keeps others waiting.
const SAFE_STEP = /\bF\(\s*['"]|for_update|lockForUpdate|sharedLock|\batomic\b|beginTransaction|begin_transaction|\bbegin\(|(?:->|::|\.)(?:increment|decrement)\s*\(|\$inc\b|\bLOCK\b/;
const BUSY = Symbol('busy');
const NUMBER = /^[-+]?\d[\d_.]*$/;
// Functions that give back the same number in another form.
const SAME_NUMBER = /^(?:int|float|round|Decimal|decimal\.Decimal|abs|str|bool|intval|floatval|doubleval|number_format|ceil|floor|math\.\w+|bcmul|bcadd|bcsub|max|min|trim|filter_var|sum|array_sum|to_cents|Money)$/;

export function checkMoney(fn, { project, report }) {
  if (!/^(?:python|php)$/.test(fn.lang) || !fn.routes.length || !/price|total|amount|cost|balance|wallet|credit|points|coins|funds|stock|inventory|seats|tickets/i.test(fn.bare + fn.text)) return;
  const amounts = readAmounts(fn);
  const hit = (rule, index, certainty, note) => report({ rule, file: fn.file.path, line: fn.lineAt(index), certainty, note });
  if (!fn.forAdmins && !asksAdmin(fn.text)) checkPrice(fn, amounts, project, hit);
  checkBalance(fn, amounts, project, hit);
}

function checkPrice(fn, amounts, project, hit) {
  if (!fn.routes.some((r) => /^(?:POST|PUT|PATCH|ALL)$/.test(r.method))) return;
  const pays = PAYMENT.test(fn.text);
  for (const place of settingsIn(fn, PRICES)) {
    // ['amount' => 5] is a key, although a [ stands in front of it.
    const s = place.kind === 'member' && /^["'`]?\s*(?:=>|:(?!:))/.test(fn.text.slice(place.index + place.name.length)) ? { ...place, kind: 'key' } : place;
    const isPayment = pays && s.kind !== 'member' && s.kind !== 'sql' && /amount|price/i.test(s.name);
    if (!isPayment && !isOrder(fn, s)) continue;
    const found = amounts.sent(s.value);
    if (!found || isCompared(fn.text, found)) continue;
    const isFree = FREE_AMOUNT.test(fn.file.path) || FREE_AMOUNT.test(fn.text) || (isPayment && !HAS_PRICES.test(project.codeText));
    return void hit('price-from-browser', s.index, isFree ? 'potential' : 'likely', `${brief(found)} is used as the ${s.name}`);
  }
}

// Order(total=…), Order::create(['total' => …]), $order->total = …, INSERT INTO orders (…, total) …
function isOrder(fn, s) {
  if (s.kind === 'sql') return ORDERS.test(fn.text.slice(s.index, s.index + 80));
  if (s.kind === 'member') return ORDERS.test(/([\w$]+)(?:\.|->|\[["']?)\s*["']?$/.exec(fn.text.slice(Math.max(0, s.index - 60), s.index))?.[1] ?? '');
  const call = around(fn.bare, s.index).find((a) => a.call !== undefined && a.call !== 'array');
  if (!call) return false;
  // The whole name in front: db.orders.insert_one, \App\Models\Order::create, DB::table('orders')->insert
  const before = fn.text.slice(Math.max(0, call.at - 120), call.at).split(/[;\n{}=]/).at(-1);
  return ORDERS.test(before) && !/serializer|form|schema|filter|get\w*$|mail|log/i.test(call.call);
}

const isCompared = (text, found) => {
  const name = plainName(found);
  return new RegExp(`\\b${name}\\b["'\\]]{0,2}\\)?\\s*[!=]==?\\s*[\\w$.>()[\\]'"-]{0,40}(?:price|total|amount|cost)|(?:price|total|amount|cost)["'\\])]{0,4}\\s*[!=]==?\\s*[\\w$.>()[\\]'"-]{0,40}\\b${name}\\b`, 'i').test(text);
};
// "amount" for $_POST['amount'], data["amount"] and form.amount
const plainName = (code) => (/(\w+)["']?\s*\)?\]?\s*(?:,[^,()]*\))?$/.exec(code.trim())?.[1] ?? 'amount').replace(/\W/g, '');

function checkBalance(fn, amounts, project, hit) {
  const changes = [];
  // user.balance -= amount, $user->balance -= $amount, user["balance"] += amount
  for (const m of fn.text.matchAll(new RegExp(`(?:\\.|->|\\[\\s*["'])(${HOLDS_MONEY})["']?\\]?\\s*[-+]=\\s*`, 'gi'))) changes.push({ name: m[1], index: m.index, parts: [valueAt(fn.text, m.index + m[0].length)], reads: true });
  // user.balance = user.balance - amount, and the same in an array or a query
  for (const s of settingsIn(fn, HOLDS_MONEY)) {
    if (s.kind === 'sql' && s.value.toLowerCase() === s.name.toLowerCase()) continue; // The database does this: balance = balance - ?
    const parts = operands(amounts.written(s.value));
    if (parts.length > 1 && parts.some((p) => new RegExp(`\\b${s.name}\\b`, 'i').test(p))) changes.push({ name: s.name, index: s.index, parts, reads: !/\bF\(/.test(s.value) });
  }
  // $user->decrement('balance', $amount)
  for (const m of fn.text.matchAll(new RegExp(`(?:->|::)(?:increment|decrement)\\(\\s*["'](${HOLDS_MONEY})["']\\s*,\\s*`, 'gi'))) changes.push({ name: m[1], index: m.index, parts: [valueAt(fn.text, m.index + m[0].length)], reads: false });
  // UPDATE accounts SET balance = balance - ?
  for (const m of fn.text.matchAll(new RegExp(`\\bset\\s[^;"]{0,200}?\\b(${HOLDS_MONEY})\\s*=\\s*\\1\\s*[-+]\\s*(\\?|%s|:\\w+|\\{?\\$\\w+|\\{\\w+\\})`, 'gi'))) {
    const own = /^\{?(\$?[A-Za-z]\w*)\}?$/.exec(m[2])?.[1];
    changes.push({ name: m[1], index: m.index, parts: own ? [own] : boundValues(fn.text, m.index + m[0].length), reads: false });
  }
  if (!changes.length) return;
  for (const c of changes) {
    const found = c.parts.map((p) => amounts.sent(p)).find(Boolean);
    if (!found || hasMinimum(fn, project, found)) continue;
    hit('negative-amount', c.index, 'likely', `Nothing checks that ${brief(found)} is above zero`);
    break;
  }
  const read = changes.find((c) => c.reads);
  if (read && !IN_ONE_STEP.test(fn.text) && !SAFE_STEP.test(fn.text) && SAVES.test(fn.text)) hit('race-on-balance', read.index, 'likely', `The ${read.name} is read first and saved later`);
}

// The values behind a query: execute([$amount, $id]), execute(sql, (amount, id))
function boundValues(text, from) {
  const rest = text.slice(from, from + 700);
  const m = /bind_param\(\s*["']\w+["']\s*,\s*|(?:execute|query)\w*\(\s*(?:\w+\s*,\s*)?[[(]|^[^;]{0,200}?["']\s*,\s*[[(]/.exec(rest);
  if (!m) return [];
  const at = from + m.index + m[0].length;
  const open = /[[(]$/.test(m[0]) ? at - 1 : text.lastIndexOf('(', at);
  const end = closing(text, open);
  return splitArguments(text.slice(at, end < 0 ? at + 300 : end)).slice(0, 1);
}

function hasMinimum(fn, project, found) {
  const name = plainName(found);
  const v = `\\b${name}\\b["'\\])]{0,4}`;
  const least = '(?:[01](?:\\.0*)?|(?:self\\.|settings\\.|::)?_?(?:MIN|min)\\w*)';
  if (new RegExp(`${v}\\s*(?:<=?|>=?)\\s*${least}\\b|\\b${least}\\s*(?:<=?|>=?)\\s*(?:[\\w$]+\\s*(?:\\[["']|->|\\.)\\s*|\\$)?${v}|ctype_digit\\([^()]{0,40}${name}`).test(fn.text) || /\babs\(|\bmax\(\s*[01]\b|min_range/.test(fn.text)) return true;
  // amount: PositiveInt, amount = IntegerField(min_value=1), 'amount' => 'required|numeric|min:1'
  return new RegExp(`\\b${name}\\b["']?\\s*(?::|=>?)[^\\n;]{0,160}(?:\\bg[te]\\s*=|Positive|min_?value|MinValue|NumberRange|\\bmin:|\\bgt:|minimum)`, 'i').test(project.codeText);
}

// Cuts a sum into its parts: ["$user['balance']", "$amount"] for $user['balance'] - $amount
export function operands(code) {
  const out = [];
  let from = 0;
  let depth = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'") for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++;
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (!depth && /[-+*/%]/.test(c) && code[i + 1] !== '>' && code.slice(from, i).trim()) {
      out.push(code.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(code.slice(from).trim());
  return out.filter(Boolean);
}

// Finds out whether a number is the one that a visitor sent, only changed in form: int(request.form["amount"]) * 100
function readAmounts(fn) {
  const sent = sentIn(fn);
  const known = new Map();
  // for item in data["items"], foreach ($_POST['items'] as $item)
  const items = [...fn.text.matchAll(/\bfor\s+(?:\w+\s*,\s*)?(\w+)\s+in\s+([^:\n]{1,120}):|\bforeach\s*\(\s*([^()]{1,120}(?:\([^()]*\))?[^()]{0,40}?)\s+as\s+(?:\$\w+\s*=>\s*)?(\$\w+)\s*\)/g)]
    .filter((m) => sent.isSent(m[2] ?? m[3])).map((m) => (m[1] ?? m[4]).replace('$', ''));
  // total += item["price"] * item["quantity"]
  const added = (name) => [...fn.text.matchAll(new RegExp(`(?<![\\w.>])\\$?${name}\\s*\\+=\\s*`, 'g'))].map((m) => valueAt(fn.text, m.index + m[0].length));
  const itemPrice = (code, item) => new RegExp(`\\b${item}\\b\\s*(?:\\[\\s*["']|->|\\.get\\(\\s*["']|\\.)(?:unit_?)?(?:price|amount|cost)\\b`, 'i').test(code);

  // Gives back the piece of code that was sent, or null.
  function look(code, depth = 0) {
    let e = code.trim().replace(/^(?:\(\s*(?:int|float|double|string)\s*\)|[-+!@]|\s)+/i, '').replace(/[;\s]+$/, '');
    while (e.startsWith('(') && closing(e, 0) === e.length - 1) e = e.slice(1, -1).trim();
    if (!e || e.length > 400 || depth > 12 || NUMBER.test(e)) return null;
    if (known.has(e)) return known.get(e) === BUSY && depth === 0 ? null : known.get(e);
    known.set(e, BUSY); // total = total + 1 does not go round in circles.
    const found = follow(e, depth);
    known.set(e, found);
    return found;
  }

  function follow(e, depth) {
    // sum(i["price"] * i["quantity"] for i in data["items"])
    const each = /^([\s\S]+?)\s+for\s+(\w+)\s+in\s+([\s\S]+)$/.exec(e);
    if (each) return itemPrice(each[1], each[2]) && sent.isSent(each[3]) ? `${each[3].trim()}[…].price` : null;
    const parts = operands(e);
    if (parts.length > 1) {
      const others = parts.filter((p) => !NUMBER.test(p));
      const price = items.find((i) => itemPrice(e, i));
      if (price) return `${price}["price"]`;
      return all(others.map((p) => look(p, depth + 1)));
    }
    const call = /^([\w.\\]+)\s*\(/.exec(e);
    if (call && closing(e, call[0].length - 1) === e.length - 1 && SAME_NUMBER.test(call[1])) return look(splitArguments(e.slice(call[0].length, -1))[0] ?? '', depth + 1);
    const name = /^\$?([A-Za-z_]\w*)$/.exec(e)?.[1];
    if (name) {
      const values = [...sent.valuesOf(name), ...added(name)].filter((v) => !NUMBER.test(v.trim()));
      if (values.length) return all(values.map((v) => look(v, depth + 1)));
      return sent.given.get(name) === 'value' ? name : null;
    }
    if (items.some((i) => itemPrice(e, i))) return e;
    return sent.isSent(e) ? e : null;
  }

  // The first of them, when every one was sent. A name that is being looked at already says nothing.
  const all = (found) => (found.every(Boolean) ? found.find((x) => x !== BUSY) ?? null : null);

  // What a name stands for, when it was written once: $left for $user['balance'] - $amount
  const written = (value) => {
    const name = /^\$?([A-Za-z_]\w*)$/.exec(value.trim())?.[1];
    const values = name ? sent.valuesOf(name) : [];
    return values.length === 1 ? values[0] : value;
  };
  return { sent: (code) => look(code), written };
}
