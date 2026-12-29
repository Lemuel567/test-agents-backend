// Quizzes and exams whose page knows the right answers and counts the points itself. There is no server of their own that could count again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import js from '../src/checks/js/index.js';
import { readable } from '../src/engine/readable/index.js';
import { Project } from '../src/engine/project.js';
import { cases, line } from './pairs.js';

const pkg = { react: '19.0.0', 'react-dom': '19.0.0', firebase: '12.0.0', '@supabase/supabase-js': '2.50.0', axios: '1.7.0' };
const firebase = { 'src/firebase.js': "import { initializeApp } from 'firebase/app';\nimport { getAuth } from 'firebase/auth';\nimport { getFirestore } from 'firebase/firestore';\nconst app = initializeApp({ projectId: 'school' });\nexport const db = getFirestore(app);\nexport const auth = getAuth(app);\n" };
const load = "  useEffect(() => { getDocs(collection(db, 'questions')).then((s) => setQuestions(s.docs.map((d) => ({ id: d.id, ...d.data() })))); }, []);";
const show = "  return <form onSubmit={submit}>{questions.map((q) => <fieldset key={q.id}><legend>{q.text}</legend>{q.options.map((o) => <label key={o}><input type=\"radio\" name={q.id} onChange={() => setAnswers({ ...answers, [q.id]: o })} />{o}</label>)}</fieldset>)}<button>Hand in</button></form>;";
const quiz = (submit, { loads = load, imports = "import { addDoc, collection, doc, getDocs, setDoc } from 'firebase/firestore';\nimport { auth, db } from './firebase';" } = {}) => ({
  ...firebase,
  'src/Quiz.jsx': line("import { useEffect, useState } from 'react';", imports, 'export default function Quiz({ user }) {', '  const [questions, setQuestions] = useState([]);', '  const [answers, setAnswers] = useState({});', '  const [score, setScore] = useState(0);', loads,
    '  const submit = async (e) => {', '    e.preventDefault();', submit, '  };', show, '}'),
});
const count = '    let points = 0;\n    questions.forEach((q) => { if (answers[q.id] === q.correctAnswer) points++; });\n';
const supabase = { loads: "  useEffect(() => { supabase.from('questions').select('*').then(({ data }) => setQuestions(data)); }, []);", imports: "import { createClient } from '@supabase/supabase-js';\nconst supabase = createClient('https://a.supabase.co', import.meta.env.VITE_KEY);" };
const axios = { loads: "  useEffect(() => { axios.get('/api/questions').then(({ data }) => setQuestions(data)); }, []);", imports: "import axios from 'axios';" };

