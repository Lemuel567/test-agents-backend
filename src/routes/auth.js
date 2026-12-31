import express from 'express';
import { clientOf, createRateLimit, hashPassword, isOwner, isRightPassword, newId, passwordProblem, readEmail } from '../auth.js';
import { HttpError } from '../http-error.js';
import { mayUseAi } from './ai.js';

export function authRoutes({ config, db, queue, sessions }) {
  const router = express.Router();
  router.use(express.json({ limit: '10kb' }));
  const perAccount = createRateLimit({ max: 8, minutes: 15 }); // For one account from one connection
  const perAddress = createRateLimit({ max: 40, minutes: 15 }); // For all accounts from one connection
  const fromAll = createRateLimit({ max: config.guessesPerAccount, minutes: 15 }); // For one account from all connections, against guessing from many at once
  const visitorOf = (req) => clientOf(req, config.visitorHeader);
  const signUps = createRateLimit({ max: config.signUpsPerHour, minutes: 60 });
  const brief = (user) => ({ email: user.email, isOwner: isOwner(config, user) }); // What the pages need to know about someone

  // For steps that someone else at an open browser must not be able to take. Returns the person, whose password is right.
  async function askAgain(req) {
    const user = await sessions.userOf(req);
    if (!user) throw new HttpError(401, 'Please sign in first.');
    const key = `${visitorOf(req)} ${user.email.toLowerCase()}`;
    if (perAccount.isOver(key)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    perAccount.add(key);
    const { password } = req.body ?? {};
    if (typeof password !== 'string' || password.length > 200 || !(await isRightPassword(password, (await db.userById(user.id))?.password))) throw new HttpError(403, 'The password is not right.');
    perAccount.clear(key);
    return user;
  }

  router.get('/me', async (req, res) => {
    const user = await sessions.userOf(req);
    const keptUntil = db.keptUntil > Date.now() ? db.keptUntil : null; // When everything is still there after that day, someone keeps it.
    // Who can read apps here, so that people know where their code would go. Null when no AI model is set up.
    const ai = config.ai && { name: config.ai.name, place: config.ai.place, isGoogle: config.ai.isGoogle, mayUse: mayUseAi(config, user) };
    res.json({ user: user && brief(user), settings: { signUpOpen: config.signUpOpen, localSites: config.allowLocalSites, maxUpload: config.maxUpload, keptUntil, ai } });
  });

  router.post('/register', async (req, res) => {
    if (!config.signUpOpen) throw new HttpError(403, 'New accounts are closed on this server.');
    const email = readEmail(req.body?.email);
    if (!email) throw new HttpError(400, 'That does not look like an email address.');
    const problem = passwordProblem(req.body.password, email);
    if (problem) throw new HttpError(400, problem);
    const client = visitorOf(req);
    if (signUps.isOver(client)) throw new HttpError(429, 'Too many new accounts from this connection. Try again in an hour.');
    if ((await db.room()) < config.minRoom) throw new HttpError(507, 'This server is full, so it cannot take new accounts at the moment.');
    signUps.add(client);
    const user = { id: newId(), email, password: await hashPassword(req.body.password) };
    if (!(await db.addUser(user))) throw new HttpError(409, 'There is already an account with this email address. Sign in instead.');
    await sessions.start(req, res, user.id);
    res.status(201).json({ user: brief(user) });
  });

  router.post('/login', async (req, res) => {
    const email = readEmail(req.body?.email);
    const { password } = req.body ?? {};
    if (!email || typeof password !== 'string' || password.length > 200) throw new HttpError(401, 'The email address or password is not right.');
    const [client, account] = [visitorOf(req), email.toLowerCase()];
    const key = `${client} ${account}`;
    if (perAccount.isOver(key) || perAddress.isOver(client) || fromAll.isOver(account)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    // Counted before the slow check, so that many attempts at once do not slip through.
    perAccount.add(key);
    perAddress.add(client);
    fromAll.add(account);
    const user = await db.userByEmail(email);
    if (!(await isRightPassword(password, user?.password))) throw new HttpError(401, 'The email address or password is not right.');
    perAccount.clear(key);
    await sessions.start(req, res, user.id);
    res.json({ user: brief(user) });
  });

  router.post('/logout', async (req, res) => {
    await sessions.end(req, res);
    res.status(204).end();
  });

  // Every other browser is signed out, in case someone else knew the old password.
  router.put('/me/password', async (req, res) => {
    const user = await askAgain(req);
    const { password, newPassword } = req.body;
    const problem = passwordProblem(newPassword, user.email) ?? (newPassword === password ? 'This is the password that you have now. Choose another one.' : null);
    if (problem) throw new HttpError(400, problem);
    await db.setPassword(user.id, await hashPassword(newPassword));
    await sessions.start(req, res, user.id);
    res.status(204).end();
  });

  // Deletes the account with every report.
  router.delete('/me', async (req, res) => {
    const user = await askAgain(req);
    for (const id of await db.scanIds(user.id)) queue.stop(id);
    await db.removeUser(user.id);
    await sessions.end(req, res);
    res.status(204).end();
  });
  return router;
}
