import ai from './ai.js';
import byAi from './by-ai.js';
import cloud from './cloud.js';
import phone from './phone.js';
import security from './security.js';
import decisions from './decisions.js';
import completeness from './completeness.js';
import reliability from './reliability.js';
import slips from './slips.js';
import experience from './experience.js';
import everyday from './everyday.js';
import upkeep from './upkeep.js';
import site from './site.js';

export const RULES = { ...security, ...decisions, ...cloud, ...phone, ...ai, ...completeness, ...reliability, ...slips, ...everyday, ...experience, ...upkeep, ...site, ...byAi };

// OWASP Top 10:2025 category for each weakness type used above, from the lists in its official text.
// Not on those lists, and placed with their closest relatives: 134, 184, 204, 208, 250, 697, 698, 770, 943, 1188, 1236, 1284, 1321, 1336, 1385 and 1427.
const OWASP = {
  'A01:2025 Broken Access Control': [22, 200, 201, 283, 352, 359, 538, 540, 548, 552, 601, 639, 668, 698, 749, 862, 918, 922],
  'A02:2025 Security Misconfiguration': [250, 489, 611, 614, 942, 1004, 1188],
  'A03:2025 Software Supply Chain Failures': [1104, 1357, 1395],
  'A04:2025 Cryptographic Failures': [319, 321, 326, 327, 328, 334, 338, 347, 760, 780, 916],
  'A05:2025 Injection': [20, 78, 79, 80, 89, 90, 93, 94, 95, 98, 116, 134, 184, 643, 943, 1236, 1336, 1427],
  'A06:2025 Insecure Design': [256, 269, 311, 312, 362, 434, 444, 472, 501, 522, 525, 598, 602, 693, 770, 799, 1021, 1284],
  'A07:2025 Authentication Failures': [204, 208, 287, 290, 295, 298, 302, 306, 307, 346, 384, 521, 613, 620, 640, 697, 798, 1385, 1391, 1392],
  'A08:2025 Software or Data Integrity Failures': [345, 353, 502, 506, 565, 829, 915, 926, 1321],
  'A09:2025 Security Logging and Alerting Failures': [532],
  'A10:2025 Mishandling of Exceptional Conditions': [209, 636],
  'X03:2025 Memory Management Failures': [120], // From the page "Next steps", which names three more after the ten.
};
const byCwe = new Map(Object.entries(OWASP).flatMap(([name, ids]) => ids.map((id) => [`CWE-${id}`, name])));

export function owaspFor(cwe) {
  return byCwe.get(cwe) ?? null;
}
