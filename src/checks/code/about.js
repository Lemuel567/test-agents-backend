// What the function behind an address does: does it look at who is logged in, at a role, at the owner of a record?
import { signsUp } from '../project/logins.js';
import { follow } from './follow.js';
import { REQUEST_NOTE } from './names.js';
import { codeOf } from './text.js';
import { each, isNumberType, textOf, valuesOf } from './trees.js';

// Another program proves who it is: if (secret != hashOf(owner.salt)), if r.Header.Get("api-key") != key
const ASKS_SECRET = /\b(?:secret|api_?[kK]ey|access_?[kK]ey)["')\]]*\s*!=|!=\s*(?:secret|api_?[kK]ey|access_?[kK]ey)\b/;
export const AUTH = new RegExp(`${ASKS_SECRET.source}|${/\bis_?[lL]ogged_?[iI]n\b|\bCurrent\.(?:user|session)\b|\b[lL]oggedIn\(|\b[iI]s_?[aA]uthenticated\b|SecurityContextHolder|getUserPrincipal\(|getRemoteUser\(|AuthenticationPrincipal|\bPrincipal\s+\w+|\bAuthentication\s+\w+|getSession\([^()]*\)\s*\.getAttribute\(|\bses(?:sion)?\.getAttribute\(|[vV]alidate\w*Session|User\.(?:Identity|FindFirst|Claims|IsInRole|GetUserId)|\bSession\["|[uU]serManager\.GetUser|\bcurrent_?[uU]ser|CurrentUser|\bsession\[|signed_in\?|logged_in\?|authenticate\w*!?|[aA]uthorization\b|\.MustGet\(|\.Get\("\w*(?:user|uid|claims)\w*"\)|\bclaims\b|Unauthorized|UNAUTHORIZED|Auth::|auth\(\)|->user\(\)|denyAccessUnlessGranted|->isGranted\(|->getUser\(\)|createAccessDenied|[sS]ession(?:\(\))?->(?:get|has)\(\s*['"]\w*(?:user|admin|login|logged|auth)|\$_SESSION\[|getAttribute\(\s*['"](?:user\w*|token|jwt|decoded\w*|auth\w*)['"]|\b401\b|\bjwt\b|JWT|(?:[pP]arse|[vV]erify|[eE]xtract|[cC]heck|[gG]et\w*From)Token/.source}`);
const ROLE = /hasRole|hasAuthority|hasAnyRole|hasPermission|is_?[aA]dmin|IsInRole|admin\?|\bROLE_|\brole\b|[gG]etRole|can\?|\bcan_\w+\?|authorize!|\bauthorize\b|AuthorizeAsync|Gate::|[pP]ermission|\bCan[A-Z]\w*\(|[vV]iewerCan|\b[hH]as\w*Access(?:To\w*)?\b|AccessMode/;
// Who is logged in. And softer words, which may also only be read from the record: order.getOwner()
const SELF = /current_?user|\bCurrent\.(?:user|session|account|person|member|identity)\b|\b[gG]etUserI[dD]\(\s*(?:r|req|request|ctx|context|c)\b|[pP]rincipal|SecurityContext|authentication\.getName|Auth::|->user\(\)|->getUser\(\)|(?:denyAccessUnlessGranted|isGranted)\([^;,()]*,|\$_SESSION\[|auth\(\)|\bsession\[|\bSession\[|getAttribute\(|getSession|GetSession|my_user|UserFrom|FromContext|FromToken|MustGet\(|\.Value\(|\bclaims\b|Locals\(|GetUserAsync|GetUserId|\bUser(?:ID|Id|Name)?\(\s*(?:r|req|ctx|c)\b|User\.(?:Identity|Find|Claims)|(?<!\.)\b(?:get|Get)\w*User(?:Id|ID|name)?\(|[A-Z]\w*(?:Context|Holder|Utils?|Util)\.get\w*\(|isOwner|is_owner|\bcan\?|\bauthorize\b|(?:[fF]ind|[gG]et|[lL]ist|[lL]oad)\w*Visible|\bvisible(?:To|By|For)|(?:->|::)visible\(|[cC]heckOwn(?:er|able)\w*\(|\buserCan\w*\(|\b[vV]iewer\b/;
const OWNER = /user_?id|\bowner|getOwner|\bauthor(?!i[sz])|getAuthor|\buid\b/i;
const BY_ID = /(?:[fF]ind|[gG]et|[lL]oad|[fF]etch|[sS]elect|[rR]ead|[dD]elete|[rR]emove|[uU]pdate|[wW]here|First|Single)\w*!?\s*\(?[^;\n]{0,90}\b(?:\w*[iI][dD]|\w*I[dD]|slug|pk|uuid)\b/;
const WRITES = /\.(?:save\w*|persist|merge|insert\w*|Insert\w*|Add(?:Async|Range\w*)?|Update\w*|Remove\w*|SaveChanges\w*|Save|Create\w*|Delete\w*|delete\w*|remove\w*|update\w*|create\w*|destroy\w*|executeUpdate|Exec|store|sync|attach|detach)[!?]?(?=\s*[(\n]|$)|->(?:save|update|delete|create|sync|attach|detach|persist|flush|insert\w*)\(|[rR]epository->(?:add|remove)\(|::(?:create|insert\w*|upsert|destroy|updateOrCreate|firstOrCreate|forceCreate)\(|\b(?:INSERT\s+INTO|UPDATE\s+[\w`"]+\s+SET|DELETE\s+FROM)\b/m;
const READS = /[rR]epositor|\b\w*[dD]ao\b|[sS]ervice|jdbc|[qQ]uery|\.(?:[fF]ind|[gG]et|[aA]ll|[wW]here|[sS]elect|[fF]irst|[lL]ist|[lL]oad|[fF]etch)\w*|_context|\bdb\b|DB\(|::(?:find|all|where|get|first|paginate)|->(?:find|fetch)\w*\(/;
const SIGNED = /signature|hmac|[sS]ecret[-_]?[tT]oken|webhook_?[sS]ecret|hash_equals|ConstantTimeCompare|secure_compare|FixedTimeEquals|MessageDigest\.isEqual|constructEvent|ConstructEvent|verify\w*(?:Signature|Webhook)|Webhook::/i;

// params[:user_id], r.FormValue("uid"), request.getParameter("userId"), $request->input('user_id')
const SENT = /\b(?:params|cookies)(?:\.(?:require|fetch|permit|dig))?\s*[[(]\s*[:"'][\w.-]+["']?\s*[\])]|\b(?:getParameter|getHeader|FormValue|PostFormValue|PathValue|PostForm|DefaultQuery|Param|Params|Query|QueryParam|URLParam|ByName|pathParam|queryParam|formParam|input|route|query|post|get(?=\(['"]\w*id))\(\s*(?:r\s*,\s*)?["'][\w.-]+["']\s*\)|(?:Query\(\)|Header|Form)\.Get\(\s*"[\w.-]+"\s*\)|\b(?:Form|Query|QueryString|RouteValues|Headers|Cookies|Request|Vars\(\w+\))\[\s*"[\w.-]+"\s*\]|\$(?:request|_GET|_POST|_REQUEST)(?:->\w+\b(?!\()|\[\s*['"]\w+['"]\s*\])/g;
const LOOKS_UP = /[fF]ind|[lL]oad|[fF]etch|[sS]elect|[qQ]uer|[rR]epositor|[sS]ervice|\b\w*[dD]ao\b|\bdb\b|DB\(|[cC]urrent|[pP]rincipal|FromToken|[sS]ession/;
// An ID that the visitor sends, beside the one in the address: $request->order_id, @RequestParam Long orderId
const SENDS_ID = /(?:\b(?:params\[|FormValue\(|PostForm\(|getParameter\(|Form\[|input\(|_(?:POST|GET|REQUEST)\[)|\$(?:request|req|data|input|params|body|payload|form|post)->)\s*[:"']?(?:\w+_)?(?:id|uid|userid)\b/i;
const TAKES_ID = /\b(?:RequestParam|FormParam|QueryParam|FromForm|FromQuery)\b[^,]{0,200}\b(?:\w*I[dD]|id|uid)\s*(?:,|$)/;
// function ($id) { return redirect()->route('orders.show', $id); }: the other page checks whose it is.
const ONLY_SENDS_ON = /^[^;]*\breturn\s+(?:redirect\(\)\s*->\s*(?:route|to|action)|redirect|to_route|Redirect::\w+|RedirectToAction|RedirectToPage)\s*\([^;]*\)\s*;?[\s})]*$/;
const CHANGES_OLD = /(?:[dD]elete|[uU]pdate|[dD]estroy|[rR]emove)\w*[!?]?\s*[({]|\b(?:DELETE\s+FROM|UPDATE\s+\w)/;
const MAKES_NEW = /(?:::|\.|->)(?:create|insert\w*|build)!?\s*[({]|\bINSERT\s+INTO\b/;

// A new order for the product with this ID is no change to somebody else's product.
function makesNew(code) {
  if (CHANGES_OLD.test(code)) return false;
  if (MAKES_NEW.test(code)) return true;
  return [...code.matchAll(/(\$?\b\w{1,60})\s*(?::=|=)\s*(?:new\s+|&?(?=\w+\{)|(?=\w+\.new\b))/g)].slice(0, 40).some((m) => {
    const name = m[1].replace('$', '\\$');
    return new RegExp(`${name}\\s*(?:->|\\.)save|(?:[sS]ave|[pP]ersist|[aA]dd|[iI]nsert|[cC]reate|[sS]tore)\\w*\\(\\s*&?${name}\\b`).test(code);
  });
}

export function describe(app, fn, before = []) {
  // The same function can answer two addresses with different checks in front of them.
  fn.abouts ??= [];
  const known = fn.abouts.find((a) => a.before.length === before.length && a.before.every((f, i) => f === before[i]));
  if (known) return known.about;
  const all = { text: '', rest: '', work: '' };
  const seen = new Set();
  for (const f of before) reach(app, f, 1, null, seen, all);
  reach(app, fn, 2, null, seen, all);
  const params = fn.params.map((p) => `${p.notes.map((n) => n.name).join(' ')} ${p.type} ${p.name}`).join(', ');
  const usesKept = fn.info.lang === 'ruby' && usesPerson(app, fn, before);
  const self = usesKept || SELF.test(all.rest) || ASKS_SECRET.test(all.text) || (fn.info.lang === 'csharp' && OWN_ID.test(all.rest.replace(IN_A_MESSAGE, ' '))) || /Principal|Authentication|CurrentUser/.test(params);
  const owner = self || OWNER.test(all.rest);
  const writes = WRITES.test(all.work);
  const about = {
    known: true, auth: usesKept || AUTH.test(all.text) || AUTH.test(params), role: ROLE.test(all.text) || ROLE.test(params), owner, self,
    byId: BY_ID.test(all.text) && !ONLY_SENDS_ON.test(all.text), signsUp: signsUp(all.text), writes, reads: READS.test(all.text), signed: SIGNED.test(all.text),
    byForm: writes && !self && (SENDS_ID.test(all.work) || TAKES_ID.test(params)) && !makesNew(all.work),
  };
  fn.abouts.push({ before, about });
  return about;
}

// C#: a property of the base controller that says who is logged in, as in orders.Remove(UserId, orderId). In a message it decides nothing.
const OWN_ID = /(?<![.\w"])(?:Current)?UserId\b(?!\s*(?:=(?!=)|[:(]))/;
const IN_A_MESSAGE = /\b\w*(?:[tT]ranslate|[lL]ocali[sz]|Log(?:Information|Warning|Error|Debug)?)\w*\([^()\n]*\)/g;

/**
 * What a check in front of the handler finds out: whether the record belongs to the visitor, or what the visitor may do.
 * One that only looks at the login says nothing about the record, even when it reads who is logged in.
 */
export function gateOf(app, fn) {
  if (fn.gate) return fn.gate;
  const all = { text: '', rest: '', work: '' };
  reach(app, fn, 1, null, new Set(), all);
  const isAbout = FROM_ADDRESS.test(all.text) || (REFUSES.test(all.text) && COMPARES_OWNER.test(all.text));
  const self = isAbout && SELF.test(all.rest);
  return (fn.gate = { self, owner: self || (isAbout && OWNER.test(all.rest)), role: REFUSES.test(all.text) && ROLE.test(all.text) });
}
const FROM_ADDRESS = /\b(?:Param|Params|ParamsInt|ParamInt\w*|PathValue|URLParam|ByName|RouteValues|RouteData|ActionArguments|GetRouteValue)\b|\bVars\(/;
const REFUSES = /\b40[34]\b|[fF]orbid|NotFound|FORBIDDEN|NOT_FOUND/;
const COMPARES_OWNER = /(?:user_?id|\buid|owner\w*|author\w*)\b[^\n;{]{0,40}(?:!=|==)|(?:!=|==)[^\n;{]{0,40}(?:user_?id|\buid|owner\w*|author\w*)\b/i;

/** The same for a page whose code is not one function: a class behind a page, or a whole file. */
export function describeText(code) {
  const self = SELF.test(code);
  return { known: true, auth: AUTH.test(code), role: ROLE.test(code), owner: self || OWNER.test(code), self, byId: BY_ID.test(code) || SENT_ID.test(code), writes: WRITES.test(code), reads: READS.test(code), signed: SIGNED.test(code), byForm: false };
}
const SENT_ID = /\bRequest(?:\.(?:QueryString|Params|Form))?\[\s*"\w*id"\s*\]|\[Parameter\][^;{}]{0,60}\bId\b/i;

// Some Rails apps keep the person who is logged in in @user. A method that runs before every page puts them there, and that says nothing
// about this page. It counts when the page itself, or a check of its own controller, does something with @user.
function usesPerson(app, fn, before) {
  const kept = keptIn(app);
  if (!kept) return false;
  const own = { text: '', rest: '', work: '' };
  const seen = new Set([kept.by]);
  for (const f of before) if (f.info === fn.info) reach(app, f, 1, null, seen, own);
  reach(app, fn, 2, null, seen, own);
  return new RegExp(`@${kept.name}\\b(?!\\s*=[^=])`).test(own.rest);
}

function keptIn(app) {
  if (app.keptIn !== undefined) return app.keptIn;
  app.keptIn = null;
  for (const info of app.infos) {
    if (info.lang !== 'ruby' || !/controllers\//.test(info.file.path)) continue;
    for (const f of info.functions) {
      const code = /authenticat|current|log_?in|logged|session/i.test(f.name) ? codeOf(f) : '';
      const name = /\bsession\s*\[|\bcookies\b|\btoken\b|authorization/i.test(code) ? /@(\w+)\s*(?:\|\|)?=(?!=)/.exec(code)?.[1] : null;
      if (name && /user|account|member|person|customer/i.test(name)) return (app.keptIn = { name, by: f });
    }
  }
  return null;
}

// Collects the text of a function and of the app's own functions it calls.
// rest: without everything that the visitor sent. work: without the calls to own functions, because their text is there too.
function reach(app, fn, depth, given, seen, all) {
  if (seen.has(fn) || seen.size > 25 || all.text.length > 60_000) return;
  seen.add(fn);
  const { info } = fn;
  const sent = new Set(given ?? fn.params.filter((p) => comesWithRequest(fn, p)).map((p) => p.name));
  const isSent = (part) => new RegExp(SENT.source).test(part) || [...sent].some((name) => new RegExp(`(?<![.\\w])${escaped(name)}(?!\\w)`).test(part));
  const later = [];
  const own = new Set();
  if (info.lang !== 'php') follow(app, fn, (s, env) => {
    const seq = valuesOf(s, info);
    // id = Integer.parseInt(request.getParameter("id"))
    const at = seq.findIndex((x) => x.op === '=' || x.op === ':=');
    const left = at > 0 ? seq.slice(0, at).filter((x) => x.kind === 'name' && !x.steps.length) : [];
    if (left.length) {
      const right = info.text.slice(seq[at + 1]?.s ?? s.end, s.end);
      if (isSent(right) && !LOOKS_UP.test(right)) for (const x of left) sent.add(x.name);
    }
    if (depth) each(seq, (v) => {
      for (let n = 0; n <= v.steps.length; n++) {
        const step = n === 0 ? v : v.steps[n - 1];
        if (!step.args) continue;
        for (const target of env.find(v, n)) {
          own.add(step.name);
          later.push([target, step.args.map((a) => a.some((x) => x.op === undefined && isSent(textOf(info, x))))]);
        }
      }
    });
  }, new Map());
  const text = codeOf(fn).slice(fn.head && !fn.isBlock && !fn.list ? headLength(fn) : 0);
  const names = (list) => new RegExp(`(?<![.\\w])@?(?:${[...list].map(escaped).join('|')})(?!\\w)`, 'g');
  all.text += `\n${text}`;
  all.rest += `\n${sent.size ? text.replace(SENT, ' ').replace(names(sent), ' ') : text.replace(SENT, ' ')}`;
  all.work += `\n${own.size ? text.replace(new RegExp(`(?:\\.|->)(?:${[...own].map(escaped).join('|')})(?=\\s*\\()`, 'g'), '.own') : text}`;
  for (const [target, args] of later) reach(app, target, depth - 1, target.params.filter((p, i) => args[i]).map((p) => p.name), seen, all);
}

// Notes and parameters are looked at on their own.
function headLength(fn) {
  const block = fn.head.items.find((w) => w.t === 'block');
  return block && !fn.result ? Math.max(0, block.s - fn.head.items[0].s) : 0;
}

const escaped = (name) => name.replace(/[^\w]/g, '');

// Whether the web framework fills this parameter in from the request.
function comesWithRequest(fn, p) {
  if (p.notes.some((n) => REQUEST_NOTE.test(n.name))) return true;
  if (fn.info.lang === 'go' || fn.info.lang === 'ruby' || p.notes.some((n) => /^(FromServices|AuthenticationPrincipal|SessionAttribute|CurrentUser)/.test(n.name))) return false;
  return isNumberType(p.type) || /^(?:String|string|Guid|UUID)\??$/.test(p.type) || (fn.info.lang === 'php' && !p.type);
}
