// Reads the XML settings files of phone apps.
const blank = (text) => text.replace(/[^\n]/g, ' ');

// Every element: { name, attributes, index, inside }. Comments are left out.
export function elementsOf(text) {
  const clean = text.replace(/<!--[\s\S]*?-->/g, blank);
  const out = [];
  const open = [];
  for (const m of clean.matchAll(/<(\/?)([A-Za-z][\w.:-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    if (m[1]) {
      const at = open.findLastIndex((e) => e.name === m[2]);
      if (at < 0) continue;
      open[at].inside = clean.slice(open[at].from, m.index);
      open.length = at;
      continue;
    }
    const attributes = Object.fromEntries([...m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [a[1], a[2] ?? a[3]]));
    const element = { name: m[2], attributes, index: m.index, from: m.index + m[0].length, inside: '' };
    out.push(element);
    if (!m[4]) open.push(element);
  }
  return out;
}
