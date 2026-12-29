// Quizzes and exams that count the points in the page. Whoever answers can read the right answers there, and send any result.
import { ancestor, calleeName, isFunction, keyName, propName, receiverOf, staticString, unwrap } from './ast.js';

const RIGHT = /^(?:is_?)?(?:correct|right)(?:_?(?:answers?|options?|choices?|index|ans|key|value|id))?$|^(?:answer|solution)(?:_?(?:key|index|idx))?$/i;
const SCORE = /^(?:(?:high|best|total|final|new|quiz|test|exam|user|obtained)_?)?(?:score|points|marks|percentage|percent)$|^(?:marks_?obtained|score_?percent\w*|(?:total_?)?correct(?:_?(?:answers|count))?|correct_?count)$/i;
const COUNTS = /(?:\+\+|\+=)|\.length\b|\.reduce\(|\bset\w*(?:Score|Points|Marks|Correct|Result)\w*\(/;
const STAFF = /admin|teacher|instructor|lecturer|staff|manage|create|edit|new_?question|seed|import/i;
const SENDS = /^(?:post|put|patch|request)$/;
const SAVES = /^(?:addDoc|setDoc|updateDoc|insert|upsert|update|push|set|add)$/;
const FOR_SUPABASE = /^(?:insert|upsert|update)$/;

const RIGHT_ONES = 'In an app without a server of its own, a cloud function can do that: the page sends what somebody chose, and the function reads the right answers and stores the points. Close the right answers in the rules of the database, so that only the function can read them.';
const POINTS = 'Send only what somebody chose. Let a cloud function or your server compare it with the right answers and store the points. In the rules of the database, forbid everybody to write results themselves.';
const EXAMPLE = "export const handIn = onCall(async ({ auth, data }) => {\n  if (!auth) throw new HttpsError('unauthenticated', 'Log in first');\n  const questions = await getDocs(collection(db, 'questions'));\n  const score = questions.docs.filter((q) => q.data().correctAnswer === data.answers[q.id]).length;\n  await addDoc(collection(db, 'results'), { user: auth.uid, score });\n  return { score };\n});";

export function examRules({ src, hit, side, file, project, text, taint }) {
  if (side === 'server' || file.isTest || !/\b(?:correct|right|answer|solution)/i.test(text)) return {};
  const compared = []; // answers[q.id] === q.correctAnswer
  const saved = []; // addDoc(collection(db, 'results'), { score })
  const hasServer = Boolean(project.endpoints?.length);

  const outermost = (node) => {
    let top = null;
    for (let n = node.parent; n; n = n.parent) if (isFunction(n)) top = n;
    return top;
  };
  // The right answer is asked for, and the points go up.
  const isCounting = (node) => {
    const fn = ancestor(node, isFunction);
    if (!fn) return false;
    const step = ancestor(node, (n) => isFunction(n) && n.body.type === 'BlockStatement') ?? fn;
    return COUNTS.test(src.getText(step)) || COUNTS.test(src.getText(fn.parent?.parent ?? fn));
  };

  // What is handed over: an object, a variable that holds one, or JSON.stringify of one
  function given(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type === 'ObjectExpression') return n;
    if (depth > 3 || !n) return null;
    if (n.type === 'ArrayExpression') return given(n.elements[0], depth + 1);
    if (n.type === 'CallExpression' && calleeName(n) === 'stringify') return given(n.arguments[0], depth + 1);
    if (n.type !== 'Identifier') return null;
    const def = taint.findVariable(n)?.defs?.[0];
    return def?.type === 'Variable' && def.node.id.type === 'Identifier' ? given(def.node.init, depth + 1) : null;
  }
  const scoreIn = (object) => object?.properties.find((p) => p.type === 'Property' && SCORE.test(keyName(p) ?? '') && unwrap(p.value).type !== 'Literal');

  function savedBy(node) {
    const name = calleeName(node);
    if (name === 'fetch') {
      const options = given(node.arguments[1]);
      const body = options?.properties.find((p) => keyName(p) === 'body');
      const score = scoreIn(given(body?.value));
      return score && { score, where: 'server' };
    }
    const receiver = receiverOf(node);
    if (receiver && SENDS.test(name ?? '')) {
      const score = node.arguments.slice(1).map((a) => scoreIn(given(a))).find(Boolean);
      return score && { score, where: 'server' };
    }
    if (receiver && FOR_SUPABASE.test(name ?? '') && calleeName(unwrap(receiver)) === 'from') {
      const score = scoreIn(given(node.arguments[0]));
      return score && { score, where: 'database' };
    }
    // addDoc(collection(db, 'results'), { … }). In a packed script, only the names of these functions are lost.
    const place = unwrap(node.arguments[0]);
    if (!receiver && node.arguments.length >= 2 && place?.type === 'CallExpression' && place.arguments.slice(1).some((a) => staticString(a) !== null) && (SAVES.test(name ?? '') || file.isBuilt)) {
      const score = scoreIn(given(node.arguments[1]));
      return score && { score, where: 'database' };
    }
    return null;
  }

  return {
    BinaryExpression(node) {
      if (!/^===?$/.test(node.operator)) return;
      const sides = [unwrap(node.left), unwrap(node.right)];
      const right = sides.find((s) => s?.type === 'MemberExpression' && RIGHT.test(propName(s) ?? ''));
      const other = sides.find((s) => s !== right);
      if (right && other && !/^(?:Literal|TemplateLiteral)$/.test(other.type) && isCounting(node)) compared.push({ node, name: propName(right) });
    },
    CallExpression(node) {
      const found = savedBy(node);
      if (found) saved.push({ node, ...found });
    },
    'Program:exit'() {
      if (!compared.length || !saved.length) return;
      for (const { node, score, where } of saved) {
        const top = outermost(node);
        const mark = compared.find((c) => outermost(c.node) === top) ?? (file.isBuilt ? null : compared[0]);
        if (!mark || STAFF.test(file.path) || STAFF.test(top?.id?.name ?? '')) continue;
        if (where === 'server' && hasServer) continue; // The code of the server shows whether it believes them.
        const isSure = where === 'database';
        hit('score-from-browser', node, isSure ? 'likely' : 'potential', isSure ? `"${keyName(score)}" goes from the page straight into the database` : `The page counts the points and sends "${keyName(score)}". Look whether the server counts again`, undefined, isSure ? { fix: POINTS, example: EXAMPLE } : undefined);
        hit('right-answers-sent', mark.node, 'likely', `The page compares each answer with "${mark.name}" by itself`, undefined, isSure ? { fix: RIGHT_ONES, example: EXAMPLE } : undefined);
        return;
      }
    },
  };
}
