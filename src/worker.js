// Runs one check in its own process, so that a difficult app can never slow down or stop the server.
import { UserError } from './engine/source.js';
import { runJob } from './job.js';

const send = (message) => new Promise((resolve) => process.send(message, resolve));

process.once('message', async ({ job, options }) => {
  let shown = -1;
  try {
    const report = await runJob(job, {
      ...options,
      onProgress: async (percent, step) => {
        if (percent === shown) return;
        shown = percent;
        await send({ type: 'progress', percent, step });
      },
    });
    await send({ type: 'done', report });
  } catch (err) {
    if (!(err instanceof UserError)) console.error('A check stopped:', err);
    await send({ type: 'failed', error: err instanceof UserError ? err.message : 'SENTINEL ran into a problem of its own while checking this app. Try again, or send a smaller part of it.' });
  }
  process.exit(0);
});
process.once('disconnect', () => process.exit(0));
