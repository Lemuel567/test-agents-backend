// SCA: dependency vulnerability scan via osv-scanner over a source directory.
import { makeFinding, severityForScore } from '../findings.js';
import { cell } from '../coverage.js';
import { run } from '../exec.js';
import { config } from '../config.js';

// Extra flags (e.g. "--offline --download-offline-databases") for restricted networks.
const EXTRA_ARGS = (process.env.OSV_SCANNER_ARGS || '').split(/\s+/).filter(Boolean);

function maxCvssScore(vuln) {
  // OSV severities carry CVSS vectors; osv-scanner may also surface a numeric database_specific score.
  const scores = [];
  for (const s of vuln.severity || []) {
    const m = /CVSS:3\.\d\/.*/.exec(s.score || '');
    if (m) scores.push(m[0]);
  }
  return scores[0] || null; // return a vector if present; caller maps it
}

export default {
  name: 'sca-dependencies',
  kind: 'sca',
  categories: ['components'],
  appliesTo: (e) => Boolean(e.scope.sourceDir),
  async run(ctx) {
    const dir = ctx.engagement.scope.sourceDir;
    const args = ['scan', 'source', '--recursive', '--format', 'json', ...EXTRA_ARGS, dir];
    const res = await run(config.tools.osvScanner, args, { timeoutMs: 240000 });

    if (res.missing) {
      return {
        coverage: { components: cell('blocked', `osv-scanner not found (${config.tools.osvScanner})`) },
        notes: ['sca-dependencies: osv-scanner not installed; install it or set OSV_SCANNER_BIN'],
      };
    }

    // osv-scanner prints JSON to stdout; exit code 1 means "vulnerabilities found" (success for us).
    let data;
    try {
      data = JSON.parse(res.stdout);
    } catch {
      // Newer versions write JSON only when --output is given; try to salvage from stdout noise.
      const brace = res.stdout.indexOf('{');
      if (brace >= 0) {
        try { data = JSON.parse(res.stdout.slice(brace)); } catch { /* ignore */ }
      }
    }
    if (!data) {
      return {
        coverage: { components: cell('blocked', 'osv-scanner produced no parseable JSON') },
        notes: [`sca-dependencies: could not parse output (exit ${res.code}). stderr: ${res.stderr.slice(0, 200)}`],
      };
    }

    const findings = [];
    let pkgCount = 0;
    for (const result of data.results || []) {
      for (const pkg of result.packages || []) {
        pkgCount += 1;
        const p = pkg.package || {};
        for (const vuln of pkg.vulnerabilities || []) {
          const vector = maxCvssScore(vuln);
          const aliases = (vuln.aliases || []).filter((a) => a.startsWith('CVE-'));
          const idLabel = aliases[0] || vuln.id;
          const numeric = pkg.groups?.find((g) => (g.ids || []).includes(vuln.id))?.max_severity;
          const sev = vector
            ? undefined // cvssFromVector will derive severity
            : numeric
              ? severityForScore(parseFloat(numeric))
              : 'medium';
          findings.push(
            makeFinding({
              severity: sev,
              cvssVector: vector || undefined,
              confidence: 'confirmed',
              cwe: 'CWE-1395',
              owasp: 'A06:2021 Vulnerable and Outdated Components',
              category: 'A06:2021 Vulnerable and Outdated Components',
              analyzer: this.name,
              title: `${p.name}@${p.version} is vulnerable: ${idLabel}`,
              affected: `${p.ecosystem || 'package'}: ${p.name}@${p.version}`,
              description: (vuln.summary || vuln.details || 'Known vulnerability in a dependency.').slice(0, 500),
              reproduction: [`osv-scanner scan source --recursive ${dir}`, `# look for ${vuln.id} on ${p.name}@${p.version}`],
              evidence: { id: vuln.id, aliases: vuln.aliases || [], package: `${p.name}@${p.version}`, ecosystem: p.ecosystem },
              impact: `A known vulnerability (${idLabel}) affects a dependency in use. Exploitability depends on whether the vulnerable code path is reached.`,
              remediation: `Upgrade ${p.name} to a fixed version (see the advisory). If no fix exists, consider replacing the dependency or mitigating per the advisory.`,
              references: [`https://osv.dev/vulnerability/${vuln.id}`],
            }),
          );
        }
      }
    }
    return {
      findings,
      coverage: { components: cell('tested', `scanned ${pkgCount} package(s)`) },
      notes: [`sca-dependencies: ${findings.length} vulnerable dependency match(es) across ${pkgCount} packages`],
    };
  },
};
