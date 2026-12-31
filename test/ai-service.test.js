// How SENTINEL talks to an AI model: limits, wrong keys, broken answers and models that are away
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { test } from 'node:test';
import { AiProblem, createAi, nextDayAt, readProblem } from '../src/ai/service.js';
import { readAiSettings } from '../src/ai/settings.js';
import { readJson } from '../src/ai/stream.js';
import { readConfig } from '../src/config.js';

const QUESTION = { system: 'Be brief.', text: 'What is it?', schema: { type: 'object' } };
const NOON = Date.UTC(2026, 11, 31, 20); // Noon in California
const said = (value, end = 'stop') => new Response([
  `data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant', content: '' } }] })}\n\n`,
  ...JSON.stringify(value).match(/[\s\S]{1,7}/g).map((piece) => `data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\r\n\r\n`),
  `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: end }], usage: { prompt_tokens: 70, completion_tokens: 9 } })}\n\n`, 'data: [DONE]\n\n',
].join(''), { headers: { 'content-type': 'text/event-stream' } });
const failed = (status, error, headers) => new Response(JSON.stringify(error), { status, headers });
const tooFast = (delay) => failed(429, [{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota.', details: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }, ...(delay ? [{ retryDelay: `${delay}s` }] : [])] } }]);
const usedUp = () => failed(429, [{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota.', details: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }, { retryDelay: '31s' }] } }]);

// answers: what the service says, one after another. An answer can be a function that gets the request.
function pretend(answers, { models = ['small', 'large'], key = 'made-up-key-123' } = {}) {
  const seen = [];
  const pauses = [];
  let clock = NOON;
  const ai = createAi({ url: new URL('https://ai.example/v1/'), key, models, name: 'Example' }, {
    fetcher: async (address, options) => {
      seen.push({ address, headers: options.headers, body: JSON.parse(options.body) });
      const next = answers.length > 1 ? answers.shift() : answers[0];
      return typeof next === 'function' ? next(options) : next.clone();
    },
    now: () => clock,
    pause: async (ms) => {
      pauses.push(ms);
      clock += ms;
    },
  });
  return { ai, seen, pauses, wait: (ms) => (clock += ms), models: () => seen.map((s) => s.body.model) };
}

test('a question goes out in the common form, and the answer is put together from its pieces', async () => {
  const { ai, seen } = pretend([said({ flaws: ['ä', '"quoted"'] })]);
  const { answer, model, tokens } = await ai.ask(QUESTION);
  assert.deepEqual([answer, model, tokens], [{ flaws: ['ä', '"quoted"'] }, 'small', { read: 70, written: 9 }]);
  const [{ address, headers, body }] = seen;
  assert.equal(address, 'https://ai.example/v1/chat/completions');
  assert.equal(headers.authorization, 'Bearer made-up-key-123');
  assert.deepEqual(body.messages, [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'What is it?' }]);
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(ai.last().ok, true);
});

test('a model on the own computer needs no key', async () => {
  const { ai, seen } = pretend([said({ ok: 1 })], { key: null });
  await ai.ask(QUESTION);
  assert.equal(seen[0].headers.authorization, undefined);
});

test('a model nearby is really asked, and it may take its time', async (t) => {
  const seen = [];
  let isLeft = null;
  const service = http.createServer(async (req, res) => {
    let body = '';
    for await (const piece of req) body += piece;
    seen.push([req.method, req.url, JSON.parse(body).messages[1].content]);
    if (/away/.test(body)) return res.writeHead(302, { location: 'http://127.0.0.1:1/' }).end();
    if (/missing/.test(body)) return res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":{"message":"no such model"}}');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (/endless/.test(body)) {
      isLeft = once(res, 'close');
      return res.write('data: {"choices":[{"delta":{"content":"{"}}]}\n\n');
    }
    for (const piece of ['{"ok":', '"Größe"', '}']) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return res.end('data: [DONE]\n\n');
  });
  service.listen(0, '127.0.0.1');
  await once(service, 'listening');
  t.after(() => service.close());
  const ai = createAi(readAiSettings({ url: new URL(`http://127.0.0.1:${service.address().port}/v1`), model: 'some-model', isPrivate: true }), { pause: async () => {} });
  assert.deepEqual((await ai.ask({ ...QUESTION, text: 'Wie groß?' })).answer, { ok: 'Größe' });
  assert.deepEqual(seen, [['POST', '/v1/chat/completions', 'Wie groß?']]);
  await assert.rejects(ai.ask({ ...QUESTION, text: 'away' }), { reason: 'away' });
  const over = new AbortController();
  const endless = ai.ask({ ...QUESTION, text: 'endless' }, { signal: over.signal });
  while (!isLeft) await new Promise((resolve) => setTimeout(resolve, 5));
  over.abort(new Error('Stopped'));
  await assert.rejects(endless, /Stopped/);
  await isLeft; // The model must not go on thinking for nobody.
  await assert.rejects(ai.ask({ ...QUESTION, text: 'missing' }), (err) => err.isForOwner && /^127\.0\.0\.1:\d+ has no AI model with the name some-model\. The right name has to be in AI_MODEL\.$/.test(err.message));
  assert.deepEqual((await ai.ask(QUESTION)).answer, { ok: 'Größe' });
  service.close();
  service.closeAllConnections();
  await assert.rejects(ai.ask(QUESTION), { reason: 'away' });
});

test('a service that ignores the wish for pieces is understood as well', async () => {
  const { ai } = pretend([Response.json({ choices: [{ message: { content: '```json\n{"ok":true}\n```' }, finish_reason: 'stop' }] })]);
  assert.deepEqual((await ai.ask(QUESTION)).answer, { ok: true });
});

test('JSON is found in a box, after a sentence, and nowhere else', () => {
  assert.deepEqual(readJson('Here you are: {"a":[1]} I hope it helps.'), { a: [1] });
  assert.deepEqual(readJson('\uFEFF```\n{"a":2}\n```'), { a: 2 });
  for (const text of ['', 'No.', '{"a":', '"text"', '7']) assert.equal(readJson(text), null);
});

test('it waits as long as the service says when questions come too fast', async () => {
  const { ai, pauses, models } = pretend([tooFast(12), tooFast(), said({ ok: 1 })]);
  assert.deepEqual((await ai.ask(QUESTION)).answer, { ok: 1 });
  assert.deepEqual(models(), ['small', 'small', 'small']);
  assert.equal(pauses[0], 13_000);
  assert.ok(pauses[1] >= 15_000 && pauses[1] <= 66_000);
});

test('when the free limit of a day is used up, the next model answers until the day is over', async () => {
  const { ai, pauses, models, wait } = pretend([usedUp(), said({ ok: 1 })]);
  assert.equal((await ai.ask(QUESTION)).model, 'large');
  assert.equal((await ai.ask(QUESTION)).model, 'large');
  assert.deepEqual([models(), pauses], [['small', 'large', 'large'], []]);
  wait(12.1 * 3_600_000);
  assert.equal((await ai.ask(QUESTION)).model, 'small');
});

test('when every model is used up, it says so and asks nobody again that day', async () => {
  const { ai, seen } = pretend([usedUp()]);
  for (let i = 0; i < 2; i++) await assert.rejects(ai.ask(QUESTION), (err) => err instanceof AiProblem && err.reason === 'used-up' && /free limit/.test(err.message));
  assert.equal(seen.length, 2);
  assert.deepEqual([ai.last().ok, ai.last().problem], [false, 'The free limit of the AI model is used up for now. It is free again tomorrow at the latest.']);
});

test('a model that does not exist any more is skipped', async () => {
  const { ai, models } = pretend([failed(404, { error: { message: 'models/small is not found' } }), said({ ok: 1 })]);
  await ai.ask(QUESTION);
  await ai.ask(QUESTION);
  assert.deepEqual(models(), ['small', 'large', 'large']);
});

test('a wrong key is told to the owner and not tried with other models', async () => {
  for (const answer of [failed(401, { error: { message: 'No.' } }), failed(400, [{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }])]) {
    const { ai, seen } = pretend([answer]);
    await assert.rejects(ai.ask(QUESTION), (err) => err.reason === 'setup' && err.isForOwner && /does not accept the key/.test(err.message) && !/made-up-key/.test(err.message));
    assert.equal(seen.length, 1);
  }
});

test('a key from Google that was only copied in part is told apart from one that Google does not know', async () => {
  const whole = `AQ.${'made-up-'.repeat(6)}`;
  const said = async (key, answer) => createAi({ url: new URL('https://ai.example/v1'), key, models: ['small'], name: 'Google', isGoogle: true }, { fetcher: async () => answer }).ask(QUESTION).then(() => null, (err) => (err.isForOwner ? err.message : null));
  const invalid = () => failed(400, [{ error: { code: 400, message: 'Please pass a valid API key', status: 'INVALID_ARGUMENT' } }]);
  for (const part of [whole.slice(3), whole.slice(0, 12), '...made']) assert.match(await said(part, invalid()), /not a whole key/);
  const unknown = await said(whole, failed(400, [{ error: { code: 400, message: 'Invalid Auth key.', status: 'INVALID_ARGUMENT' } }]));
  assert.match(unknown, /does not accept the key .* Google said: "Invalid Auth key\."/);
  assert.ok(!(await said(whole, failed(401, { error: { message: `Unknown: ${whole}` } }))).includes(whole));
});

test('what the service asks of the owner is passed on', async () => {
  const problem = async (answer) => {
    const { ai } = pretend([answer]);
    return ai.ask(QUESTION).then(() => null, (err) => err);
  };
  assert.match((await problem(failed(403, { error: { message: 'Denied', details: [{ reason: 'FREE_TIER_VERIFICATION_REQUIRED' }] } }))).message, /check the account/);
  assert.match((await problem(failed(402, { error: { message: 'Pay' } }))).message, /no money/);
  // Google looks at the place of the server. No other question and no other key would change that.
  for (const answer of [failed(400, [{ error: { code: 400, message: 'User location is not supported for the API use.', status: 'FAILED_PRECONDITION' } }]), failed(400, { error: { message: 'Gemini API free tier is not available in your country. Please enable billing.' } }), failed(403, { error: { code: 'unsupported_country_region_territory', message: 'Country, region, or territory not supported' } })]) {
    const { ai, seen } = pretend([answer]);
    await assert.rejects(ai.ask(QUESTION), (err) => err.isForOwner && /does not answer servers in this country or network/.test(err.message));
    assert.equal(seen.length, 1);
  }
  assert.match((await problem(failed(403, { error: { message: 'Not in your country' } }))).message, /Not in your country/);
  assert.equal((await problem(failed(400, { error: { message: 'The input exceeds the maximum context length' } }))).reason, 'too-long');
  assert.equal((await problem(failed(400, { error: { message: 'Unknown field' } }))).reason, 'refused');
});

test('a service that does not know the extra settings is asked without them, and the next time at once', async () => {
  const isExtra = ({ body }) => Boolean(body.response_format || body.reasoning_effort);
  const picky = (options) => (/response_format|reasoning_effort/.test(options.body) ? failed(400, { error: { message: 'Unknown name "response_format"' } }) : said({ ok: 1 }));
  const { ai, seen } = pretend([picky]);
  assert.deepEqual([(await ai.ask({ ...QUESTION, effort: 'high' })).answer, (await ai.ask(QUESTION)).answer], [{ ok: 1 }, { ok: 1 }]);
  assert.deepEqual(seen.map(isExtra), [true, false, false]);
  // When the question itself is the problem, the next question is asked with them again.
  const never = pretend([failed(400, { error: { message: 'Bad text' } })]);
  await assert.rejects(never.ai.ask(QUESTION), { reason: 'refused' });
  await assert.rejects(never.ai.ask(QUESTION), { reason: 'refused' });
  assert.deepEqual(never.seen.map(isExtra), [true, false, true, false]);
});

test('an answer that is cut off or broken gets one more try, and then the next model', async () => {
  const { ai, models } = pretend([said({ a: 1 }, 'length'), new Response('data: {"choices":[{"delta":{"content":"Sorry"}}]}\n\n'), said({ ok: 1 })]);
  assert.equal((await ai.ask(QUESTION)).model, 'large');
  assert.deepEqual(models(), ['small', 'small', 'large']);
  const never = pretend([new Response('data: {"broken')]);
  await assert.rejects(never.ai.ask(QUESTION), (err) => err.reason === 'broken' && !err.isForOwner);
  assert.equal(never.seen.length, 4);
});

test('a service that stops the answer is not asked again', async () => {
  const { ai, seen } = pretend([said({}, 'content_filter: SAFETY')]);
  await assert.rejects(ai.ask(QUESTION), { reason: 'refused' });
  assert.equal(seen.length, 1);
});

test('a service that is away is tried twice with each model', async () => {
  const { ai, seen } = pretend([failed(503, { error: { message: 'Overloaded' } }), () => { throw new TypeError('fetch failed'); }]);
  await assert.rejects(ai.ask(QUESTION), { reason: 'away' });
  assert.equal(seen.length, 4);
});

test('questions go one after another, and a failed one does not block the next', async () => {
  let open = 0;
  let most = 0;
  const slow = (answer) => async () => {
    most = Math.max(most, ++open);
    await new Promise((resolve) => setTimeout(resolve, 5));
    open--;
    return answer;
  };
  const { ai } = pretend([slow(failed(401, {})), slow(said({ n: 2 })), slow(said({ n: 3 }))]);
  const all = await Promise.allSettled([ai.ask(QUESTION), ai.ask(QUESTION), ai.ask(QUESTION)]);
  assert.deepEqual([all.map((r) => r.value?.answer.n), most], [[undefined, 2, 3], 1]);
});

test('a question that nobody waits for any more is ended', async () => {
  const over = new AbortController();
  const { ai } = pretend([({ signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))]);
  const asked = ai.ask(QUESTION, { signal: over.signal });
  setTimeout(() => over.abort(new Error('Enough')), 5);
  await assert.rejects(asked, /Enough/);
});

test('the free day begins at midnight in California, in summer and in winter', () => {
  assert.equal(nextDayAt(Date.UTC(2026, 11, 31, 20)), Date.UTC(2027, 0, 1, 8, 1));
  assert.equal(nextDayAt(Date.UTC(2026, 6, 1, 6, 30)), Date.UTC(2026, 6, 1, 7, 1));
});

test('a model that is not free has a limit of 0, which waiting does not change', () => {
  assert.equal(readProblem(429, '[{"error":{"message":"Quota exceeded for metric: free_tier_requests, limit: 0"}}]').kind, 'used-up');
  assert.deepEqual(readProblem(429, 'busy', new Headers({ 'retry-after': '7' })), { kind: 'too-fast', wait: 7000, said: '' });
  assert.equal(readProblem(500, '<html>').kind, 'away');
});

const settings = (more) => readAiSettings({ url: null, isPrivate: false, ...more });
test('one key from Google is enough, and without one there is no AI model', () => {
  assert.equal(settings({}), null);
  const google = settings({ googleKey: ' "AIza-made-up-key"\n' });
  assert.deepEqual([google.key, google.name, google.place, google.everyone], ['AIza-made-up-key', 'Google', 'internet', false]);
  assert.ok(google.models.length > 1 && google.url.href.startsWith('https://generativelanguage.googleapis.com/'));
  assert.deepEqual(settings({ googleKey: 'AIza-made-up-key', model: 'one-model' }).models, ['one-model']);
  assert.throws(() => settings({ googleKey: 'my secret key' }), (err) => /GEMINI_API_KEY/.test(err.message) && !/my secret/.test(err.message));
});

test('other services and models on the own computer work as well', () => {
  const at = (address, more) => settings({ url: new URL(address), model: 'some-model', ...more });
  assert.deepEqual([at('http://localhost:11434/v1').place, at('http://[::1]:1/v1').place, at('http://192.168.1.7:1234/v1').place, at('http://my-pc.local/v1').place, at('https://ai.example.com/v1').place], ['computer', 'computer', 'network', 'network', 'internet']);
  assert.equal(at('https://ai.example.com/v1', { key: 'made-up-key-123' }).name, 'ai.example.com');
  assert.ok(at('http://localhost:11434/v1').room < at('https://ai.example.com/v1').room);
  assert.throws(() => at('http://ai.example.com/v1'), /https/);
  assert.throws(() => settings({ url: new URL('https://ai.example.com') }), /AI_MODEL/);
});

test('a model that Ollama only passes questions on to is not on this computer', () => {
  const at = (model) => settings({ url: new URL('http://localhost:11434/v1'), model });
  assert.deepEqual([at('gpt-oss:20b').place, at('gemma4:cloud').place, at('gpt-oss:120b-cloud').name], ['computer', 'internet', 'Ollama']);
});

test('on a server for everyone, the owner decides who may use the AI model', () => {
  const key = 'AIza-made-up-key';
  const on = (env) => readConfig({ GEMINI_API_KEY: key, ...env }, []).ai;
  assert.equal(on({}).everyone, true);
  assert.equal(on({ HOST: '0.0.0.0' }).everyone, false);
  assert.equal(on({ HOST: '0.0.0.0', AI_FOR: 'everyone' }).everyone, true);
  assert.throws(() => on({ AI_FOR: 'friends' }), /AI_FOR/);
  assert.deepEqual([on({}).minutes, on({ RENDER: 'true' }).minutes, on({ AI_MINUTES: '20' }).minutes], [6, 0, 20]);
  assert.equal(readConfig({}, []).ai, null);
});
