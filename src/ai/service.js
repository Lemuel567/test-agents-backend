// Talks to an AI model over the internet, or to one on this computer, in the format that nearly all of them understand ("chat completions").
// Only the server itself does this. The process that reads an app never gets to see the key.
import { patientFetch } from './patient.js';
import { readAnswer } from './stream.js';

const MOST_WAITS = 4; // Pauses for one question, before the next model gets it
const LONGEST_WAIT = 65_000; // A limit per minute is over after that.
const HOUR = 3_600_000;

// reason: what went wrong, for the code. The message is for people.
// isForOwner: only the person who runs this server can do something about it.
export class AiProblem extends Error {
  constructor(reason, message, { isForOwner = false } = {}) {
    super(message);
    this.name = 'AiProblem';
    Object.assign(this, { reason, isForOwner });
  }
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => {
    clearTimeout(timer);
    reject(signal.reason);
  };
  const timer = setTimeout(() => {
    signal?.removeEventListener('abort', stop);
    resolve();
  }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

// The free limits per day begin anew at midnight in California.
export function nextDayAt(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(now).map((p) => [p.type, Number(p.value)]));
  const passed = ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000;
  return now + 24 * HOUR - passed + 60_000;
}

// What an answer other than "200 OK" means. Services write it as an object, and Google as a list with one object.
export function readProblem(status, text, headers = new Headers()) {
  let body = null;
  try {
    body = JSON.parse(text);
  } catch { /* Some services answer with a page or with nothing. */ }
  const error = [body].flat()[0]?.error ?? {};
  const said = String(error.message ?? (typeof error === 'string' ? error : '')).slice(0, 600);
  const all = `${said} ${error.code ?? ''} ${error.status ?? ''} ${error.type ?? ''} ${JSON.stringify(error.details ?? '')}`;
  const seconds = /"retryDelay":"(\d+(?:\.\d+)?)s"/.exec(all)?.[1] ?? /(?:retry|try again) in (\d+(?:\.\d+)?)\s?s/i.exec(all)?.[1] ?? headers.get('retry-after');
  const wait = Number(seconds) > 0 ? Number(seconds) * 1000 : null;
  if (status === 429) {
    const isForToday = /per ?day|daily|quota_exceeded/i.test(all) || wait > 10 * 60_000;
    // A model that is not free has a limit of 0.
    return { kind: isForToday || /limit: 0\b/.test(all) ? 'used-up' : 'too-fast', wait, said };
  }
  if (/FREE_TIER_VERIFICATION_REQUIRED/.test(all)) return { kind: 'verify', said };
  if (status === 401 || /API[ _]key not valid|API_KEY_INVALID|valid API key|invalid[ _](?:api|auth)[ _]key/i.test(all)) return { kind: 'key', said };
  if (/location is not supported|not (?:available|supported) in your (?:country|region)|unsupported[ _]country/i.test(all)) return { kind: 'place', said };
  if (status === 402) return { kind: 'no-money', said };
  if (status === 403) return { kind: 'forbidden', said };
  if (status === 404) return { kind: 'no-model', said };
  if (status === 413 || (status === 400 && /too (?:long|large|many tokens)|exceeds?.{0,40}(?:context|token|size)|context (?:length|size|window)/i.test(all))) return { kind: 'too-long', said };
  if (status === 408 || status >= 500) return { kind: 'away', wait, said };
  return { kind: 'refused', said, isForm: status === 400 || status === 422 };
}

// settings: see settings.js. fetcher, now and pause can be replaced in tests.
export function createAi(settings, { fetcher = settings.place === 'internet' ? fetch : patientFetch, now = Date.now, pause = sleep } = {}) {
  const { url, key, models } = settings;
  const name = settings.name[0].toUpperCase() + settings.name.slice(1);
  const restUntil = new Map(); // model → when it can be asked again
  const unknown = new Set(); // Models that the service does not have
  const plain = new Set(); // Models that only answer without the extra settings
  let last = null; // How the last question went, for the owner: { ok, at, model, problem }
  let line = Promise.resolve(); // One question after another, because free plans allow only a few a minute.

  const owner = (text) => new AiProblem('setup', text, { isForOwner: true });
  const PROBLEMS = {
    key: (said) => {
      // It is easy to copy only a part of a key. Google's own answer does not say so.
      if (settings.isGoogle && !/^(?:AQ\.|AIza).{25,}$/.test(key)) return owner('The key on this server is not a whole key from Google. New ones begin with "AQ." and are about 50 characters long. Copy it once more with the copy button in Google AI Studio.');
      // Google needs up to a minute before it knows a new key.
      return owner(`${name} does not accept the key of this server. A new key can take a minute until it works. If it still fails then, copy it once more or make a new one.${settings.isGoogle && said ? ` ${name} said: "${said.replaceAll(key, '(the key)').slice(0, 200)}"` : ''}`);
    },
    verify: () => owner(`${name} first wants to check the account behind the key. Open aistudio.google.com with that account and follow the steps there.`),
    // Google looks at the address of the server, not at where its owner lives.
    place: () => owner(`${name} does not answer servers in this country or network, so the key cannot help. Another AI service may: the README of SENTINEL says how, under "Let an AI model read the code".`),
    'no-money': () => owner(`The account at ${name} has no money left.`),
    forbidden: (said) => owner(`${name} does not let this server use the AI model.${said ? ` It said: "${said.slice(0, 200)}"` : ''}`),
    refused: (said) => new AiProblem('refused', `${name} did not accept the question.${said ? ` It said: "${said.slice(0, 200)}"` : ''}`),
    'too-long': () => new AiProblem('too-long', 'This part of the app is too long for the AI model.'),
  };

  // Not every service knows the settings for the form of an answer and for the thinking. The question itself says too how the answer has to look.
  async function askOnce(model, question, signal) {
    const isPlain = plain.has(model);
    const first = await send(model, question, signal, isPlain);
    if (isPlain || !first.problem?.isForm) return first;
    const second = await send(model, question, signal, true);
    if (second.answer) plain.add(model);
    return second;
  }

  async function send(model, { system, text, schema, effort }, signal, isPlain) {
    let response;
    try {
      response = await fetcher(`${url.href.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST', signal, redirect: 'error',
        headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...(key && { authorization: `Bearer ${key}` }) },
        body: JSON.stringify({
          model, stream: true, ...(effort && !isPlain && { reasoning_effort: effort }),
          messages: [{ role: 'system', content: system }, { role: 'user', content: text }],
          ...(!isPlain && { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } }),
        }),
      });
    } catch (err) {
      signal?.throwIfAborted();
      return { problem: { kind: 'away', said: err.cause?.code ?? err.message } };
    }
    if (!response.ok) return { problem: readProblem(response.status, await response.text().catch(() => ''), response.headers) };
    return readAnswer(response, signal);
  }

  async function ask(question, signal) {
    let isTooFast = false;
    let isBroken = false;
    for (const model of models) {
      if ((restUntil.get(model) ?? 0) > now()) continue;
      for (let tries = 0; tries < MOST_WAITS; tries++) {
        signal?.throwIfAborted();
        const { answer, problem, tokens } = await askOnce(model, question, signal);
        if (answer) {
          unknown.delete(model);
          last = { ok: true, at: now(), model, problem: null };
          return { answer, model, tokens };
        }
        const { kind, wait, said } = problem;
        if (PROBLEMS[kind]) throw PROBLEMS[kind](said);
        if (kind === 'used-up') restUntil.set(model, nextDayAt(now()));
        if (kind === 'no-model') {
          unknown.add(model);
          // The only one is asked again each time, so that it works as soon as somebody has got it.
          if (models.length > 1) restUntil.set(model, now() + 6 * HOUR);
        }
        if (kind === 'used-up' || kind === 'no-model') break;
        if (kind === 'too-fast') {
          isTooFast = true;
          if (wait > LONGEST_WAIT) break;
          await pause(Math.min(LONGEST_WAIT, (wait ?? 15_000 * 2 ** tries) + 1000), signal);
        } else {
          // It is away for a moment, or the answer was cut off or cannot be read. A second try often works, and a third seldom.
          isBroken ||= kind === 'broken';
          if (tries >= 1) break;
          await pause(3000, signal);
        }
      }
    }
    if (models.every((model) => unknown.has(model))) throw owner(`${settings.isGoogle ? 'Google' : url.host} has no AI model with the name ${models.join(', ')}. The right name has to be in AI_MODEL.`);
    if (isBroken) throw new AiProblem('broken', `The AI model gave no answer that can be used.`);
    if (isTooFast || [...restUntil.values()].some((t) => t > now() + 7 * HOUR)) throw new AiProblem('used-up', `The free limit of the AI model is used up for now. It is free again tomorrow at the latest.`);
    throw new AiProblem('away', `The AI model could not be reached.`);
  }

  return {
    // question: { system, text, schema, effort }. Returns { answer, model, tokens }.
    ask(question, { signal } = {}) {
      const turn = line.then(() => ask(question, signal));
      line = turn.catch((err) => {
        if (err instanceof AiProblem) last = { ok: false, at: now(), model: null, problem: err.message };
      });
      return turn;
    },
    last: () => last,
  };
}
