// DAST: inspect Set-Cookie flags on the target. Flags session cookies missing
// HttpOnly / Secure / SameSite — classic session-hijacking and CSRF enablers.
import { makeFinding } from '../findings.js';
import { cell } from '../coverage.js';

function parseSetCookies(res) {
  // fetch collapses duplicate Set-Cookie into one comma-joined string; split carefully.
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  // Split on commas that precede a "name=" token (avoids splitting Expires=..., GMT).
  return raw.split(/,(?=\s*[^;,\s]+=)/).map((c) => c.trim()).filter(Boolean);
}

function cookieName(c) {
  return c.split('=')[0].trim();
}

function looksLikeSession(name) {
  return /sess|sid|auth|token|jwt|csrf|xsrf/i.test(name);
}

export default {
  name: 'cookie-flags',
  kind: 'dast',
  categories: ['session'],
  appliesTo: (e) => Boolean(e.scope.targetUrl),
  async run(ctx) {
    const url = ctx.engagement.scope.targetUrl;
    const res = await ctx.client.request(url, { method: 'GET', redirect: 'manual' });
    if (res.skipped || res.error) {
      return { coverage: { session: cell('blocked', res.reason || 'request failed') }, notes: [`cookie-flags: fetch failed`] };
    }
    const cookies = parseSetCookies(res);
    if (!cookies.length) {
      return {
        coverage: { session: cell('tested', 'no Set-Cookie on base URL') },
        notes: ['cookie-flags: target set no cookies on the base URL'],
      };
    }
    const findings = [];
    const isHttps = url.startsWith('https:');
    for (const c of cookies) {
      const name = cookieName(c);
      const lc = c.toLowerCase();
      const hasHttpOnly = lc.includes('httponly');
      const hasSecure = lc.includes('secure');
      const sameSite = (lc.match(/samesite=(\w+)/) || [])[1] || null;
      const sessiony = looksLikeSession(name);
      const problems = [];
      if (!hasHttpOnly) problems.push('HttpOnly missing (readable by JavaScript → XSS can steal it)');
      if (isHttps && !hasSecure) problems.push('Secure missing (can be sent over plaintext HTTP)');
      if (!sameSite || sameSite === 'none') problems.push(`SameSite=${sameSite || 'unset'} (weak CSRF posture)`);
      if (!problems.length) continue;

      const severity = sessiony ? (!hasHttpOnly ? 'high' : 'medium') : 'low';
      findings.push(
        makeFinding({
          severity,
          confidence: 'confirmed',
          cwe: 'CWE-1004',
          owasp: 'A05:2021 Security Misconfiguration',
          category: 'A05:2021 Security Misconfiguration',
          cvssVector: sessiony
            ? 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:L/A:N'
            : 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:N/A:N',
          analyzer: this.name,
          title: `Cookie "${name}" has weak security flags${sessiony ? ' (session-like)' : ''}`,
          affected: `${url} → Set-Cookie: ${name}`,
          description: `The cookie "${name}" is set with weak attributes: ${problems.join('; ')}.`,
          reproduction: [`curl -sI ${url}`, `# inspect the Set-Cookie header for "${name}"`],
          evidence: { cookie: c },
          impact: sessiony
            ? 'A session/auth cookie without HttpOnly can be exfiltrated by any XSS, leading to session hijacking. Missing SameSite enables CSRF.'
            : 'Weak cookie flags widen exposure to theft and cross-site request forgery.',
          remediation: 'Set session cookies with HttpOnly; Secure; SameSite=Lax (or Strict). Scope Path and Domain tightly.',
          references: ['https://owasp.org/www-community/controls/SecureCookieAttribute'],
        }),
      );
    }
    return {
      findings,
      coverage: { session: cell('tested', `${cookies.length} cookie(s) inspected`) },
      notes: [`cookie-flags: ${findings.length} weak cookie(s)`],
    };
  },
};
