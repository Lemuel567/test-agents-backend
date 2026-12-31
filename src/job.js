// One complete check, from the app that was handed in to the finished report. Used by the server and the command line.
import { readFile } from 'node:fs/promises';
import { readWithAi } from './ai/reader.js';
import { buildReport } from './engine/report.js';
import { scanApp } from './engine/scan.js';
import { parseAddress } from './engine/net.js';
import { openSite, unreachableSite } from './engine/site.js';
import { projectFromFolder, projectFromGithub, projectFromZip, UserError } from './engine/source.js';

// job: { zip | folder | github, site, name, previous }
// lessons: what SENTINEL learned from people's answers, and uses
// maxZip: how large the code from GitHub may be, in bytes
// earlier, onPart: what an earlier attempt found, and who gets what this one finds. See scan.js.
// ai: only when the person allowed an AI model to read this app. { ask, room, most, isBrief, end }, see ai/reader.js
export async function runJob(job, { onProgress = async () => {}, signal, online = true, allowLocal = false, skip, earlier, onPart, lessons, maxZip, ai = null } = {}) {
  const startedAt = new Date().toISOString();
  let project = null;
  let site = null;
  try {
    if (job.zip) {
      await onProgress(1, 'Opening the ZIP');
      project = await projectFromZip(await readFile(job.zip), { name: job.name });
    } else if (job.folder) {
      await onProgress(1, 'Reading the files');
      project = await projectFromFolder(job.folder, { name: job.name });
    } else if (job.github) {
      await onProgress(1, 'Getting the code from GitHub');
      project = await projectFromGithub(job.github, { signal, maxZip });
    }
    if (job.site) {
      await onProgress(project ? 4 : 1, 'Opening the site');
      site = await openSite(job.site, { allowLocal, signal }).catch((err) => {
        if (!project || !(err instanceof UserError) || !parseAddress(job.site)) throw err;
        return unreachableSite(job.site, err.message);
      });
    }
    const share = ai ? 0.5 : 0.92;
    const result = await scanApp({ project, site }, { online, allowLocal, skip, earlier, onPart, signal, onProgress: (percent, step, check) => onProgress(Math.round(6 + percent * share), step, check) });
    if (ai) {
      const read = await readWithAi({
        ...ai, project, site, hits: result.hits, skip, signal, earlier: job.previous?.findings ?? [],
        progress: (part) => onProgress(Math.round(56 + part * 42), 'An AI model is reading the app', 'ai-reader'),
      });
      result.hits = read.hits;
      result.runs.push(read.run);
      result.notes.push(...read.notes);
    }
    await onProgress(99, 'Writing the report');
    return buildReport({ name: job.name ?? project?.name ?? site.host, project, site, ...result, startedAt, previous: job.previous ?? null, lessons });
  } finally {
    site?.close();
  }
}
