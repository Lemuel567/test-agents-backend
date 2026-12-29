// How well the login cookie of a PHP app is protected.

// The cookie that session_start() makes can be read by every script on the page, unless the app says otherwise.
const LOGIN_KEPT = /\$_SESSION\s*\[\s*["'](?:\w*(?:user|admin|member|customer|student|teacher|login|logged|auth|account)\w*|id|uid|email|role)["']\s*\]\s*=(?!=)/i;
export function checkSessionCookie(infos, project, report) {
  const starts = infos.filter((i) => /(?<![\w$>:])session_start\s*\(/.test(i.whole));
  if (!starts.length || infos.some((i) => /session_set_cookie_params|cookie_httponly/i.test(i.whole)) || project.all.some((f) => /^(?:\.htaccess|\.user\.ini|php\.ini|Dockerfile|.*\.conf)$/i.test(f.name) && /cookie_httponly/i.test(f.text ?? ''))) return;
  const login = infos.find((i) => LOGIN_KEPT.test(i.whole) && /password_verify|passw|pwd|\bmd5\s*\(/i.test(i.whole));
  if (!login) return;
  const file = starts.includes(login) ? login : starts.find((i) => /config|session|auth|init|header|db|conn/i.test(i.file.name)) ?? starts[0];
  const s = file.list.find((x) => /(?<![\w$>:])session_start\s*\(/.test(x.code));
  if (s) report({ rule: 'weak-login-cookie', file: file.file.path, line: s.line, certainty: 'likely', note: 'PHP does not protect this cookie by itself. Call session_set_cookie_params() first' });
}
