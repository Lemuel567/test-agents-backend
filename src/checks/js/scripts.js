// Finds the scripts in a file. Scripts inside HTML or Vue files keep their line numbers.
import { closer } from '../text/reading.js';

const WHOLE = new Set(['javascript', 'typescript']);
const PARTS = new Set(['html', 'vue', 'svelte', 'template', 'php']);
const START = /<script\b(?![^<>]*\brunat\b)([^>]{0,2000})>/gi; // runat="server" is C#

// Whether a place in a PHP file is between <?php and ?>, so that a script there is only a text or a note.
const isInPhp = (text, at) => text.lastIndexOf('<?', at) > text.lastIndexOf('?>', at);
const isNote = (text, at) => /^\s*(?:\*|\/\/|\/\*|#)/.test(text.slice(text.lastIndexOf('\n', at) + 1, at + 1));

// A compressed library, pasted into the page
export const isPasted = (code) => code.length > 1500 && code.length / code.split('\n').length > 350;

// Whether a whole library or app is pasted into this page. Such a script wires everything itself.
export function hasPastedScript({ text }) {
  if (text.length <= 1500) return false;
  const next = closer(text, /<\/script>/gi);
  let after = 0;
  for (const m of text.matchAll(/<script\b([^>]{0,1000})>/gi)) {
    if (m.index < after) continue;
    const from = m.index + m[0].length;
    const end = next(from);
    if (!end) return false;
    after = end.stop;
    if (!/\bsrc\s*=|json|template/i.test(m[1]) && isPasted(text.slice(from, end.index))) return true;
  }
  return false;
}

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
  if (quick) return /<script\b[^>]{0,2000}>\s*[^\s<]/i.test(file.text);
  const scripts = [];
  const next = closer(file.text, /<\/script>/gi);
  let after = 0;
  for (const m of file.text.matchAll(START)) {
    const attributes = m[1];
    const from = m.index + m[0].length;
    const end = m.index >= after ? next(from) : null;
    if (!end) continue;
    after = end.stop;
    const code = file.text.slice(from, end.index);
    if (!code.trim() || /\bsrc\s*=/i.test(attributes)) continue;
    const isText = file.lang === 'php' && isInPhp(file.text, m.index);
    if (isText && isNote(file.text, m.index)) continue;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attributes)?.[1] ?? '';
    if (isPasted(code)) continue;
    if (type && !/^(module|text\/javascript|application\/javascript|text\/babel|text\/jsx|text\/typescript)$/i.test(type)) continue;
    const line = file.lineAt(from);
    // window.config = %CONFIG%; The server puts the value there before it sends the page.
    const filled = code.includes('%') ? code.replace(/([=(,:[]\s*)%([A-Z][A-Z\d_]*)%(?=\s*(?:[;,)\]}]|\n|$))/g, '$1"$2"') : code;
    scripts.push({
      code: '\n'.repeat(line - 1) + filled,
      typescript: /\blang\s*=\s*["']?tsx?/i.test(attributes),
      isModule: type === 'module' || file.lang === 'vue' || file.lang === 'svelte',
      isPart: true,
      isText,
    });
  }
  return scripts;
}
