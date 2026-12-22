// Tells real-looking secrets apart from labels, placeholders and sample values.
export const SECRET_FIELD = /(^|[_.-]|[a-z])(password|passwd|pwd|secret|secret_?key|api_?key|apikey|access_?key|auth_?token|access_?token|private_?key|client_?secret|jwt_?secret|encryption_?key|signing_?key|db_?pass|smtp_?pass)$|^(pass|token|secret|bearer|passphrase)$/i;

const PLACEHOLDER = /^(your|my|the|some|enter|insert|replace|change|add|put|paste|example|sample|dummy|fake|test(ing)?|todo|tbd|none|null|undefined|true|false|xxx|abc|foo|bar|n\/a|secret|password|token|string|key|value|default|placeholder|redacted|hidden)([\W_].*|here|key|secret|token|password|\d*)?$|x{4,}|\*{3,}|\.{3}|…|<[^>]*>|\$\{|\{\{|%\(|^\$|change[_-]?(me|this)|your[_-]|_here$|-here$|goes[_-]?here|example\.|placeholder/i;

export function looksLikeSecret(value, name = '') {
  const v = String(value).trim();
  if (v.length < 6 || v.length > 500 || /\s/.test(v)) return false;
  if (PLACEHOLDER.test(v)) return false;
  if (/^(https?:|\/|\.\/|#|\.|--|data:|@)/.test(v)) return false; // Addresses, paths and selectors.
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(v)) return false; // Name of a setting.
  if (/^[a-z]+([A-Z][a-z]+)+$/.test(v) && !/\d/.test(v)) return false; // Name of a variable.
  if (/^[a-z]+([-_.:][a-z]+)+$/i.test(v) && !/\d/.test(v) && !/secret|key|pass/i.test(v)) return false; // Name of a file, event or class.
  if (/^(password|passwd|pwd|pass)$/i.test(name.replace(/^.*[_.-]/, ''))) return !/^(text|string|current-password|new-password|required|invalid|hashed?|strong|weak)$/i.test(v);
  if (/^[a-z]+[-_:.]?\d{1,4}$/i.test(v)) return false; // Such as "user:2" or "step3".
  if (/^[A-Za-z]+$/.test(v) && v.length < 12) return /secret|key|token|pass/i.test(name) && /^(jwt|session|cookie)/i.test(name);
  return true;
}

// Whether a password in an address, such as postgres://user:pass@host, is only a sample.
export function isSamplePassword(value, host = '') {
  return PLACEHOLDER.test(value) || /^(pass|pwd|postgres|root|admin|user|username|1234?5?6?|secret|\[.*\])$/i.test(value) || /^(localhost|127\.0\.0\.1|example\.|host$|db$|\[?host)/i.test(host) || /[<>{}$]/.test(value);
}
