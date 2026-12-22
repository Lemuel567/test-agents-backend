import express from 'express';
import { createRateLimit, hashPassword, isRightPassword, newId, passwordProblem, readEmail } from '../auth.js';
import { HttpError } from '../http-error.js';

export function authRoutes({ config, db, queue, sessions }) {
  const router = express.Router();
  router.use(express.json({ limit: '10kb' }));
  const perAccount = createRateLimit({ max: 8, minutes: 15 });
  const perAddress = createRateLimit({ max: 40, minutes: 15 });
  const signUps = createRateLimit({ max: config.signUpsPerHour, minutes: 60 });

  router.get('/me', (req, res) => {
    const user = sessions.userOf(req);
    res.json({ user: user && { email: user.email }, settings: { signUpOpen: config.signUpOpen, localSites: config.allowLocalSites, maxUpload: config.maxUpload } });
  });

  router.post('/register', async (req, res) => {
    if (!config.signUpOpen) throw new HttpError(403, 'New accounts are closed on this server.');
    const email = readEmail(req.body?.email);
    if (!email) throw new HttpError(400, 'That does not look like an email address.');
    const problem = passwordProblem(req.body.password, email);
    if (problem) throw new HttpError(400, problem);
    if (signUps.isOver(req.ip)) throw new HttpError(429, 'Too many new accounts from this connection. Try again in an hour.');
    signUps.add(req.ip);
    const user = { id: newId(), email, password: await hashPassword(req.body.password) };
    try {
      db.addUser(user);
    } catch (err) {
      if (/UNIQUE/.test(err.message)) throw new HttpError(409, 'There is already an account with this email address. Sign in instead.');
      throw err;
    }
    sessions.start(req, res, user.id);
    res.status(201).json({ user: { email } });
  });

  router.post('/login', async (req, res) => {
    const email = readEmail(req.body?.email);
    const { password } = req.body ?? {};
    if (!email || typeof password !== 'string' || password.length > 200) throw new HttpError(401, 'The email address or password is not right.');
    const key = `${req.ip} ${email.toLowerCase()}`;
    if (perAccount.isOver(key) || perAddress.isOver(req.ip)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    // Counted before the slow check, so that many attempts at once do not slip through.
    perAccount.add(key);
    perAddress.add(req.ip);
    const user = db.userByEmail(email);
    if (!(await isRightPassword(password, user?.password))) throw new HttpError(401, 'The email address or password is not right.');
    perAccount.clear(key);
    sessions.start(req, res, user.id);
    res.json({ user: { email: user.email } });
  });

  router.post('/logout', (req, res) => {
    sessions.end(req, res);
    res.status(204).end();
  });

  // Deletes the account with every report. The password is asked for again.
  router.delete('/me', async (req, res) => {
    const user = sessions.userOf(req);
    if (!user) throw new HttpError(401, 'Please sign in first.');
    const key = `${req.ip} ${user.email.toLowerCase()}`;
    if (perAccount.isOver(key)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    perAccount.add(key);
    if (typeof req.body?.password !== 'string' || !(await isRightPassword(req.body.password, db.userById(user.id)?.password))) throw new HttpError(403, 'The password is not right.');
    for (const id of db.scanIds(user.id)) queue.stop(id);
    db.removeUser(user.id);
    sessions.end(req, res);
    res.status(204).end();
  });
  return router;
}
