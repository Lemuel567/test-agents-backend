// Shows the owner whether the AI model of this server works, and lets them try it.
import express from 'express';
import { AiProblem } from '../ai/service.js';
import { createRateLimit, isOwner } from '../auth.js';
import { HttpError } from '../http-error.js';

const PATIENCE = 90_000;
const QUESTION = {
  system: 'You answer short questions.', text: 'Which of these words is a colour: seven, blue, kettle? Answer only with JSON in this form: {"colour":""}',
  schema: { type: 'object', properties: { colour: { type: 'string', description: 'The word that is a colour' } }, required: ['colour'], additionalProperties: false },
};

// Who may have an AI model read their apps on this server
export const mayUseAi = (config, user) => Boolean(config.ai && user) && (config.ai.everyone || isOwner(config, user));

// What the owner gets to read when the question failed. Null for a mistake in SENTINEL itself.
function whyNot(err, isLate) {
  if (isLate) return 'There was no answer within a minute and a half. Another question may be ahead of this one, or the model is too slow.';
  return err instanceof AiProblem ? err.message : null;
}

export function aiRoutes({ config, ai }) {
  const router = express.Router();
  const tries = createRateLimit({ max: 5, minutes: 15 }); // Each one takes a question from the free limit.
  router.use((req, res, next) => next(isOwner(config, req.user) ? undefined : new HttpError(403, 'Only the owner of this SENTINEL can see this.')));

  const state = () => (config.ai ? { name: config.ai.name, place: config.ai.place, isGoogle: config.ai.isGoogle, models: config.ai.models, everyone: config.ai.everyone, isPrivate: config.isPrivate, perDay: config.ai.perDay, last: ai.last() } : null);
  router.get('/', (req, res) => res.json({ ai: state() }));

  router.post('/test', async (req, res) => {
    if (!config.ai) throw new HttpError(400, 'No AI model is set up on this server.');
    if (tries.isOver('all')) throw new HttpError(429, 'That was tried a few times just now. Wait 15 minutes and try again.');
    tries.add('all');
    const over = AbortSignal.timeout(PATIENCE);
    try {
      const { answer } = await ai.ask(QUESTION, { signal: over });
      if (!/blue/i.test(String(answer.colour))) throw new AiProblem('broken', 'The AI model answered, but its answer made no sense. Try another model.');
      res.json({ ok: true, problem: null, ai: state() });
    } catch (err) {
      const problem = whyNot(err, over.aborted);
      if (!problem) throw err;
      res.json({ ok: false, problem, ai: state() });
    }
  });
  return router;
}
