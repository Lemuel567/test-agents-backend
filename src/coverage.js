// Canonical coverage taxonomy. The coverage matrix is (surface × category),
// each cell marked tested / not-applicable / blocked. This is the "every flaw" discipline:
// a category we did not reach is a reported gap, not a silent omission.
export const CATEGORIES = [
  { key: 'access-control', label: 'Access control / IDOR / privilege escalation' },
  { key: 'authentication', label: 'Authentication & account recovery' },
  { key: 'session', label: 'Session management & CSRF' },
  { key: 'injection', label: 'Injection (SQL/NoSQL/cmd/SSTI/XXE)' },
  { key: 'xss', label: 'Cross-site scripting / client-side' },
  { key: 'cors', label: 'CORS & cross-origin policy' },
  { key: 'ssrf', label: 'SSRF & server-side request handling' },
  { key: 'crypto', label: 'Cryptography & secret storage' },
  { key: 'headers', label: 'Security headers & transport' },
  { key: 'misconfig', label: 'Security misconfiguration & exposure' },
  { key: 'secrets', label: 'Hardcoded secrets / credential leakage' },
  { key: 'components', label: 'Vulnerable & outdated components (SCA)' },
  { key: 'business-logic', label: 'Business logic & rate limiting' },
  { key: 'reliability', label: 'Reliability / error handling / crashes' },
  { key: 'usability', label: 'Usability & accessibility (HCI)' },
  { key: 'architecture', label: 'Architecture & code structure' },
];

export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);

// A coverage cell: status is 'tested' | 'not-applicable' | 'blocked'.
export function cell(status, note = '') {
  return { status, note };
}
