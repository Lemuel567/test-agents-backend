// What the parts of the package lookup have in common.
export const ORDER = ['info', 'low', 'medium', 'high', 'critical'];
export const WORDS = { moderate: 'medium', medium: 'medium', low: 'low', high: 'high', critical: 'critical', none: 'info', info: 'info' };
// Text from outside is shown as plain words only, and never long.
export const plain = (text, max = 160) => {
  const one = String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};
export const link = (url) => (/^https:\/\/(github\.com|osv\.dev|nvd\.nist\.gov)\//.test(url ?? '') ? url : null);
export const firstSentence = (text) => String(text ?? '').replace(/^#+.*$/gm, '').trim().split(/(?<=[.!?])\s/)[0];
// Packages that were made to do harm have a list of their own in the public databases.
export const isHarmful = (title, cwe = []) => [cwe].flat().includes('CWE-506') || /^(?:embedded )?(?:malware|malicious (?:code|package))\b/i.test(title ?? '');
