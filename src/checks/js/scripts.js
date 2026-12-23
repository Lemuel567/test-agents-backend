// Finds the scripts in a file. Scripts inside HTML or Vue files keep their line numbers.
const WHOLE = new Set(['javascript', 'typescript']);
const PARTS = new Set(['html', 'vue', 'svelte', 'template', 'php']);
const BLOCK = /<script\b(?![^<>]*\brunat\b)([^>]*)>([\s\S]*?)<\/script>/gi; // runat="server" is C#

export function scriptsIn(file, { quick = false } = {}) {
  if (WHOLE.has(file.lang)) {
    if (/\.d\.[mc]?ts$/.test(file.path)) return quick ? false : [];
    return quick ? true : [{ code: file.text.replace(/^#!/, '//'), typescript: file.lang === 'typescript' }];
  }
  if (file.lang === 'astro') {
    const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(file.text);
    if (quick) return Boolean(m);
    return m ? [{ code: `\n${m[1]}`, typescript: true, isModule: true, isPart: true }] : [];
  }
  if (!PARTS.has(file.lang)) return quick ? false : [];
  if (quick) return /<script\b[^>]*>\s*[^\s<]/i.test(file.text);
  const scripts = [];
  for (const m of file.text.matchAll(BLOCK)) {
    const attributes = m[1];
    if (!m[2].trim() || /\bsrc\s*=/i.test(attributes)) continue;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attributes)?.[1] ?? '';
    if (m[2].length > 1500 && m[2].length / m[2].split('\n').length > 350) continue; // A compressed library, pasted into the page.
    if (type && !/^(module|text\/javascript|application\/javascript|text\/babel|text\/jsx|text\/typescript)$/i.test(type)) continue;
    const start = m.index + m[0].indexOf('>') + 1;
    const line = file.lineAt(start);
    scripts.push({
      code: '\n'.repeat(line - 1) + m[2],
      typescript: /\blang\s*=\s*["']?tsx?/i.test(attributes),
      isModule: type === 'module' || file.lang === 'vue' || file.lang === 'svelte',
      isPart: true,
    });
  }
  return scripts;
}
