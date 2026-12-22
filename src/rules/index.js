import security from './security.js';
import reliability from './reliability.js';
import experience from './experience.js';
import upkeep from './upkeep.js';
import site from './site.js';

export const RULES = { ...security, ...reliability, ...experience, ...upkeep, ...site };

// OWASP Top 10 (2021) category for each weakness type used above.
const OWASP = {
  'A01:2021 Broken Access Control': [22, 200, 201, 352, 538, 601, 639, 668, 862, 942],
  'A02:2021 Cryptographic Failures': [295, 298, 319, 321, 328, 338, 916],
  'A03:2021 Injection': [20, 78, 79, 89, 94, 95, 98, 943, 1333, 1336],
  'A04:2021 Insecure Design': [209, 256, 312, 434, 522, 598, 915, 922, 1021],
  'A05:2021 Security Misconfiguration': [250, 489, 611, 693, 1004, 1188],
  'A06:2021 Vulnerable and Outdated Components': [1104, 1357, 1395],
  'A07:2021 Identification and Authentication Failures': [306, 307, 346, 347, 521, 613, 698, 798],
  'A08:2021 Software and Data Integrity Failures': [353, 502, 829],
  'A09:2021 Security Logging and Monitoring Failures': [532],
  'A10:2021 Server-Side Request Forgery': [918],
};
const byCwe = new Map(Object.entries(OWASP).flatMap(([name, ids]) => ids.map((id) => [`CWE-${id}`, name])));

export function owaspFor(cwe) {
  return byCwe.get(cwe) ?? null;
}
