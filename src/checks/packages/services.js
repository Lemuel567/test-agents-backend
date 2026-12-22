// Talks to the public package registries. Only package names and versions are sent, never code.
export const SERVICES = {
  npm: process.env.SENTINEL_NPM_URL || 'https://registry.npmjs.org',
  pypi: process.env.SENTINEL_PYPI_URL || 'https://pypi.org',
  osv: process.env.SENTINEL_OSV_URL || 'https://api.osv.dev',
  osvFiles: process.env.SENTINEL_OSV_FILES_URL || 'https://osv-vulnerabilities.storage.googleapis.com',
};

export class NoAnswer extends Error {}

const MAX_BYTES = 30_000_000;

// Returns parsed JSON, or null for "not found". Throws NoAnswer when the service cannot be reached.
export async function getJson(url, { body, accept = 'application/json', signal, tries = 2 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { accept, 'user-agent': 'sentinel-checker', ...(body && { 'content-type': 'application/json' }) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.any([AbortSignal.timeout(25_000), ...(signal ? [signal] : [])]),
      });
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new NoAnswer(`answer ${response.status}`);
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > MAX_BYTES) throw new NoAnswer('the answer was too large');
        chunks.push(chunk);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch (err) {
      last = err;
      if (signal?.aborted) break;
      if (i + 1 < tries) await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw last instanceof NoAnswer ? last : new NoAnswer(last?.cause?.code ?? last?.message ?? 'no answer');
}

// Runs a job for every item, a few at a time. Results keep their order. A failed job gives null.
export async function eachOf(items, limit, job, onError = () => {}) {
  const results = new Array(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await job(items[i], i);
      } catch (err) {
        onError(err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
