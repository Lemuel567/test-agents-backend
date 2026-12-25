// What SENTINEL learned from people's answers, and which of it is used.
import express from 'express';
import { lessonsInUse, nameOfLanguage, study } from '../engine/learn.js';
import { HttpError } from '../http-error.js';
import { RULES } from '../rules/index.js';

const SHOWN_NEXT = 6;

export function learningRoutes({ config, db }) {
  const router = express.Router();
  // On someone's own computer everybody who can open SENTINEL may decide. On a public server, strangers could teach it wrong things, so only the owner may.
  const mayDecide = (user) => (config.ownerEmail ? user.email.toLowerCase() === config.ownerEmail : config.isPrivate);

  const learned = async () => {
    const all = study(await db.evidence());
    return { ...all, kinds: all.kinds.filter((k) => Object.hasOwn(RULES, k.rule)) };
  };

  const overview = async (user) => {
    const isOwner = mayDecide(user);
    const { answers, apps, people, kinds } = await learned();
    const used = new Set(await db.lessons());
    const brief = (k) => ({ id: k.id, title: RULES[k.rule].title, severity: RULES[k.rule].severity, language: nameOfLanguage(k.language), from: k.certainty, right: k.right, all: k.all, people: k.people });
    const lessons = kinds.filter((k) => k.isLearned).map((k) => ({ ...brief(k), to: k.to, before: k.before, after: k.after, isUsed: used.has(k.id) }));
    return {
      mayDecide: isOwner, hasOwner: Boolean(config.ownerEmail) || config.isPrivate,
      answers, apps, people, unused: await db.unusedAnswers(user.id),
      lessons: lessons.filter((l) => isOwner || l.isUsed).sort((a, b) => b.before - b.after - (a.before - a.after) || a.title.localeCompare(b.title)),
      next: isOwner ? kinds.filter((k) => k.needed).sort((a, b) => a.needed - b.needed || b.all - a.all).slice(0, SHOWN_NEXT).map((k) => ({ ...brief(k), needed: k.needed })) : [],
      // Everybody sees their own notes. The owner sees all of them, because they are written for the owner.
      missed: (await db.missed()).filter((m) => isOwner || m.userId === user.id).map(({ userId, app, ...m }) => ({ ...m, app: userId === user.id ? app : null })),
    };
  };

  router.get('/', async (req, res) => res.json({ learning: await overview(req.user) }));

  // Starts or stops using lessons. Only what passed the exam can be used.
  router.put('/lessons', express.json({ limit: '50kb' }), async (req, res) => {
    const { ids, isUsed } = req.body ?? {};
    if (!mayDecide(req.user)) throw new HttpError(403, 'Only the owner of this SENTINEL can decide what it uses.');
    if (typeof isUsed !== 'boolean' || !Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== 'string')) throw new HttpError(400, 'Choose at least one lesson.');
    if (isUsed && lessonsInUse(await learned(), ids).length < new Set(ids).size) throw new HttpError(409, 'The answers have changed, and one of these lessons does not pass the exam any more. Load the page again.');
    for (const id of new Set(ids)) await db.setLesson(id, isUsed);
    res.json({ learning: await overview(req.user) });
  });

  router.delete('/missed/:id', async (req, res) => {
    const note = (await db.missed()).find((m) => m.id === req.params.id);
    if (!note || !(note.userId === req.user.id || mayDecide(req.user))) throw new HttpError(404, 'This note does not exist any more.');
    await db.removeMissed(note.id);
    res.json({ learning: await overview(req.user) });
  });
  return router;
}
