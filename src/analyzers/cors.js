// DAST: CORS misconfiguration probe. Sends an Origin header and inspects the
// Access-Control-Allow-Origin / -Credentials reflection. Read-only and safe.
import { makeFinding } from '../findings.js';
import { cell } from '../coverage.js';

const EVIL_ORIGIN = 'https://sentinel-cors-probe.example';

export default {
  name: 'cors',
  kind: 'dast',
  categories: ['cors'],
  appliesTo: (e) => Boolean(e.scope.targetUrl),
  async run(ctx) {
    const url = ctx.engagement.scope.targetUrl;
    const res = await ctx.client.request(url, {
      method: 'GET',
      headers: { Origin: EVIL_ORIGIN },
      redirect: 'manual',
    });
    if (res.skipped || res.error) {
      return { coverage: { cors: cell('blocked', res.reason || 'request failed') }, notes: ['cors: fetch failed'] };
    }
    const acao = res.headers['access-control-allow-origin'];
    const acac = (res.headers['access-control-allow-credentials'] || '').toLowerCase() === 'true';
    const findings = [];

    if (acao) {
      const reflectsEvil = acao === EVIL_ORIGIN;
      const wildcard = acao === '*';
      if (reflectsEvil && acac) {
        findings.push(
          makeFinding({
            severity: 'high',
            confidence: 'confirmed',
            cwe: 'CWE-942',
            owasp: 'A05:2021 Security Misconfiguration',
            category: 'A05:2021 Security Misconfiguration',
            cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:L/A:N',
            analyzer: this.name,
            title: 'CORS reflects arbitrary Origin with credentials allowed',
            affected: `${url} (Access-Control-Allow-Origin)`,
            description: `The server reflected the attacker-supplied Origin (${EVIL_ORIGIN}) in Access-Control-Allow-Origin and set Access-Control-Allow-Credentials: true. Any malicious site can make credentialed cross-origin requests and read the responses.`,
            reproduction: [
              `curl -s -H "Origin: ${EVIL_ORIGIN}" -I ${url}`,
              '# observe Access-Control-Allow-Origin echoes the Origin AND Allow-Credentials: true',
            ],
            evidence: { 'access-control-allow-origin': acao, 'access-control-allow-credentials': acac },
            impact: 'A victim visiting an attacker page has their authenticated session used to read protected data cross-origin — full read access to their account data.',
            remediation: 'Never reflect Origin blindly with credentials. Maintain a strict server-side allowlist of trusted origins; return the requesting Origin only if it is on the list.',
            references: ['https://portswigger.net/web-security/cors'],
          }),
        );
      } else if (reflectsEvil && !acac) {
        findings.push(
          makeFinding({
            severity: 'medium',
            confidence: 'confirmed',
            cwe: 'CWE-942',
            owasp: 'A05:2021 Security Misconfiguration',
            category: 'A05:2021 Security Misconfiguration',
            cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:N/A:N',
            analyzer: this.name,
            title: 'CORS reflects arbitrary Origin (no credentials)',
            affected: `${url} (Access-Control-Allow-Origin)`,
            description: `The server reflected the attacker-supplied Origin (${EVIL_ORIGIN}). Credentials are not allowed, so impact is limited to non-authenticated data, but the policy is still overly permissive.`,
            reproduction: [`curl -s -H "Origin: ${EVIL_ORIGIN}" -I ${url}`],
            evidence: { 'access-control-allow-origin': acao },
            impact: 'Any origin can read non-credentialed responses; risky if the endpoint returns data that should be origin-restricted.',
            remediation: 'Replace Origin reflection with a server-side allowlist.',
            references: ['https://portswigger.net/web-security/cors'],
          }),
        );
      } else if (wildcard && acac) {
        // Browsers forbid * with credentials, but some servers send it; flag the contradiction.
        findings.push(
          makeFinding({
            severity: 'low',
            confidence: 'likely',
            cwe: 'CWE-942',
            owasp: 'A05:2021 Security Misconfiguration',
            category: 'A05:2021 Security Misconfiguration',
            analyzer: this.name,
            title: 'CORS wildcard with credentials (contradictory policy)',
            affected: `${url}`,
            description: 'Access-Control-Allow-Origin: * sent together with Allow-Credentials: true. Browsers reject this combination, but it signals a confused CORS configuration.',
            reproduction: [`curl -s -H "Origin: ${EVIL_ORIGIN}" -I ${url}`],
            evidence: { 'access-control-allow-origin': acao, 'access-control-allow-credentials': acac },
            impact: 'Indicates misunderstanding of CORS; often paired with other permissive settings.',
            remediation: 'Decide explicitly: either public (* , no credentials) or a credentialed allowlist of specific origins.',
            references: ['https://portswigger.net/web-security/cors'],
          }),
        );
      }
    }
    return {
      findings,
      coverage: { cors: cell('tested', acao ? `ACAO=${acao}` : 'no CORS headers returned') },
      notes: [`cors: ${findings.length} issue(s); ACAO=${acao || 'none'}`],
    };
  },
};