const fine = [
  quiz(`${count}    setScore(points);`), // Nobody else sees the points.
  quiz("    const { data } = await axios.post('/api/hand-in', { answers });\n    setScore(data.score);", axios),
  quiz("    await addDoc(collection(db, 'answers'), { user: auth.currentUser.uid, answers });"),
  // A page for teachers
  { ...firebase, 'src/NewQuestion.jsx': line("import { useState } from 'react';", "import { addDoc, collection } from 'firebase/firestore';", "import { db } from './firebase';", 'export default function NewQuestion() {', "  const [text, setText] = useState('');", "  const [correctAnswer, setCorrectAnswer] = useState('');",
    "  const save = async (e) => { e.preventDefault(); if (text === correctAnswer) return; await addDoc(collection(db, 'questions'), { text, correctAnswer, marks: 1 }); };", '  return <form onSubmit={save}><input aria-label="Question" value={text} onChange={(e) => setText(e.target.value)} /><input aria-label="Answer" value={correctAnswer} onChange={(e) => setCorrectAnswer(e.target.value)} /><button>Save</button></form>;', '}') },
  { ...firebase, 'src/Marks.jsx': line("import { useState } from 'react';", "import { addDoc, collection } from 'firebase/firestore';", "import { db } from './firebase';", 'export default function Marks({ student }) {', "  const [marks, setMarks] = useState('');", "  const save = async (e) => { e.preventDefault(); await addDoc(collection(db, 'marks'), { student, marks }); };", '  return <form onSubmit={save}><input aria-label="Marks" value={marks} onChange={(e) => setMarks(e.target.value)} /><button>Save</button></form>;', '}') },
];
const flawed = [
  quiz(`${count}    await addDoc(collection(db, 'results'), { user: auth.currentUser.uid, score: points });`),
  quiz(`    const right = questions.filter((q) => answers[q.id] === q.answer).length;\n    await setDoc(doc(db, 'results', auth.currentUser.uid), { percentage: (right / questions.length) * 100 });`),
  quiz(`${count}    await supabase.from('results').insert({ user_id: user.id, score: points });`, supabase),
  quiz(`${count}    await axios.post('/api/results', { score: points });`, axios),
];
// The quiz asks one question after the other, and the points go up with each right click.
const steps = (save, { count = 'if (isRight) setScore((s) => s + 1);', compare = 'choose(option === question.correct_answer)', imports = "import { ref, update, push } from 'firebase/database';\nimport { auth, database } from './firebase';" } = {}) => ({
  ...firebase,
  'src/Steps.jsx': line("import { useState } from 'react';", imports, 'export default function Steps({ questions }) {', '  const [at, setAt] = useState(0);', '  const [score, setScore] = useState(0);', '  const question = questions[at];',
    '  const userId = auth.currentUser?.uid;', '  const save = async () => {', save, '  };', `  const choose = (isRight) => { ${count} if (at + 1 < questions.length) setAt(at + 1); else save(); };`,
    `  return <div><p>{question.text}</p><p>Points: {score}</p>{question.options.map((option) => <button key={option} onClick={() => ${compare}}>{option}</button>)}</div>;`, '}'),
});
const older = { imports: "import { auth, firebase } from './firebase';" };
const fineSteps = [
  steps('    alert(`You have ${score} points`);'), // Nobody else sees the points.
  steps('    const userRef = ref(database, `users/${userId}`);\n    await update(userRef, { lastQuiz: Date.now() });'),
  steps('    const userRef = ref(database, `users/${userId}`);\n    await update(userRef, { answered: at });', { count: 'setAt(0);' }),
];
const flawedSteps = [
  steps('    const userRef = ref(database, `users/${userId}`);\n    await update(userRef, { points: score * 10 });'),
  steps('    const resultsRef = ref(database, `users/${userId}/results`);\n    await push(resultsRef, { score: `${score}/10`, date: Date.now() });'),
  steps("    const db = firebase.firestore();\n    await db.collection('quizzes').add({ uid: userId, score, at: new Date() });", older),
  steps("    await firebase.database().ref('scores').push({ uid: userId, score });", older),
  steps("    await firebase.firestore().collection('users').doc(userId).update({ highScore: score });", older),
];
// One file knows the right answers, and another one stores the points.
const split = (compare, save) => ({
  ...firebase,
  'src/points.js': line('export const getScore = () => Number(localStorage.getItem("score") ?? 0);', 'export const setScore = (n) => localStorage.setItem("score", String(n));'),
  'src/answer.js': line("import { getScore, setScore } from './points.js';", 'export function answer(question, given) {', '  const { correct_answer } = question;', `  ${compare}`, '}'),
  'src/save.js': line("import { firebase } from './firebase';", "import { getScore } from './points.js';", 'export async function saveQuiz(uid) {', '  const score = getScore();', `  ${save}`, '}'),
});
const store = "await firebase.firestore().collection('quizzes').add({ uid, score });";
fineSteps.push(split('return given.length > 0 && correct_answer.length > 0;', store), split('if (correct_answer == given) setScore(getScore() + 1);', "await firebase.firestore().collection('visits').add({ uid, at: new Date() }); return score;"));
flawedSteps.push(split('if (correct_answer == given) setScore(getScore() + 1);', store));
cases([
  { rule: 'score-from-browser', about: 'one question after the other', pkg, fine: fineSteps, flawed: flawedSteps },
  { rule: 'right-answers-sent', about: 'one question after the other', pkg, fine: fineSteps, flawed: flawedSteps },
]);

cases([
  { rule: 'score-from-browser', about: 'the page counts the points and saves them', pkg, fine, flawed },
  { rule: 'right-answers-sent', about: 'the page knows the right answers before the hand-in', pkg, fine, flawed },
]);

test('the same in the packed script of a live site', async () => {
  const packed = (submit) => `const j=q;function A(){const[e,t]=v.useState([]),[n,r]=v.useState({});v.useEffect(()=>{Ke(Xe(Ze,"questions")).then(i=>t(i.docs.map(o=>({id:o.id,...o.data()}))))},[]);const s=async i=>{i.preventDefault();${submit}};return j.jsxs("form",{className:"quiz",onSubmit:s,children:[e.map(i=>j.jsx("p",{children:i.text},i.id)),j.jsx("button",{children:"Hand in"})]})}`;
  const rulesIn = async (code) => {
    const project = new Project({ name: 'school', origin: 'site', texts: [{ path: 'a.js', text: readable(code).text, url: 'http://localhost/a.js', isBuilt: true }], incomplete: true, packages: { react: '*' } });
    const rules = [];
    await js.run({ project, report: (h) => rules.push(h.rule), note() {}, cannot() {}, progress: async () => {} });
    return rules.filter((r) => /^(?:score-from-browser|right-answers-sent)$/.test(r)).sort();
  };
  assert.deepEqual(await rulesIn(packed('let o=0;e.forEach(a=>{n[a.id]===a.correctAnswer&&o++});await Je(Xe(Ze,"results"),{user:Qe.currentUser.uid,score:o,total:e.length})')), ['right-answers-sent', 'score-from-browser']);
  assert.deepEqual(await rulesIn(packed('await Je(Xe(Ze,"answers"),{user:Qe.currentUser.uid,answers:n})')), []);
});
