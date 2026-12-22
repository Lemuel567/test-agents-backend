// DAST: transport security posture. Checks whether the target is served over HTTPS,
// and whether a plaintext HTTP origin redirects to HTTPS.
import { makeFinding } from '../findings.js';
import { cell } from '../coverage.js';

export default {
  name: 'transport-tls',
  kind: 'dast',
  categories: ['crypto', 'headers'],
  appliesTo: (e) => Boolean(e.scope.targetUrl),
  async run(ctx) {
    const url = new URL(ctx.engagement.scope.targetUrl);
    const findings = [];
    const notes = [];

    if (url.protocol === 'http:') {
      findings.push(
        makeFinding({
          severity: 'high',
          confidence: 'confirmed',
          cwe: 'CWE-319',
          owasp: 'A02:2021 Cryptographic Failures',
          category: 'A02:2021 Cryptographic Failures',
          cvssVector: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N',
          analyzer: this.name,
          title: 'Application served over plaintext HTTP',
          affected: url.toString(),
          description: 'The target base URL uses http://, so all traffic — including credentials and session cookies — travels unencrypted.',
          reproduction: [`curl -v ${url.toString()}`, '# note the connection is plaintext (no TLS handshake)'],
          evidence: { scheme: 'http' },
          impact: 'Any network observer (shared Wi-Fi, ISP, on-path attacker) can read and modify traffic, capturing credentials and hijacking sessions.',
          remediation: 'Serve the application exclusively over HTTPS and redirect HTTP→HTTPS with HSTS enabled.',
          references: ['https://owasp.org/www-project-top-ten/2021/A02_2021-Cryptographic_Failures/'],
        }),
      );
      notes.push('transport-tls: target is plaintext HTTP');
    } else {
      // HTTPS target: check that the plaintext counterpart redirects up to HTTPS.
      const httpUrl = `http://${url.host}${url.pathname}`;
      const res = await ctx.client.request(httpUrl, { method: 'GET', redirect: 'manual' }).catch(() => null);
      if (res && !res.skipped && !res.error) {
        const loc = res.headers?.location || '';
        const redirectsUp = res.status >= 300 && res.status < 400 && loc.startsWith('https:');
        if (!redirectsUp && res.status < 400) {
          findings.push(
            makeFinding({
              severity: 'medium',
              confidence: 'likely',
              cwe: 'CWE-319',
              owasp: 'A02:2021 Cryptographic Failures',
              category: 'A02:2021 Cryptographic Failures',
              cvssVector: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N',
              analyzer: this.name,
              title: 'Plaintext HTTP origin does not redirect to HTTPS',
              affected: httpUrl,
              description: `Requesting ${httpUrl} returned HTTP ${res.status} rather than a redirect to https://. Content may be served over plaintext.`,
              reproduction: [`curl -sI ${httpUrl}`, '# expected a 301/302 to https://, observed otherwise'],
              evidence: { status: res.status, location: loc || null },
              impact: 'Users reaching the app over HTTP are not upgraded to TLS, exposing that traffic to interception.',
              remediation: 'Return 301 to the https:// equivalent for all HTTP requests, then rely on HSTS.',
              references: ['https://owasp.org/www-project-secure-headers/'],
            }),
          );
        }
        notes.push(`transport-tls: http origin returned ${res.status}`);
      } else {
        notes.push('transport-tls: plaintext origin not reachable (good, or filtered)');
      }
    }

    return {
      findings,
      coverage: {
        crypto: cell('tested', 'transport scheme & HTTP→HTTPS redirect'),
      },
      notes,
    };
  },
};
