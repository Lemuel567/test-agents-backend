// Secret masking. Rule of Engagement #5: sensitive values are never emitted in clear.
// Used on all evidence strings before they are stored or returned.

// Patterns for common secret shapes. Each capture masks the secret-bearing part.
const PATTERNS = [
  // JWTs
  { re: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, label: 'JWT' },
  // Common provider tokens / keys
  { re: /\b(gh[pousr]_[A-Za-z0-9]{20,})\b/g, label: 'github-token' },
  { re: /\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/g, label: 'slack-token' },
  { re: /\b(AKIA[0-9A-Z]{16})\b/g, label: 'aws-access-key-id' },
  { re: /\b(sk-[A-Za-z0-9]{20,})\b/g, label: 'api-key' },
  // Authorization: Bearer / Basic header values
  { re: /\b(Authorization:\s*(?:Bearer|Basic)\s+)([A-Za-z0-9._~+/=-]{8,})/gi, label: 'auth-header', group: 2 },
  // key=value secrets in config / query strings
  { re: /\b((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|session)\s*[=:]\s*)(["']?)([^\s"'&,;]{4,})\2/gi, label: 'kv-secret', group: 3 },
];

function maskMiddle(s) {
  if (s.length <= 8) return '****';
  return `${s.slice(0, 3)}…${s.slice(-2)} [${s.length} chars]`;
}

// Replace secrets in an arbitrary string with masked placeholders.
export function maskString(input) {
  if (typeof input !== 'string' || !input) return input;
  let out = input;
  for (const { re, label, group } of PATTERNS) {
    out = out.replace(re, (match, ...rest) => {
      // rest = [g1, g2, ..., offset, fullString, (named groups)]
      const groups = rest.slice(0, -2);
      if (group) {
        const secret = groups[group - 1] ?? '';
        const prefix = groups.slice(0, group - 1).join('');
        return `${prefix}<masked:${label}:${maskMiddle(secret)}>`;
      }
      return `<masked:${label}:${maskMiddle(match)}>`;
    });
  }
  return out;
}

// Recursively mask every string in an object/array (for structured evidence).
export function maskDeep(value) {
  if (typeof value === 'string') return maskString(value);
  if (Array.isArray(value)) return value.map(maskDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      // Mask obviously-sensitive keys wholesale.
      if (/^(authorization|cookie|set-cookie|password|secret|token)$/i.test(k) && typeof v === 'string') {
        out[k] = maskString(v.length > 8 ? `${v.slice(0, 3)}…${v.slice(-2)} [${v.length} chars]` : '****');
      } else {
        out[k] = maskDeep(v);
      }
    }
    return out;
  }
  return value;
}
