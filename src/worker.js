// Runs one check in its own process, so that a difficult app can never slow down or stop the server.
import { deserialize, serialize } from 'node:v8';
import { askTheServer } from './ai/line.js';
import { UserError } from './engine/source.js';
import { setTime } from './engine/time.js';
import { runJob } from './job.js';

const MOST_PER_PART = 2 * 1024 * 1024; // Bytes. The server keeps these, and an app made to have millions of flaws should not fill its memory.
const send = (message) => new Promise((resolve) => process.send(message, resolve));

process.once('message', async ({ job, options: { time, earlier, ai, ...options } }) => {
  let shown = null;
  setTime(time);
  // As long as these arrive, the check that is running is not stuck.
  setInterval(() => process.send({ type: 'alive' }, () => {}), 5000).unref();
  try {
    const report = await runJob(job, {
      ...options,
      ai: ai && { ...ai, ask: askTheServer((message) => process.send(message)) },
      earlier: earlier && { ...earlier, parts: earlier.parts.map((packed) => deserialize(packed)) },
      onProgress: async (percent, step, check = null) => {
        if (shown === `${percent} ${check}`) return;
        shown = `${percent} ${check}`;
        await send({ type: 'progress', percent, step, check });
      },
      // If a later check runs out of memory, the next attempt goes on from here.
      onPart: async (part) => {
        try {
          const packed = serialize(part);
          if (packed.length <= MOST_PER_PART) await send({ type: 'part', id: part.id, packed });
        } catch (err) {
          console.error(`What the check "${part.id}" found could not be handed over:`, err);
        }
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
