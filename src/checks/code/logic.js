// Mistakes in the logic of Kotlin, C#, Go and Ruby code, and of comparisons in every language.
import { brief, textsIn } from '../text/reading.js';
import { cleanText, codeOf, startOf, statementsOf } from './text.js';

const LEAVES = /^(?:return|throw|raise|break|continue|next|redo)$/;
// These can follow a return: they begin another branch.
const GOES_ON = /^(?:case|default|else|elsif|elif|when|rescue|ensure|end|in|finally|catch|while|@|\})$/;

// Statements that stand behind a return in the same block. Java does not even compile with them.
export function checkUnreachable(app, fn, hit) {
  const { info } = fn;
  if (fn.isRest || !/^(?:kotlin|csharp|go|ruby)$/.test(info.lang)) return;
  const list = statementsOf(fn).filter((s) => s?.items?.length);
  for (let i = 0; i < list.length - 1; i++) {
    const s = list[i];
    if (!LEAVES.test(s.items[0].v) || s.items[0].t !== 'id') continue;
    // return if user.nil?, raise "…" unless ok
    if (info.lang === 'ruby' && s.items.some((w, k) => k && w.t === 'id' && /^(?:if|unless|and|or|rescue)$/.test(w.v))) continue;
    const next = list.slice(i + 1).find((x) => x.level <= s.level);
    if (!next || next.level !== s.level || next.inside !== s.inside) continue;
    const first = next.items[0];
    if (GOES_ON.test(first.v) || first.t === 'label' || next.items[1]?.v === ':') continue;
    if (isFunction(next, info.lang)) continue;
    const between = cleanText(info).slice(s.end, first.s);
    // #if DEBUG … #else, and code that ends with the line of an open expression.
    if (/^[ \t]*#[ \t]*(?:if|else|elif|endif)/m.test(info.text.slice(s.start, first.s)) || !/[\n;]/.test(info.text.slice(s.items[0].s, first.s)) || /(?:[-+*/=,(.?&|]|\b(?:else|and|or|in|is|as))\s*$/.test(info.text.slice(s.items[0].s, s.end).trimEnd()) || /[^\s;})\]]/.test(between)) continue;
    hit('unreachable-code', info.file.lineAt(first.s), 'confirmed', `It comes after "${brief(info.text.slice(s.items[0].s, s.end).replace(/[;\s]+$/, ''), 30)}"`);
    break;
  }
}

// A function inside a function may stand behind the return in C#, and a class or a helper in Kotlin and Ruby.
const isFunction = (s, lang) => s.items.some((w) => /^(?:fun|def|class|struct|enum|interface|record|private|protected|public|static|func|type)$/.test(w.v) && w.t === 'id') || (lang === 'csharp' && s.items[0].t === 'id' && s.items.some((w, k) => k > 1 && w.t === 'group' && w.v === '(' && s.items[k - 1].t === 'id' && s.items[k - 2]?.v !== '.' && (s.items[k + 1]?.t === 'block' || s.items[k + 1]?.v === '=>')));

export function checkComparisons(app, fn, hit) {
  const text = codeOf(fn);
  const start = fn.isRest ? null : startOf(fn);
  if (start === null || !text) return;
  for (const m of sameSides(text, fn.info.lang)) hit('broken-logic', fn.info.file.lineAt(start + m.index), 'confirmed', m.note);
}

// a == a, x.id && x.id, and if (a = 5): { index, note }. `text` has no comments.
export function sameSides(text, lang) {
  const out = [];
  if (!/==|&&|\|\||\bif\b/.test(text)) return out;
  const spans = textsIn(text, ['"', "'", '`'], { oneLine: true });
  const isText = (index) => spans.some((t) => index > t.index && index < t.end);
  // Both sides have to be whole: not the end of i + a == a, and not the start of a == a.b.
  for (const m of text.matchAll(/(?:^|[(,;{!?:\n]|&&|\|\||\breturn\b|\bif\b|\bunless\b|\bwhile\b|(?<![=!<>])=(?!=))[ \t]*((?:\$|@{1,2})?[A-Za-z_]\w*(?:(?:\.|->|::)\w+){0,4})[ \t]*(===?|<=|>=|&&|\|\|)[ \t]*(\1)[ \t]*(?=$|[),;{}?\n]|&&|\|\||:(?!:)|\bthen\b|\band\b|\bor\b)/g)) {
    const index = m.index + m[0].indexOf(m[1]);
    if (isText(index) || /^(?:true|false|null|nil|None|self|this)$/.test(m[1])) continue;
    out.push({ index, note: `Both sides of ${m[2]} are the same: ${brief(m[1], 40)}` });
  }
  if (/^(?:php|c|java|csharp|ruby)$/.test(lang)) for (const m of text.matchAll(/\b(?:if|elseif|elsif)\s*\(\s*(\$?[A-Za-z_]\w*(?:(?:\.|->)\w+){0,3})\s*=\s*(\d+|true|false|null|nil|NULL|"[^"\n]{0,60}"|'[^'\n]{0,60}')\s*\)/g)) {
    if (!isText(m.index)) out.push({ index: m.index, note: `One = sets ${brief(m[1], 40)} to ${brief(m[2], 20)}. Use == to compare` });
  }
  return out;
}
