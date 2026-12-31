// What a Python function does, as far as its text says: does it look at who is logged in, does it change something?
import { hasOtherJob } from '../login-names.js';
import { signsUp } from '../project/logins.js';

// What FastAPI asks first: Depends(get_current_user), Security(verify_token)
const ASKS_LOGIN = /user|auth(?!or(?!i[sz]))|token|admin|current|jwt|login|role|permission|api_?key|principal|identity/i;
export const asksLogin = (code) => [...(code ?? '').matchAll(/\b(?:Depends|Security)\(\s*([\w.]+)/g)].some(([, name]) => ASKS_LOGIN.test(name) && !hasOtherJob(name));
const WRITES = /\.unlink\(\s*\)|\.(?:write|create)\(\s*\{|\.(add|add_all|delete|commit|save|update|bulk_create|get_or_create|update_or_create|insert_one|update_one|delete_one|insert_many|remove)\(|objects\.create\(|\b(INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i;
// Decorators that ask for a login: @login_required, @jwt_required(), @requires('authenticated')
const GUARD = /login|auth(?!or(?!i[sz]))|token|jwt|permission|role|admin|protected|secured/i;
// Asking for the session or answering 401, in a function that the handler calls. Words such as "token" can mean anything there.
export const ASKS = /\bcurrent_user\b|\bsession\s*(?:\[|\.get\(\s*["'])|\bg\.(?:user|current)|get_jwt|request\.user\b|is_authenticated|\babort\(\s*401|HTTP_401|status_code\s*=\s*401|Unauthori[sz]ed|login_required/i;

// user = session.get('username') … save_comment(user, text, id)
const SAVES_FOR_SELF = /\b(\w+)\s*=\s*session\.get\([^()\n]*\)[\s\S]*?\b(?:add|create|post|insert|save|store|new|make|submit)\w*\([^()\n]*\b\1\b/i;
export const text = (value) => /^[rbuf]{0,2}(["'])([\s\S]*)\1$/i.exec(value?.trim() ?? '')?.[2] ?? null;
export const named = (args, key) => args.find((a) => new RegExp(`^${key}\\s*=`).test(a))?.replace(/^\w+\s*=\s*/, '') ?? null;

/** Whether a decorator, or the name of a check in a list, asks for a login. */
export const isGuard = (code) => GUARD.test(code) && !hasOtherJob(/^@?([\w.]*)/.exec(code)?.[1] ?? '') && !/\boptional\s*=\s*True\b/.test(code);

// if session.get("last_order") != order_id: abort(404). The session remembers which records this visitor may see.
const KEPT = String.raw`(?:\w+\.)?session(?:\.get\([^()\n]{0,120}\)|\[[^\]\n]{0,80}\])`;
const KEPT_AS = new RegExp(String.raw`\b(\w{1,60})\s*=\s*${KEPT}`, 'g');
function isInSession(code, params) {
  const asked = [...new Set(params.match(/\b\w*(?:id|pk|uuid|slug|number|code|token|ref|key)\b/gi) ?? [])];
  if (!asked.length || !/\bsession\b/.test(code)) return false;
  const kept = `(?:${[KEPT, ...[...code.matchAll(KEPT_AS)].slice(0, 20).map((m) => String.raw`\b${m[1]}\b`)].join('|')})`;
  const id = String.raw`(?:(?:str|int)\(\s*)?\b(?:${asked.join('|')})\b\s*\)?`;
  return new RegExp(String.raw`${kept}\s*(?:==|!=)\s*${id}|${id}\s*(?:==|!=|(?:not\s+)?in\b)\s*${kept}`).test(code);
}

// What a function does, as far as its text says.
export function describe(code, params = '') {
  // A signed link, or a key that belongs to the record, says who may do this.
  const signed = /\bunsign\w*\(|BadSignature|SignatureExpired|\bsigning\.loads\(|\bcompare_digest\(|\b(?:api|ping|access|share|secret)_?key\s*=(?!=)\s*\w*key\b|\bfor_api_key\(/.test(code);
  return {
    auth: signed || /\bcurrent_user\b|\bsession\s*(\[|\.get\(\s*["'])|\bg\.(user|current)|get_jwt|verify_token|get_current|request\.user|is_authenticated|Authorization|check_auth|HTTP_401|PermissionDenied|\b401\b/i.test(code) || /\bcurrent_user\b|CurrentUser/.test(params),
    role: /role|is_admin|is_staff|is_superuser|permission/i.test(code),
    owner: signed || /current_user|user_id|owner|author|g\.user|request\.(?:env\.user|user|profile|account|member|tenant|team|workspace|customer|org(?:anization)?)\b|get_jwt_identity|session\[/.test(code) || SAVES_FOR_SELF.test(code) || isInSession(code, params),
    byId: /\.(get|get_or_404|filter|filter_by|find_one|execute)\([^)]{0,300}?\b(\w*id|pk)\b|get_object_or_404\([^)]{0,300}?\b(\w*id|pk)\b/i.test(code),
    signsUp: signsUp(code), writes: WRITES.test(code), asksMethod: /\brequest\.method\b/.test(code),
    reads: /\.(query|all|filter\w*|execute|select|find\w*|get|get_\w+(?=\()|list_\w+(?=\()|fetch\w*|objects|scalars?)\b|_or_404\(|\b(service|repo\w*|crud|db|dao|manager)\b/i.test(code),
  };
}

// A class with the classes of the app it is built on.
export function lineage(start, classNamed) {
  const all = [start];
  for (let i = 0; i < all.length && all.length < 12; i++) {
    for (const base of all[i].cls.bases) {
      const parent = classNamed(all[i].info, base);
      if (parent && !all.some((x) => x.cls === parent.cls)) all.push(parent);
    }
  }
  return all;
}

// What a visitor sent, as text: request.form["age"], request.args.get("page"), request.GET.get("q")
export const ASKED = String.raw`(?:flask\.|self\.)?request\.(?:args|form|values|GET|POST|query_params)(?:\.get\([^()]*\)|\[[^\]]*\])`;
export const NOT_TEXT = /\btype\s*=/; // request.args.get("page", type=int)
