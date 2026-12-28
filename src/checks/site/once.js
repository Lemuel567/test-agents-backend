// The same header stands on every page. What is wrong with it is one flaw, not one for each page.
export function oncePerSite(report) {
  const all = new Map();
  return {
    report(hit) {
      const key = JSON.stringify([hit.rule, hit.group, hit.note, hit.element]);
      if (!all.has(key)) all.set(key, { hit, pages: new Set() });
      all.get(key).pages.add(hit.url);
    },
    finish() {
      for (const { hit, pages } of all.values()) report(pages.size > 1 ? { ...hit, note: `${hit.note ? `${hit.note}. ` : ''}It is on ${pages.size} pages` } : hit);
    },
  };
}
