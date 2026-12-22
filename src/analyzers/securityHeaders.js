// DAST: inspect HTTP security headers on the target's base URL.
import { makeFinding } from '../findings.js';
import { cell } from '../coverage.js';

const CHECKS = [
  {
    header: 'content-security-policy',
    missing: {
      severity: 'medium',
      cwe: 'CWE-1021',
      owasp: 'A05:2021 Security Misconfiguration',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:N',
      title: 'Missing Content-Security-Policy header',
      impact: 'No CSP means the browser applies no restriction on script/style/connect sources, enlarging the blast radius of any XSS and permitting data exfiltration to arbitrary origins.',
      remediation: "Send a restrictive CSP, e.g. default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'. Build it from an allowlist, not unsafe-inline.",
    },
  },
  {
    header: 'x-content-type-options',
    expect: (v) => v && v.toLowerCase() === 'nosniff',
    missing: {
      severity: 'low',
      cwe: 'CWE-16',
      owasp: 'A05:2021 Security Misconfiguration',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:N/A:N',
      title: 'Missing or weak X-Content-Type-Options header',
      impact: 'Browsers may MIME-sniff responses, turning a benign upload or endpoint into an executable script in some contexts.',
      remediation: 'Set X-Content-Type-Options: nosniff on all responses.',
    },
  },
  {
    header: 'x-frame-options',
    altHeader: 'content-security-policy',
    altContains: 'frame-ancestors',
    missing: {
      severity: 'low',
      cwe: 'CWE-1021',
      owasp: 'A05:2021 Security Misconfiguration',
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N',
      title: 'No clickjacking protection (X-Frame-Options / frame-ancestors)',
      impact: 'The app can be framed by an attacker page, enabling clickjacking of authenticated actions.',
      remediation: "Set X-Frame-Options: DENY, or a CSP frame-ancestors 'none' (or an explicit allowlist).",
    },
  },
  {
    header: 'strict-transport-security',
    onlyHttps: true,
    missing: {
      severity: 'medium',
      cwe: 'CWE-319',
      owasp: 'A02:2021 Cryptographic Failures',
      cvssVector: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N',
      title: 'Missing HTTP Strict-Transport-Security header',
      impact: 'Without HSTS, a man-in-the-middle can strip TLS and downgrade the first/subsequent connections to plaintext.',
      remediation: 'Set Strict-Transport-Security: max-age=31536000; includeSubDomains (add preload once validated).',
    },
  },
  {
    header: 'referrer-policy',
    missing: {
      severity: 'info',
      cwe: 'CWE-200',
      owasp: 'A05:2021 Security Misconfiguration',
      title: 'Missing Referrer-Policy header',
      impact: 'Full URLs (which may carry tokens or IDs) can leak to third-party sites via the Referer header.',
      remediation: 'Set Referrer-Policy: strict-origin-when-cross-origin or no-referrer.',
    },
  },
];

export default {
  name: 'security-headers',
  kind: 'dast',
  categories: ['headers', 'misconfig'],
  appliesTo: (e) => Boolean(e.scope.targetUrl),
  async run(ctx) {
    const url = ctx.engagement.scope.targetUrl;
    const res = await ctx.client.request(url, { method: 'GET', redirect: 'manual' });
    if (res.skipped || res.error) {
      return {
        coverage: { headers: cell('blocked', res.reason || 'request failed') },
        notes: [`security-headers: could not fetch ${url}: ${res.reason || 'error'}`],
      };
    }
    const isHttps = url.startsWith('https:');
    const findings = [];
    for (const check of CHECKS) {
      if (check.onlyHttps && !isHttps) continue;
      const val = res.headers[check.header];
      let ok;
      if (check.expect) ok = check.expect(val);
      else if (check.altHeader) {
        const altVal = res.headers[check.altHeader] || '';
        ok = Boolean(val) || altVal.toLowerCase().includes(check.altContains);
      } else ok = Boolean(val);

      if (!ok) {
        findings.push(
          makeFinding({
            ...check.missing,
            confidence: 'confirmed',
            category: check.missing.owasp,
            analyzer: this.name,
            affected: `${url} (response headers)`,
            description: `${check.missing.title}. Observed response did not include a valid "${check.header}" header.`,
            reproduction: [`curl -sI ${url}`, `# observe that the "${check.header}" header is absent or weak`],
            evidence: { requestedUrl: url, status: res.status, presentSecurityHeaders: pickSecurityHeaders(res.headers) },
            references: ['https://owasp.org/www-project-secure-headers/'],
          }),
        );
      }
    }
    return {
      findings,
      coverage: { headers: cell('tested', `checked ${CHECKS.length} headers`), misconfig: cell('tested', 'response header hardening') },
      notes: [`security-headers: ${findings.length} issue(s) on ${url}`],
    };
  },
};

function pickSecurityHeaders(headers) {
  const keys = [
    'content-security-policy',
    'x-content-type-options',
    'x-frame-options',
    'strict-transport-security',
    'referrer-policy',
    'permissions-policy',
    'cross-origin-opener-policy',
    'cross-origin-resource-policy',
  ];
  const out = {};
  for (const k of keys) if (headers[k]) out[k] = headers[k];
  return out;
}
