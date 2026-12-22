// DAST: forced-browsing for commonly-exposed sensitive files/endpoints.
// GET-only, rate-limited, and bounded by a small wordlist. Flags only responses
// that genuinely look like the sensitive artifact (not soft-404 HTML).
import { makeFinding } from '../findings.js';
import { cell } from '../coverage.js';

const PROBES = [
  { path: '/.env', match: /(^|\n)\s*[A-Z0-9_]+\s*=/, label: 'environment file', sev: 'critical' },
  { path: '/.git/config', match: /\[core\]|\[remote /, label: 'exposed .git repository', sev: 'high' },
  { path: '/.git/HEAD', match: /ref:\s*refs\//, label: 'exposed .git repository', sev: 'high' },
  { path: '/config.json', match: /[{][\s\S]*(password|secret|apiKey|token)/i, label: 'config file with secrets', sev: 'high' },
  { path: '/package.json', match: /"dependencies"\s*:/, label: 'package.json (info disclosure)', sev: 'info' },
  { path: '/.DS_Store', match: /Bud1|\u0000\u0000\u0000\u0001Bud1/, label: 'macOS .DS_Store listing', sev: 'low' },
  { path: '/backup.zip', match: /^PK\u0003\u0004/, label: 'backup archive', sev: 'high' },
  { path: '/.htpasswd', match: /:\$(apr1|2y|1)\$/, label: 'htpasswd credential file', sev: 'high' },
  { path: '/server-status', match: /Apache Server Status|Server Version/, label: 'Apache server-status', sev: 'medium' },
  { path: '/actuator/env', match: /"activeProfiles"|"propertySources"/, label: 'Spring Actuator env', sev: 'high' },
  { path: '/phpinfo.php', match: /phpinfo\(\)|PHP Version/, label: 'phpinfo()', sev: 'medium' },
  { path: '/swagger.json', match: /"swagger"|"openapi"/, label: 'API spec (attack-surface map)', sev: 'info' },
];

const SEV_META = {
  critical: { cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:L', cwe: 'CWE-538' },
  high: { cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N', cwe: 'CWE-538' },
  medium: { cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N', cwe: 'CWE-200' },
  low: { cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N', cwe: 'CWE-200' },
  info: { cwe: 'CWE-200' },
};

export default {
  name: 'sensitive-paths',
  kind: 'dast',
  categories: ['misconfig', 'secrets'],
  appliesTo: (e) => Boolean(e.scope.targetUrl),
  async run(ctx) {
    const origin = ctx.engagement.scope.targetOrigin;
    const findings = [];
    let probed = 0;
    for (const p of PROBES) {
      if (ctx.client.budgetRemaining <= 0) break;
      const target = origin + p.path;
      const res = await ctx.client.request(target, { method: 'GET', redirect: 'manual' });
      if (res.skipped || res.error) continue;
      probed += 1;
      if (res.status === 200 && typeof res.body === 'string' && p.match.test(res.body)) {
        const meta = SEV_META[p.sev] || {};
        findings.push(
          makeFinding({
            severity: p.sev,
            confidence: 'confirmed',
            cwe: meta.cwe,
            owasp: 'A05:2021 Security Misconfiguration',
            category: 'A05:2021 Security Misconfiguration',
            cvssVector: meta.cvssVector,
            analyzer: this.name,
            title: `Exposed sensitive resource: ${p.path} (${p.label})`,
            affected: target,
            description: `${target} returned HTTP 200 with content matching a ${p.label}. This resource should not be publicly reachable.`,
            reproduction: [`curl -s ${target}`, `# response body matches the signature of a ${p.label}`],
            evidence: { url: target, status: res.status, bodySample: String(res.body).slice(0, 300) },
            impact:
              p.sev === 'critical' || p.sev === 'high'
                ? 'Direct disclosure of secrets, source, or credentials — frequently a straight path to full compromise.'
                : 'Information disclosure that aids an attacker in mapping and attacking the application.',
            remediation: 'Remove the file from the web root / deny access at the server. Never deploy VCS metadata, env files, or backups to a served directory.',
            references: ['https://owasp.org/www-project-web-security-testing-guide/'],
          }),
        );
      }
    }
    return {
      findings,
      coverage: {
        misconfig: cell('tested', `forced-browsing ${probed}/${PROBES.length} paths`),
        secrets: cell('tested', 'checked for exposed env/config/VCS over HTTP'),
      },
      notes: [`sensitive-paths: probed ${probed} paths, ${findings.length} exposed`],
    };
  },
};
