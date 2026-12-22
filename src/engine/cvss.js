// CVSS v3.1 base score, following the formula and the Roundup function in the FIRST specification.
const METRICS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  PR: { U: { N: 0.85, L: 0.62, H: 0.27 }, C: { N: 0.85, L: 0.68, H: 0.5 } },
  UI: { N: 0.85, R: 0.62 },
  CIA: { H: 0.56, L: 0.22, N: 0 },
};

// The spec's Roundup works on integers so that floating point noise cannot push a score up by 0.1.
function roundUp(value) {
  const n = Math.round(value * 100000);
  return n % 10000 === 0 ? n / 100000 : (Math.floor(n / 10000) + 1) / 10;
}

export function severityForScore(score) {
  if (score >= 9) return 'critical';
  if (score >= 7) return 'high';
  if (score >= 4) return 'medium';
  if (score > 0) return 'low';
  return 'info';
}

export function cvssScore(vector) {
  if (typeof vector !== 'string' || !/^CVSS:3\.[01]\//.test(vector)) return null;
  const m = Object.fromEntries(vector.split('/').slice(1).map((part) => part.split(':')));
  const changed = m.S === 'C';
  if (!changed && m.S !== 'U') return null;
  const values = [
    METRICS.AV[m.AV], METRICS.AC[m.AC], METRICS.PR[m.S][m.PR], METRICS.UI[m.UI],
    METRICS.CIA[m.C], METRICS.CIA[m.I], METRICS.CIA[m.A],
  ];
  if (values.includes(undefined)) return null;
  const [av, ac, pr, ui, c, i, a] = values;
  const iss = 1 - (1 - c) * (1 - i) * (1 - a);
  const impact = changed ? 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 : 6.42 * iss;
  if (impact <= 0) return 0;
  const exploitability = 8.22 * av * ac * pr * ui;
  return roundUp(Math.min((changed ? 1.08 : 1) * (impact + exploitability), 10));
}
