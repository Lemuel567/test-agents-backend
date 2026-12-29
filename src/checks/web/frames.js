// Templates of Django, Jinja and Twig: commands that are written wrong, and parts that the frame of the page does not take over.
import { replaceParts, withoutNotes, withoutPageNotes } from '../text/reading.js';
import { shortened } from '../unfinished/words.js';

const IN = String.raw`\{%[-+]?\s*`;
const blank = (m) => m.replace(/[^\n]/g, ' ');
// Everything that a template works through: also what stands in <!-- -->, but no notes of its own.
const worked = (text) => ['verbatim', 'raw'].reduce((t, word) => replaceParts(t, new RegExp(`${IN}${word}\\b`, 'g'), new RegExp(`\\bend${word}\\s*[-+]?%\\}`, 'g'), blank), withoutNotes(text));
const WORDS = '(?:static|url|include|extends|load|block|endblock|if|elif|else|endif|for|endfor|csrf_token|with|endwith)';
const PAIRS = ['block', 'if', 'for', 'with'];

export const isPythonTemplate = (file, project) => /\{%/.test(file.text) && /^(?:html|template)$/.test(file.lang) && project.files.some((f) => f.lang === 'python');

export function examineTemplate(file, project, hit) {
  const text = worked(file.text);
  const at = (index) => file.lineAt(index);
  const isDjango = project.files.some((f) => /(^|\/)(?:manage|settings)\.py$/.test(f.path)) || /\bfrom django\b/.test(project.codeText);
  // { url } in a script belongs to JavaScript.
  const page = ['script', 'style'].reduce((t, tag) => replaceParts(t, new RegExp(`(?<=<${tag}\\b[^>]{0,2000}>)`, 'gi'), new RegExp(`</${tag}>`, 'gi'), blank), withoutPageNotes(text));

  // { static 'js/main.js' }, {{ url 'cart' }}
  const single = new RegExp(String.raw`(?<![{$%#])\{\s*(${WORDS})\b(?=\s+["'\w]|\s*\})[^{}%\n]*\}(?!\})`).exec(page);
  if (single) hit('template-mistake', at(single.index), 'confirmed', `"${shortened(single[0], 60)}" needs {% and %}`);
  const asValue = isDjango ? new RegExp(String.raw`\{\{-?\s*(?:static|url|include|extends|load|block)\s+["'\w][^{}]*\}\}`).exec(text) : null;
  if (asValue) hit('template-mistake', at(asValue.index), 'confirmed', `"${shortened(asValue[0], 60)}" is a command, so it needs {% and %}`);
  const mixed = /\{\{[^{}%\n]*%\}|\{%[^{}%\n]*\}\}/.exec(page);
  if (mixed) hit('template-mistake', at(mixed.index), 'confirmed', `"${shortened(mixed[0], 60)}" begins with one sign and ends with the other`);

  // {% static %} without {% load static %}
  if (isDjango) {
    const use = new RegExp(`${IN}static\\s`).exec(text);
    const isLoaded = new RegExp(`${IN}load\\s[^%]*\\b(?:static|staticfiles|admin_static|compress|cache)\\b`).test(text) || project.ask('loads static everywhere', (code) => /["']builtins["'][^\]]*static/.test(code));
    if (use && !isLoaded) hit('template-mistake', at(use.index), 'confirmed', '{% load static %} is missing in this file, so Django stops with an error');
  }

  // {% if … %} without {% endif %}
  const open = [];
  for (const m of text.matchAll(new RegExp(String.raw`${IN}(end)?(${PAIRS.join('|')})\b([^%]*(?:%(?!\})[^%]*)*)%\}`, 'g'))) {
    if (!m[1]) open.push({ word: m[2], index: m.index, about: m[3].trim() });
    else if (open.at(-1)?.word === m[2]) open.pop();
    else {
      const last = open.at(-1);
      hit('template-mistake', at(m.index), 'confirmed', last ? `{% end${m[2]} %} stands here, but {% ${last.word} ${shortened(last.about, 30)} %} from line ${at(last.index)} is still open` : `{% end${m[2]} %} closes something that was never opened`);
      return;
    }
  }
  if (open.length) hit('template-mistake', at(open[0].index), 'confirmed', `{% ${open[0].word} ${shortened(open[0].about, 30)} %} is never closed with {% end${open[0].word} %}`);
}

// The blocks of a template: [{ name, from, to, level }]
function blocksIn(text) {
  const out = [];
  const open = [];
  for (const m of text.matchAll(new RegExp(String.raw`${IN}(?:block\s+([\w.-]+)[^%]*|(endblock)\b[^%]*)%\}`, 'g'))) {
    if (m[1]) {
      open.push({ name: m[1], from: m.index, level: open.length });
    } else if (open.length) out.push({ ...open.pop(), to: m.index + m[0].length });
  }
  return out;
}

export function findNeverShown(project, report) {
  const pages = project.files.filter((f) => isPythonTemplate(f, project) && !f.isTest && !f.isExample);
  if (!pages.length) return;
  const known = new Map(pages.map((f) => [f, worked(f.text)]));
  const parentOf = (file) => {
    const name = new RegExp(String.raw`^\s*${IN}extends\s+(?:["']([^"'\n]+)["']|\w)`).exec(known.get(file));
    if (!name) return null; // Stands for itself
    const found = name[1] ? pages.filter((f) => f !== file && (f.path === name[1] || f.path.endsWith(`/${name[1]}`))) : [];
    return found.length === 1 ? found[0] : undefined; // undefined: nobody knows
  };
  for (const file of pages) {
    const text = withoutPageNotes(known.get(file));
    const parent = parentOf(file);
    if (parent === null) continue;
    const blocks = blocksIn(text);
    if (!blocks.length) continue;

    // Outside of all blocks
    let rest = text;
    for (const b of blocks.filter((x) => x.level === 0)) rest = rest.slice(0, b.from) + blank(rest.slice(b.from, b.to)) + rest.slice(b.to);
    rest = replaceParts(rest, new RegExp(`${IN}macro\\b`, 'g'), /\bendmacro\s*[-+]?%\}/g, blank).replace(/\{%[^%]*%\}|\{\{[^{}]*\}\}/g, blank);
    // The frame of a page around the blocks does no harm. Its title, its scripts and its words are lost.
    const lost = /<(script|style|link|title)\b|<(?:h[1-6]|p|div|form|section|main|table|img|a|button|nav|ul)\b/i.exec(rest);
    if (lost) {
      const what = lost[1]?.toLowerCase() === 'title' ? `The title "${shortened(/<title[^>]*>([^<]*)/i.exec(rest)?.[1].trim() ?? '', 40)}"` : `<${/\w+/.exec(lost[0])[0]}>`;
      report({ rule: 'never-shown', file: file.path, line: file.lineAt(lost.index), certainty: 'confirmed', note: `${what} stands outside of every {% block %}` });
      continue;
    }

    // A block that the frame does not have
    const names = new Set();
    let up = parent;
    for (let i = 0; up && i < 8; i++) {
      if (new RegExp(String.raw`${IN}(?:include|import|from)\b`).test(known.get(up)) && !blocksIn(known.get(up)).length) up = undefined;
      else {
        for (const b of blocksIn(known.get(up))) names.add(b.name);
        up = parentOf(up);
      }
    }
    if (up !== null || !names.size) continue; // The whole way up has to be known.
    const inside = blocks.filter((b) => b.level === 0 && !names.has(b.name) && text.slice(b.from, b.to).replace(/\{%[^%]*%\}/g, '').trim());
    if (inside.length) report({ rule: 'never-shown', file: file.path, line: file.lineAt(inside[0].from), certainty: 'confirmed', note: `"${parent.path.split('/').at(-1)}" has no block with the name "${inside[0].name}". It has ${[...names].slice(0, 4).map((n) => `"${n}"`).join(', ')}` });
  }
}
