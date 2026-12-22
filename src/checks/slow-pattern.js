// Finds patterns (regular expressions) that take forever on some text: a repeat inside a repeat, with nothing in between.
import { RegExpParser } from '@eslint-community/regexpp';

const parser = new RegExpParser({ ecmaVersion: 2025 });
const isMany = (e) => e.type === 'Quantifier' && e.max >= 20;
const isGroup = (e) => e.type === 'Group' || e.type === 'CapturingGroup';
const isOneCharacter = (e) => e.type === 'Character' || e.type === 'CharacterSet' || e.type === 'CharacterClass';

// Whether an element can match nothing at all, so that it does not separate what is around it.
function canBeEmpty(e) {
  if (e.type === 'Quantifier') return e.min === 0 || canBeEmpty(e.element);
  if (isGroup(e)) return e.alternatives.some((a) => a.elements.every(canBeEmpty));
  return e.type === 'Assertion';
}

// Tests whether one character fits an element that stands for a single character, or null when it is more complicated.
function characterTest(e) {
  let n = e;
  while (n.type === 'Quantifier' || (isGroup(n) && n.alternatives.length === 1 && n.alternatives[0].elements.length === 1)) n = n.type === 'Quantifier' ? n.element : n.alternatives[0].elements[0];
  return isOneCharacter(n) ? new RegExp(`^(?:${n.raw})$`) : null;
}

function overlap(a, b) {
  const [x, y] = [characterTest(a), characterTest(b)];
  if (!x || !y) return false;
  for (let c = 9; c < 127; c++) if (x.test(String.fromCharCode(c)) && y.test(String.fromCharCode(c))) return true;
  return false;
}

// (a+)+ and (\w+\s?)* can split the same text in countless ways. (\w+\s)* cannot, because every part ends with a space.
function hasLooseRepeat(alternative) {
  return alternative.elements.some((e, i) => {
    const inside = e.type === 'Quantifier' ? isMany(e) : isGroup(e) && e.alternatives.some(hasLooseRepeat);
    return inside && alternative.elements.every((other, k) => k === i || canBeEmpty(other) || overlap(e, other));
  });
}

// (\w|\d)* has two ways to read every digit.
function hasTwins(group) {
  const single = group.alternatives.filter((a) => a.elements.length === 1 && isOneCharacter(a.elements[0]));
  if (single.length < 2) return false;
  const tests = single.map((a) => new RegExp(`^(?:${a.raw})$`));
  for (let c = 9; c < 127; c++) if (tests.filter((t) => t.test(String.fromCharCode(c))).length > 1) return true;
  return false;
}

// Something after the repeat has to match too. Only then does the engine go back and try the other ways.
function canFailAfter(node) {
  for (let child = node, n = node.parent; n; child = n, n = n.parent) {
    if (n.type !== 'Alternative') continue;
    const after = n.elements.slice(n.elements.indexOf(child) + 1);
    if (after.some((e) => (e.type === 'Assertion' ? e.kind !== 'start' : !canBeEmpty(e)))) return true;
  }
  return false;
}

// The slow part of a pattern as text, or null.
export function slowPart(pattern, flags = '') {
  if (pattern.length > 2000 || !/[+*}]/.test(pattern)) return null;
  let found = null;
  const visit = (node) => {
    if (found) return;
    if (isMany(node) && isGroup(node.element) && (node.element.alternatives.some(hasLooseRepeat) || hasTwins(node.element)) && canFailAfter(node)) {
      found = node.raw;
      return;
    }
    for (const child of [...(node.alternatives ?? []), ...(node.type === 'Alternative' ? node.elements : []), ...(node.element ? [node.element] : [])]) visit(child);
  };
  try {
    visit(parser.parsePattern(pattern, 0, pattern.length, { unicode: flags.includes('u'), unicodeSets: flags.includes('v') }));
  } catch {
    return null; // Not a valid pattern in JavaScript.
  }
  return found;
}
