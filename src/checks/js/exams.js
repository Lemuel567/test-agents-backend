// Quizzes and exams that count the points in the page. Whoever answers can read the right answers there, and send any result.
import { ancestor, calleeName, isFunction, keyName, propName, receiverOf, staticString, unwrap } from './ast.js';

const RIGHT = /^(?:is_?)?(?:correct|right)(?:_?(?:answers?|options?|choices?|index|ans|key|value|id))?$|^(?:answer|solution)(?:_?(?:key|index|idx))?$/i;
const RIGHT_NAME = /^(?:correct|right|actual)_?(?:answers?|options?|choices?|index|ans)$/i; // As a variable: correct_answer == answer
const SCORE = /^(?:(?:high|best|total|final|new|quiz|test|exam|user|obtained)_?)?(?:score|points|marks|percentage|percent)(?:_?earned)?$|^(?:marks_?obtained|score_?percent\w*|(?:total_?)?correct(?:_?(?:answers|count))?|correct_?count)$/i;
const COUNTS = /(?:\+\+|\+=)|\.length\b|\.reduce\(|\bset\w*(?:Score|Points|Marks|Correct|Result)\w*\(/;
const ADDS = /\bset\w*(?:Score|Points|Marks|Correct)\w*\(|\b\w*(?:score|points|marks|correct)\w*(?:\.\w+)?\s*(?:\+\+|\+=)/i;
const STAFF = /admin|teacher|instructor|lecturer|staff|manage|create|edit|new_?question|seed|import/i;
const SENDS = /^(?:post|put|patch|request)$/;
const SAVES = /^(?:addDoc|setDoc|updateDoc|insert|upsert|update|push|set|add)$/;
const FOR_SUPABASE = /^(?:insert|upsert|update)$/;
const PLACE = /^(?:collection|doc|ref|child)$/;

const RIGHT_ONES = 'In an app without a server of its own, a cloud function can do that: the page sends what somebody chose, and the function reads the right answers and stores the points. Close the right answers in the rules of the database, so that only the function can read them.';
const POINTS = 'Send only what somebody chose. Let a cloud function or your server compare it with the right answers and store the points. In the rules of the database, forbid everybody to write results themselves.';
const EXAMPLE = "export const handIn = onCall(async ({ auth, data }) => {\n  if (!auth) throw new HttpsError('unauthenticated', 'Log in first');\n  const questions = await getDocs(collection(db, 'questions'));\n  const score = questions.docs.filter((q) => q.data().correctAnswer === data.answers[q.id]).length;\n  await addDoc(collection(db, 'results'), { user: auth.uid, score });\n  return { score };\n});";

export function examRules({ src, hit, side, file, project, text, taint, facts }) {
  if (side === 'server' || file.isTest || !/\b(?:correct|right|answer|solution|score|points|marks|percent)/i.test(text)) return {};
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
  // onClick={() => choose(option === question.correct_answer)}, where choose() counts
  const isHandedOn = (node) => {
    const call = node.parent?.type === 'CallExpression' && node.parent.arguments.includes(node) ? unwrap(node.parent.callee) : null;
    const def = call?.type === 'Identifier' ? taint.findVariable(call)?.defs?.[0] : null;
    const fn = def?.type === 'FunctionName' ? def.node : def?.type === 'Variable' ? unwrap(def.node.init) : null;
    return Boolean(fn) && ADDS.test(src.getText(fn));
  };

  const valueOf = (node) => {
    const def = taint.findVariable(node)?.defs?.[0];
    return def?.type === 'Variable' && def.node.id.type === 'Identifier' ? unwrap(def.node.init) : null;
  };
  // What is handed over: an object, a variable that holds one, or JSON.stringify of one
  function given(node, depth = 0) {
    const n = unwrap(node);
    if (n?.type === 'ObjectExpression') return n;
    if (depth > 3 || !n) return null;
    if (n.type === 'ArrayExpression') return given(n.elements[0], depth + 1);
    if (n.type === 'CallExpression' && calleeName(n) === 'stringify') return given(n.arguments[0], depth + 1);
    return n.type === 'Identifier' ? given(valueOf(n), depth + 1) : null;
  }
  const scoreIn = (object) => object?.properties.find((p) => p.type === 'Property' && SCORE.test(keyName(p) ?? '') && unwrap(p.value).type !== 'Literal');

  // collection(db, 'results'), ref(db, `users/${id}/results`), or a variable that holds one of them
  const isPlace = (node) => {
    let n = unwrap(node);
    if (n?.type === 'Identifier') n = valueOf(n);
    return n?.type === 'CallExpression' && n.arguments.slice(1).some((a) => staticString(a) !== null || unwrap(a).type === 'TemplateLiteral');
  };
  // db.collection('results').doc(id), firebase.database().ref('scores')
  const isChainOfPlaces = (node) => {
    let n = unwrap(node);
    if (n?.type === 'Identifier') n = valueOf(n);
    for (let i = 0; n?.type === 'CallExpression' && i < 8; i++, n = receiverOf(n)) if (receiverOf(n) && PLACE.test(calleeName(n) ?? '') && n.arguments.some((a) => staticString(a) !== null || unwrap(a).type === 'TemplateLiteral')) return true;
    return false;
  };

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
    if (receiver && SAVES.test(name ?? '') && isChainOfPlaces(receiver)) {
      const score = scoreIn(given(node.arguments[0]));
      return score && { score, where: 'database' };
    }
    // addDoc(collection(db, 'results'), { … }). In a packed script, only the names of these functions are lost.
    if (!receiver && node.arguments.length >= 2 && isPlace(node.arguments[0]) && (SAVES.test(name ?? '') || file.isBuilt)) {
      const score = scoreIn(given(node.arguments[1]));
      return score && { score, where: 'database' };
    }
    return null;
  }

  return {
    BinaryExpression(node) {
      if (!/^===?$/.test(node.operator)) return;
      const sides = [unwrap(node.left), unwrap(node.right)];
      const right = sides.find((s) => (s?.type === 'MemberExpression' && RIGHT.test(propName(s) ?? '')) || (s?.type === 'Identifier' && RIGHT_NAME.test(s.name)));
      const other = sides.find((s) => s !== right);
      if (right && other && !/^(?:Literal|TemplateLiteral)$/.test(other.type) && !(other.type === 'Identifier' && other.name === 'undefined') && (isCounting(node) || isHandedOn(node))) compared.push({ node, name: right.type === 'Identifier' ? right.name : propName(right) });
    },
    CallExpression(node) {
      const found = savedBy(node);
      if (found) saved.push({ node, ...found });
    },
    'Program:exit'() {
      const isStaff = (node) => STAFF.test(file.path) || STAFF.test(outermost(node)?.id?.name ?? '');
      // Other files of the app may hold the other half: one compares the answers, and one saves the points.
      facts.exam = {
        compared: compared.filter((c) => !isStaff(c.node)).slice(0, 1).map((c) => ({ line: c.node.loc.start.line, name: c.name })),
        saved: saved.filter((s) => !isStaff(s.node)).slice(0, 1).map((s) => ({ line: s.node.loc.start.line, key: keyName(s.score), where: s.where })),
      };
      if (!compared.length || !saved.length) return;
      for (const { node, score, where } of saved) {
        const top = outermost(node);
        const mark = compared.find((c) => outermost(c.node) === top) ?? (file.isBuilt ? null : compared[0]);
        if (!mark || isStaff(node)) continue;
        if (where === 'server' && hasServer) continue; // The code of the server shows whether it believes them.
        tell((rule, about, ...more) => hit(rule, about === 'saved' ? node : mark.node, ...more), { key: keyName(score), where, name: mark.name });
        return;
      }
    },
  };
}

function tell(hit, { key, where, name }) {
  const isSure = where === 'database';
  hit('score-from-browser', 'saved', isSure ? 'likely' : 'potential', isSure ? `"${key}" goes from the page straight into the database` : `The page counts the points and sends "${key}". Look whether the server counts again`, undefined, isSure ? { fix: POINTS, example: EXAMPLE } : undefined);
  hit('right-answers-sent', 'compared', 'likely', `The page compares each answer with "${name}" by itself`, undefined, isSure ? { fix: RIGHT_ONES, example: EXAMPLE } : undefined);
}

// One file compares the answers, and another one saves the points. facts: file → what is known about it
export function tellSplitExams(facts, project, report) {
  const all = [...facts].filter(([, f]) => f.exam);
  if (all.some(([, f]) => f.exam.compared.length && f.exam.saved.length)) return; // It was told there.
  const hasServer = Boolean(project.endpoints?.length);
  const saved = all.find(([, f]) => f.exam.saved.some((s) => !(s.where === 'server' && hasServer)));
  const compared = all.find(([, f]) => f.exam.compared.length);
  if (!saved || !compared) return;
  const [to, from] = [saved[1].exam.saved[0], compared[1].exam.compared[0]];
  tell((rule, about, certainty, note, secrets, more) => {
    const [file, { line }] = about === 'saved' ? [saved[0], to] : [compared[0], from];
    report({ rule, file, line, certainty, note, ...more });
  }, { key: to.key, where: to.where, name: from.name });
}
