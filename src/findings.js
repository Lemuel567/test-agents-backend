// Finding model, severity scale, and a CVSS v3.1 base-score calculator.
import { maskString, maskDeep } from './mask.js';

export const SEVERITY = ['info', 'low', 'medium', 'high', 'critical'];
export const CONFIDENCE = ['potential', 'likely', 'confirmed'];

export function severityRank(sev) {
  const i = SEVERITY.indexOf(String(sev).toLowerCase());
  return i === -1 ? 0 : i;
}

// Minimal, correct CVSS v3.1 base score from a vector string like
// "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N". Returns { score, severity } or null.
const CVSS_METRICS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  PR: { U: { N: 0.85, L: 0.62, H: 0.27 }, C: { N: 0.85, L: 0.68, H: 0.5 } },
  UI: { N: 0.85, R: 0.62 },
  C: { H: 0.56, L: 0.22, N: 0.0 },
  I: { H: 0.56, L: 0.22, N: 0.0 },
  A: { H: 0.56, L: 0.22, N: 0.0 },
};

function roundUp1(x) {
  return Math.ceil(x * 10) / 10;
}

export function cvssFromVector(vector) {
  if (!vector || typeof vector !== 'string') return null;
  const parts = Object.fromEntries(
    vector
      .replace(/^CVSS:3\.[01]\//, '')
      .split('/')
      .map((p) => p.split(':'))
      .filter((p) => p.length === 2),
  );
  const scope = parts.S; // U or C
  if (!scope || !['U', 'C'].includes(scope)) return null;
  const av = CVSS_METRICS.AV[parts.AV];
  const ac = CVSS_METRICS.AC[parts.AC];
  const pr = CVSS_METRICS.PR[scope]?.[parts.PR];
  const ui = CVSS_METRICS.UI[parts.UI];
  const c = CVSS_METRICS.C[parts.C];
  const i = CVSS_METRICS.I[parts.I];
  const a = CVSS_METRICS.A[parts.A];
  if ([av, ac, pr, ui, c, i, a].some((v) => v === undefined)) return null;

  const iss = 1 - (1 - c) * (1 - i) * (1 - a);
  const impact = scope === 'U' ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15);
  const exploitability = 8.22 * av * ac * pr * ui;
  let score;
  if (impact <= 0) {
    score = 0;
  } else if (scope === 'U') {
    score = roundUp1(Math.min(impact + exploitability, 10));
  } else {
    score = roundUp1(Math.min(1.08 * (impact + exploitability), 10));
  }
  return { score, severity: severityForScore(score) };
}

export function severityForScore(score) {
  if (score >= 9.0) return 'critical';
  if (score >= 7.0) return 'high';
  if (score >= 4.0) return 'medium';
  if (score > 0) return 'low';
  return 'info';
}

let _seq = 0;
// Build a normalized finding. All free-text evidence is masked here, centrally.
export function makeFinding(f) {
  _seq += 1;
  const cvss = f.cvssVector ? cvssFromVector(f.cvssVector) : null;
  const severity = (f.severity || cvss?.severity || 'info').toLowerCase();
  return {
    id: f.id || `SENTINEL-${String(_seq).padStart(3, '0')}`,
    title: maskString(f.title || 'Untitled finding'),
    severity,
    cvssVector: f.cvssVector || null,
    cvssScore: cvss?.score ?? null,
    confidence: (f.confidence || 'potential').toLowerCase(),
    category: f.category || 'Uncategorized',
    cwe: f.cwe || null,
    owasp: f.owasp || null,
    analyzer: f.analyzer || 'unknown',
    affected: maskString(f.affected || ''),
    description: maskString(f.description || ''),
    reproduction: Array.isArray(f.reproduction) ? f.reproduction.map(maskString) : [],
    evidence: maskDeep(f.evidence ?? null),
    impact: maskString(f.impact || ''),
    remediation: maskString(f.remediation || ''),
    references: Array.isArray(f.references) ? f.references : [],
  };
}

export function resetFindingSeq() {
  _seq = 0;
}
