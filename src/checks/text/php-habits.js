// Habits that make PHP apps slow or unreliable, login tokens that nobody checks, and what logs and answers give away.
import { sameSides } from '../code/logic.js';
import { valueAt } from '../decisions/sent.js';
import { REVEALS } from '../names.js';
import { choiceInPhp } from './choices.js';
import { decidesNothing } from './always.js';
import { isCommand } from './php-code.js';
import { brief, callsIn, closing, textsIn } from './reading.js';

// Runs once or by hand, where one query more does no harm.
const RUNS_ONCE = /(^|\/)(?:database|migrations?|seed\w*|console|commands?|cron|bin|scripts?|install\w*|setup|jobs)(?:\/|\.php$)/i;
const SMALL = /^(?:Setting|Config\w*|Role|Permission|Categor\w*|Tag|Status\w*|Type|Countr\w*|Currenc\w*|Language|Locale|Plan|Level|Option|Region|City|State|Faq|Menu\w*|Feature|Page)s?$/i;
const PEOPLE = '(?:users?|customers?|accounts?|members?|admins?|employees?|students?)';
const READS = /\b(?:query|prepare|mysqli_query|mysqli_prepare|pg_query|DB::select|get_results|get_row|get_var)\s*\(\s*(?:\$[\w>-]+\s*,\s*)?["']\s*select\b|\bDB::table\([^()]*\)[\s\S]{0,200}?->(?:get|first|value|count|sum|exists|pluck)\(/i;
const NOT_REACHED = /^\s*(?:case\b|default\b|end\w+|else|break\b|function\b|class\b|abstract\b|final\b|interface\b|trait\b|enum\b|namespace\b|use\b|const\b|[A-Za-z_]\w*\s*:(?!:)|#\[|;|\?>)/;
const LOGS = /^(?:error_log|syslog|logger|\\?(?:[\w\\]+\\)?Log::\w+|file_put_contents)$|->(?:info|debug|error|warning|notice|critical|alert|log)$/;
const SECRET = /(?:\$_(?:POST|GET|REQUEST)\[\s*["']|->(?:input\(\s*["']|get\(\s*["'])?|\$|\[\s*["'])((?:\w{1,20}_)?(?:password|passwd|pwd|card_?number|cvv|cvc|otp|api_?key|client_?secret))\b(?!\s*(?:=>|_))/i;

// A page where people log in: it compares the password, and then it remembers who came.
const LOGS_IN = /password_verify\s*\(|\bHash::check\(|\bmd5\s*\(|\bsha1\s*\(|\bpassw\w*['"\]]*\s*={2,3}|={2,3}\s*\$?\w*passw|\bselect\b[^;]{0,300}\bwhere\b[^;]{0,300}\bpassw/i;
const KEEPS_LOGIN = /\$_SESSION\[\s*["'](?:\w*(?:user|uid|login|logged|auth|admin|account|member|customer|student)\w*|id|email|name)["']\s*\]\s*=(?!=)/i;
const TAKES_NAME = /\$_(?:POST|REQUEST)\[\s*["']\w*(?:user|e?mail|login|name|phone|matric|index_?n)\w*["']/i;

const models = new WeakMap();
// The classes that stand for a table: class Product extends Model
function modelsOf(project) {
  if (!models.has(project)) models.set(project, new Set([...project.codeText.matchAll(/\bclass\s+(\w+)\s+extends\s+\\?(?:[\w\\]+\\)?(?:\w*Model|Authenticatable|Eloquent|ActiveRecord)\b/g)].map((m) => m[1])));
  return models.get(project);
}

// $payload['jti'] and $payload['exp'] say which token it is and until when. They do not say who someone is.
function readsTimesOnly(whole) {
  const name = /\$(\w+)\s*=\s*json_decode\s*\(/.exec(whole)?.[1];
  const read = name ? [...whole.matchAll(new RegExp(`\\$${name}\\b(?:\\[\\s*["'](\\w+)["']\\s*\\]|->(\\w+))`, 'g'))].map((m) => m[1] ?? m[2]) : [];
  return read.length > 0 && read.every((x) => /^(?:jti|exp|iat|nbf|iss|aud|typ|alg|kid)$/.test(x));
}

export function checkPhpHabits(info, project, hit) {
  const { file, list, whole } = info;
  const isOnce = RUNS_ONCE.test(file.path);
  const endOf = (i) => {
    const k = list.findIndex((s, at) => at > i && s.code === '}' && s.level === list[i].level);
    return k < 0 ? list.length : k;
  };
  let checkedTo = -1;
  let waits = null;

  list.forEach((s, i) => {
    const { code, line, end } = s;
    const next = list[i + 1];

    if (end === '{' && /^\s*catch\s*\(/.test(code) && next?.code === '}') {
      const isExplained = file.lines.slice(line - 1, next.line).some((l) => /\/\/|#|\/\*|^\s*\*/.test(l)); // Someone wrote down why nothing happens here.
      if (!isExplained) hit('swallowed-error', line, 'confirmed');
    }
    if (end === ';' && /^\s*(?:return\b|throw\b|exit\b|die\b)/.test(code) && next && next.code !== '}' && next.level === s.level && !NOT_REACHED.test(next.code) && !/^\s*(?:exit|die|return)\s*(?:\(\s*\))?\s*;/.test(next.code)) hit('unreachable-code', next.line, 'confirmed', `It comes after "${brief(code)}"`);

    // foreach ($orders as $o) { … SELECT … }
    if (!isOnce && i > checkedTo && end === '{' && /^\s*(?:foreach|for|while)\s*\(/.test(code) && !/<\s*=?\s*\d{1,2}\s*;/.test(code)) {
      const to = endOf(i);
      const at = list.findIndex((x, k) => k > i && k < to && readsData(x.code, k));
      if (at > 0) {
        hit('query-in-loop', list[at].line, 'likely', 'One query for every round of the loop');
        checkedTo = to;
      }
    }

    // print_r($rows), but not print_r($rows, true), which gives a text
    const shown = isOnce || isCommand(file) ? null : /^\s*(?:<\?(?:php|=)?\s*)?(var_dump|print_r|var_export)\s*\((?!\s*\$e(?:rr(?:or)?|x)?->)/.exec(code);
    const isCaught = shown && list.slice(Math.max(0, i - 8), i).some((x) => /\bob_start\s*\(/.test(x.code)); // ob_start(); var_dump($x); return ob_get_clean();
    if (shown && !isCaught && !/,\s*(?:true|1)\s*\)/i.test(code) && !/text\/plain/i.test(whole)) hit('debug-leftovers', line, 'likely', `${shown[1]}() shows its value to every visitor`);
    for (const m of sameSides(code, 'php')) hit('broken-logic', line, 'confirmed', m.note);
    // if ($role == 'admin' || 'editor')
    const asked = /\|\||&&|\b(?:or|and)\b/i.test(code) ? /^\s*(?:\}\s*)?(?:else\s*)?(?:if|while)\s*\(/i.exec(code) : null;
    const close = asked ? closing(code, asked[0].length - 1) : -1;
    const nothing = close > 0 ? decidesNothing(code.slice(asked[0].length, close)) : null;
    if (nothing) hit(nothing.never ? 'broken-logic' : 'always-true', line, 'confirmed', nothing.note);
    const choice = /str|pos/.test(code) ? choiceInPhp(code, whole) : null;
    if (choice) hit('broken-logic', line, 'likely', choice);
    // $table->timestamp('published_at')->default(now())
    const field = isOnce && /\$table->\w+\(\s*["'](\w+)["'][^;]*->default\(\s*(?:now\(\)|\\?(?:Carbon\\)?Carbon::now\(\)|date\(|time\(\)|Str::(?:uuid|random)\()/.exec(code)?.[1];
    if (field) hit('value-set-at-start', line, 'confirmed', `"${field}" always starts with the moment when the table was made. Use useCurrent()`);
    if (/\bcurl_init\s*\(/.test(code)) waits ??= line;
    for (const c of callsIn(code, LOGS)) logs(c, line);
    for (const c of callsIn(code, /(?:^|\\)JWT::encode$/)) {
      const own = /^\$(\w+)$/.exec(c.args[0] ?? '')?.[1];
      const made = own ? madeOf(own, i) : c.args[0];
      if (made && /^(?:\[|array\()/.test(made.trim()) && !/["']exp["']/.test(made) && !(own && new RegExp(`\\$${own}\\[\\s*["']exp["']`).test(whole))) hit('jwt-no-expiry', line, 'likely', 'The token has no "exp"');
    }
    for (const c of callsIn(code, /(?:^|\\)JWT::decode$/)) if (/^(?:null|false|""|'')$/i.test(c.args[1] ?? '') || /^false$/i.test(c.args[2] ?? '')) hit('jwt-not-verified', line, 'confirmed');
    if (/json_decode\s*\(/.test(code) && /base64_decode\s*\(/.test(code + (list[i - 1]?.code ?? '')) && /\bexplode\(\s*["']\.["']\s*,/.test(whole) && /token|jwt|bearer|authorization/i.test(whole) && !/hash_hmac|openssl_verify|JWT::decode|hash_equals|verif/i.test(whole) && !readsTimesOnly(whole)) hit('jwt-not-verified', line, 'likely', 'The token is taken apart, and nothing checks its signature');
    answers(s, i);
  });
  // $_SESSION['user_id'] = $user['id'], right after the password was right
  if (/password_verify\s*\(|\bHash::check\(|\bpassw\w*['"\]]*\s*={2,3}|={2,3}\s*\$?(?:hashed_?)?passw|\bselect\b[^;]{0,300}\bwhere\b[^;]{0,300}\bpassw/i.test(whole) && !/session_regenerate_id/.test(whole)) {
    const s = list.find((x) => /\$_SESSION\[\s*["'](?:\w*(?:user|uid|login|logged|auth|admin|account|member|customer)\w*|id|email|name)["']\s*\]\s*=(?!=|\s*(?:null\b|false\b|["']{2}|array\(\s*\)|\[\s*\]))/i.test(x.code));
    const elsewhere = project.ask('php renews sessions', (text) => /session_regenerate_id/.test(text));
    if (s) hit('session-not-renewed', s.line, elsewhere ? 'potential' : 'likely', 'session_regenerate_id(true) is not called first');
  }
  if (LOGS_IN.test(whole) && KEEPS_LOGIN.test(whole) && TAKES_NAME.test(whole)) tellsNames();
  if (waits && /\bcurl_(?:multi_)?exec\s*\(/.test(whole) && !/TIMEOUT|["']timeout["']/i.test(whole)) hit('request-no-timeout', waits, 'confirmed', 'curl waits as long as it takes. Set CURLOPT_TIMEOUT');

  // $message = "Username not found", where another answer stands for a wrong password
  function tellsNames() {
    for (const s of list) {
      if (/\b(?:error_log|syslog|throw)\b|->(?:info|debug|error|warning|log)\(/.test(s.code)) continue;
      for (const { value } of textsIn(s.code, ['"', "'"])) {
        if (value.length > 400) continue;
        const said = [value.replace(/<[^<>]*>/g, ' '), ...[...value.matchAll(/["']([^"'\n]{4,120})["']/g)].map((m) => m[1])].map((t) => t.trim()).find((t) => t.length < 120 && REVEALS.test(t) && !/password/i.test(t));
        if (said) return hit('login-reveals-users', s.line, 'likely', `One of the answers is "${brief(said, 80)}"`);
      }
    }
  }

  function readsData(code, i) {
    if (READS.test(code)) return true;
    // $sql = "SELECT …"; $answer = $db->query($sql);
    const asked = /(?:->|\b)(?:query|mysqli_query|pg_query)\s*\(\s*(?:\$\w+(?:->\w+)*\s*,\s*)?\$(\w+)\s*[,)]/.exec(code)?.[1];
    if (asked && /^\s*["']\s*select\b/i.test(madeOf(asked, i) ?? '')) return true;
    const model = /\b([A-Z]\w*)::(?:find\w*|where\w*|first\w*|count|all)\s*\(/.exec(code)?.[1];
    if (model && modelsOf(project).has(model)) return true;
    const run = /(\$\w+)->execute\s*\(|\bmysqli_stmt_execute\s*\(\s*(\$\w+)/.exec(code);
    const name = run?.[1] ?? run?.[2];
    return Boolean(name) && new RegExp(`\\${name}\\s*=[^;]{0,200}?prepare\\w*\\s*\\(\\s*(?:\\$\\w+\\s*,\\s*)?["']\\s*select\\b`, 'i').test(whole);
  }

  // The last value that a name got before this place.
  function madeOf(name, i) {
    for (let k = i - 1; k >= Math.max(0, i - 60); k--) {
      const m = new RegExp(`^\\s*\\$${name}\\s*=(?!=)\\s*`).exec(list[k].code);
      if (m) return valueAt(list[k].code, m[0].length);
    }
    return null;
  }

  function logs(c, line) {
    if (c.name === 'file_put_contents' && !/log/i.test(c.args[0] ?? '')) return;
    const named = SECRET.exec(c.inside.replace(/(["'])(?:[^"'$\\\n]|\\.)*\1(?!\s*\])/g, '""'))?.[1];
    if (named) hit('personal-data-in-logs', line, 'confirmed', `${named} is logged`);
    else if (/\$_(?:POST|REQUEST)\b(?!\s*\[)|\$request->all\(\)|\brequest\(\)->all\(\)/.test(c.inside)) hit('personal-data-in-logs', line, 'potential', 'The whole request is logged, and it can hold passwords');
  }

  // echo json_encode($user), return response()->json($user)
  function answers(s, i) {
    const load = !isOnce && /controller|livewire|routes?\b/i.test(file.path) ? /\b([A-Z]\w*)::all\(\s*\)/.exec(s.code)?.[1] : null;
    if (load && modelsOf(project).has(load) && !SMALL.test(load)) hit('load-everything', s.line, 'likely', `${load}::all() has no limit`);
    const name = /(?:\bjson_encode\(|->json\()\s*\$(\w+)\s*[,)]/.exec(s.code)?.[1];
    const made = name && madeOf(name, i);
    if (!made) return;
    const before = list.slice(Math.max(0, i - 60), i).map((x) => x.code).join('\n');
    if (new RegExp(`\\bunset\\(\\s*\\$${name}|\\$${name}->(?:makeHidden|only|except)`).test(before)) return;
    const isRow = new RegExp(`\\bDB::table\\(\\s*["']${PEOPLE}["']\\s*\\)`, 'i').test(made) && !/->(?:select|value|pluck|count|exists)\(|->(?:get|first)\(\s*[["']/.test(made);
    const isFetched = /fetch(?:All|_assoc|_array|_object|_all|_row)?\s*\(/.test(made) && new RegExp(`\\bselect\\s+(?:\\w+\\.)?\\*\\s+from\\s+[\`"]?${PEOPLE}\\b`, 'i').test(before);
    const isUser = /\bUser::(?:find|first|where|all)/.test(made) && !/->(?:select|only|makeHidden)\(/.test(made) && /\bclass\s+User\s+extends\b/.test(project.codeText) && !/\$hidden\s*=\s*(?:\[|array\()[^\])]*password/.test(project.codeText);
    if ((isRow || isFetched || isUser) && /passw/i.test(project.codeText)) hit('whole-user-sent', s.line, 'likely', `$${name} is a whole ${isUser ? 'user' : 'row'}, with every field, also the password`);
  }
}
