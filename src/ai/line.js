// The line between the process that checks an app and the server. Questions to an AI model go this way, because only the server knows the key.
import { AiProblem } from './service.js';

const MOST_QUESTIONS = 12; // For one app
const LARGEST = 700_000; // Characters of one question

// In the process that checks an app. Returns "ask" for reader.js.
export function askTheServer(send) {
  const open = new Map();
  let count = 0;
  process.on('message', (message) => {
    if (message.type !== 'answer') return;
    const waiting = open.get(message.id);
    open.delete(message.id);
    if (message.problem) waiting?.reject(new AiProblem(message.problem.reason, message.problem.message));
    else waiting?.resolve(message.answer);
  });
  return (question, { signal } = {}) => new Promise((resolve, reject) => {
    const id = ++count;
    const stop = () => {
      if (!open.delete(id)) return;
      send({ type: 'never-mind', id });
      reject(signal.reason);
    };
    signal?.addEventListener('abort', stop, { once: true });
    const done = (settle) => (value) => {
      signal?.removeEventListener('abort', stop);
      settle(value);
    };
    open.set(id, { resolve: done(resolve), reject: done(reject) });
    send({ type: 'ask', id, question });
  });
}

// In the server, for one check. isOwner: whether the person may hear what is wrong with the settings of this server
export function answerQuestions(ai, { isOwner, signal }) {
  const open = new Map();
  let count = 0;
  return async (message, reply) => {
    if (message.type === 'never-mind') return open.get(message.id)?.abort();
    const { id, question } = message;
    const problem = (reason, text) => reply({ type: 'answer', id, problem: { reason, message: text } });
    // The process that asks has read code from strangers, so it does not get everything it wants.
    const { system, text, schema } = question ?? {};
    if (typeof system !== 'string' || typeof text !== 'string' || system.length + text.length > LARGEST || ++count > MOST_QUESTIONS) return problem('refused', 'This app led to too many or too long questions.');
    const own = new AbortController();
    open.set(id, own);
    try {
      const { answer, model } = await ai.ask({ system, text, schema }, { signal: AbortSignal.any([signal, own.signal]) });
      return reply({ type: 'answer', id, answer: { answer, model } });
    } catch (err) {
      if (signal.aborted || own.signal.aborted) return undefined;
      if (!(err instanceof AiProblem)) console.error('A question to the AI model failed:', err);
      if (err.isForOwner) console.error(`The AI model could not be used. ${err.message}`);
      if (err.isForOwner && !isOwner) return problem(err.reason, 'The AI model of this server is not set up right at the moment. Its owner has to look at this.');
      return problem(err.reason ?? 'broken', err instanceof AiProblem ? err.message : 'Something went wrong with the AI model.');
    } finally {
      open.delete(id);
    }
  };
}
