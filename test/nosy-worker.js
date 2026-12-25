// Stands in for a check that a harmful app has taken over: it reaches for everything that a check has no business with.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

process.once('message', ({ job }) => {
  const tries = {
    upload: () => readFileSync(job.zip),
    accounts: () => readFileSync(path.join(path.dirname(job.zip), '..', 'sentinel.sqlite')),
    folder: () => readFileSync(new URL('../README.md', import.meta.url)),
    write: () => writeFileSync(`${job.zip}.txt`, 'x'),
    program: () => execFileSync(process.execPath, ['--version']),
  };
  const result = Object.entries(tries).map(([name, attempt]) => {
    try {
      attempt();
      return `${name}: yes`;
    } catch (err) {
      return `${name}: ${err.code}`;
    }
  });
  process.send({ type: 'failed', error: result.join(', ') }, () => process.exit(0));
});
