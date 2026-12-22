// DAST: reflected-input probe. Appends a unique benign marker to query parameters
// and checks whether it is reflected unencoded (potential reflected XSS) or triggers
// a database error (potential SQL injection). This is a safe, low-impact heuristic:
// the marker payloads are inert and the analyzer only reads responses.
import { makeFinding } from '../findings.js';
import { cell } from '../coverage.js';

const MARKER = 'SNTL' + Math.random().toString(36).slice(2, 8);
// Inert reflection payload: angle brackets + marker. We never execute anything; we only
// check whether the raw characters come back unescaped in an HTML response.
const XSS_PROBE = `<${MARKER}>`;
// Classic error-based SQLi canary.
const SQL_PROBE = `'${MARKER}`;

const SQL_ERRORS = [
  /SQL syntax.*MySQL/i,
  /Warning.*mysqli?/i,
  /PostgreSQL.*ERROR/i,
  /SQLITE_ERROR|sqlite3\.OperationalError/i,
  /ORA-\d{5}/,
  /Microsoft OLE DB Provider for SQL Server/i,
  /Unclosed quotation mark after the character string/i,
  /SQLSTATE\[/i,
];

function withParam(urlStr, key, value) {
  const u = new URL(urlStr);
  u.searchParams.set(key, value);
  return u.toString();
}

export default {
  name: 'input-reflection',
  kind: 'dast',
  categories: ['xss', 'injection'],
  appliesTo: (e) => Boolean(e.scope.targetUrl),
  async run(ctx) {
    const base = ctx.engagement.scope.targetUrl;
    const findings = [];
    const notes = [];

    // Discover candidate parameters: those already present on the target URL, plus a few common names.
    const u = new URL(base);
    const params = new Set([...u.searchParams.keys()]);
    for (const common of ['q', 'search', 'name', 'id', 'redirect', 'next']) params.add(common);

    let tested = 0;
    for (const key of params) {
      if (ctx.client.budgetRemaining <= 1) break;

      // 1) Reflected-XSS reflection check.
      const xssUrl = withParam(base, key, XSS_PROBE);
      const xssRes = await ctx.client.request(xssUrl, { method: 'GET', redirect: 'manual' });
      if (!xssRes.skipped && !xssRes.error && typeof xssRes.body === 'string') {
        tested += 1;
        const ctype = xssRes.headers['content-type'] || '';
        if (ctype.includes('html') && xssRes.body.includes(XSS_PROBE)) {
          findings.push(
            makeFinding({
              severity: 'high',
              confidence: 'likely',
              cwe: 'CWE-79',
              owasp: 'A03:2021 Injection',
              category: 'A03:2021 Injection',
              cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N',
              analyzer: this.name,
              title: `Reflected unencoded input in parameter "${key}" (potential reflected XSS)`,
              affected: `${base} ?${key}=`,
              description: `The value of query parameter "${key}" was reflected into an HTML response with angle brackets intact (marker "${XSS_PROBE}" found verbatim). Unencoded reflection into HTML is the precondition for reflected XSS. Confirm by checking the exact sink/context.`,
              reproduction: [`curl -s '${xssUrl}'`, `# the response HTML contains ${XSS_PROBE} unescaped`],
              evidence: { parameter: key, probe: XSS_PROBE, contentType: ctype, reflected: true },
              impact: 'If the reflection lands in an executable HTML/JS context, an attacker can run script in victims\' sessions (session theft, UI redress, action-on-behalf).',
              remediation: 'Context-aware output encoding (HTML-entity encode by default); add a strict CSP as defense in depth. Prefer frameworks that auto-escape.',
              references: ['https://owasp.org/www-community/attacks/xss/'],
            }),
          );
        }
      }

      if (ctx.client.budgetRemaining <= 1) break;

      // 2) Error-based SQLi canary.
      const sqlUrl = withParam(base, key, SQL_PROBE);
      const sqlRes = await ctx.client.request(sqlUrl, { method: 'GET', redirect: 'manual' });
      if (!sqlRes.skipped && !sqlRes.error && typeof sqlRes.body === 'string') {
        const matched = SQL_ERRORS.find((re) => re.test(sqlRes.body));
        if (matched) {
          findings.push(
            makeFinding({
              severity: 'high',
              confidence: 'likely',
              cwe: 'CWE-89',
              owasp: 'A03:2021 Injection',
              category: 'A03:2021 Injection',
              cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
              analyzer: this.name,
              title: `Database error provoked by single quote in parameter "${key}" (potential SQL injection)`,
              affected: `${base} ?${key}=`,
              description: `Supplying a single quote in "${key}" elicited a database error message in the response. This strongly suggests input is concatenated into a SQL statement without parameterization.`,
              reproduction: [`curl -s '${sqlUrl}'`, '# response contains a database error string'],
              evidence: { parameter: key, probe: SQL_PROBE, errorSignature: String(matched) },
              impact: 'SQL injection can allow reading/altering the entire database, authentication bypass, and in some configs command execution.',
              remediation: 'Use parameterized queries / prepared statements everywhere. Never build SQL by string concatenation. Add least-privilege DB accounts and suppress verbose errors.',
              references: ['https://owasp.org/www-community/attacks/SQL_Injection'],
            }),
          );
        }
      }
    }

    notes.push(`input-reflection: tested ${tested} parameter(s) with inert markers`);
    return {
      findings,
      coverage: {
        xss: cell('tested', `reflection check on ${tested} param(s)`),
        injection: cell('tested', 'error-based SQLi canary on query params'),
      },
      notes,
    };
  },
};
