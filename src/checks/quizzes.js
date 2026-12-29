// Questions of a quiz or an exam whose right answer is not among the choices.
import { shortened } from './unfinished/words.js';

const CHOICES = /^(?:options|choices|answers|possible_?answers|alternatives|answer_?options)$/i;
const RIGHT = /^(?:answer|correct|correct_?(?:answer|option|choice|index|answer_?index|option_?index)|right_?answer|answer_?index|solution)$/i;
const IS_RIGHT = ['isCorrect', 'is_correct', 'correct', 'isRight', 'right', 'isAnswer'];
const same = (text) => String(text).trim().toLowerCase().replace(/\s+/g, ' ');

/** values: Map of the names and values of one question. Returns what is wrong, or null. */
export function isWithout(values, countsFromZero = () => false) {
  const found = [...values].find(([name, v]) => CHOICES.test(name) && Array.isArray(v) && v.length > 1);
  if (!found) return null;
  const [, choices] = found;
  if (choices.every((c) => c && typeof c === 'object')) {
    const mark = IS_RIGHT.find((k) => choices.some((c) => typeof c[k] === 'boolean'));
    return mark && choices.every((c) => typeof c[mark] === 'boolean' && !c[mark]) ? `None of the ${choices.length} choices is marked as right` : null;
  }
  if (choices.some((c) => typeof c === 'object')) return null;
  const right = [...values].find(([name, v]) => name !== found[0] && RIGHT.test(name) && /^(?:string|number)$/.test(typeof v))?.[1];
  if (right === undefined || right === '') return null;
  if (typeof right === 'number' && !choices.includes(right)) {
    const last = countsFromZero() ? choices.length - 1 : choices.length;
    return right > last || right < 0 ? `The right answer is number ${right}, but there are only ${choices.length} choices${last < choices.length ? ', counted from 0' : ''}` : null;
  }
  const wanted = same(right);
  // "B", "b)", "2" or "option3" name the place of the answer.
  if (/^(?:option|choice|answer)?[ _-]?(?:[a-h]|\d{1,2})[).]?$/.test(wanted) || choices.some((c) => same(c) === wanted)) return null;
  if (choices.some((c) => same(c).replace(/^[a-h\d][).:]\s*/, '') === wanted.replace(/^[a-h\d][).:]\s*/, ''))) return null;
  // Several right answers in one text: "A pen, A cup"
  const parts = wanted.split(/\s*[,;|]\s*/);
  if (parts.length > 1 && parts.every((p) => choices.some((c) => same(c) === p))) return null;
  return `The right answer "${shortened(String(right), 40)}" is not among the choices`;
}

export const hasQuestions = (f) => /\.json$/i.test(f.path) && !f.isTest && !f.isExample && f.text.length <= 2_000_000 && /"(?:options|choices|answers|alternatives)"/i.test(f.text);

// Questions in JSON files: every object that looks like one
export function findQuestions(project, report) {
  for (const f of project.all) {
    if (!hasQuestions(f)) continue;
    let data;
    try { data = JSON.parse(f.text); } catch { continue; }
    let from = 0;
    let count = 0;
    const visit = (value, siblings, depth) => {
      if (!value || typeof value !== 'object' || depth > 12 || count > 20) return;
      if (Array.isArray(value)) return void value.forEach((v) => visit(v, value, depth + 1));
      const names = new Map(Object.entries(value));
      const wrong = isWithout(names, () => siblings.some((s) => s && typeof s === 'object' && Object.entries(s).some(([k, v]) => RIGHT.test(k) && v === 0)));
      if (wrong) {
        // The question is found again by its text, so that the report can show the line.
        const text = Object.values(value).find((v) => typeof v === 'string' && v.length > 8);
        const at = text ? f.text.indexOf(JSON.stringify(text), from) : -1;
        if (at >= 0) from = at + 1;
        count++;
        report({ rule: 'answer-not-in-options', file: f.path, line: at >= 0 ? f.lineAt(at) : 1, certainty: 'confirmed', note: wrong });
      }
      for (const v of Object.values(value)) visit(v, [value], depth + 1);
    };
    visit(data, [], 0);
  }
}
