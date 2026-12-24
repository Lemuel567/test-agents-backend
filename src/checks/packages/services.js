// Talks to the public package registries. Only package names and versions are sent, never code.
// Read when they are used, because the .env file is loaded after this file.
export const SERVICES = {
  get npm() { return process.env.SENTINEL_NPM_URL || 'https://registry.npmjs.org'; },
  get pypi() { return process.env.SENTINEL_PYPI_URL || 'https://pypi.org'; },
  get osv() { return process.env.SENTINEL_OSV_URL || 'https://api.osv.dev'; },
  get osvFiles() { return process.env.SENTINEL_OSV_FILES_URL || 'https://osv-vulnerabilities.storage.googleapis.com'; },
  get maven() { return process.env.SENTINEL_MAVEN_URL || 'https://repo1.maven.org/maven2'; },
  // Google keeps a copy of Maven Central, for when that does not answer.
  get mavenCopy() { return process.env.SENTINEL_MAVEN_URL ? null : 'https://maven-central.storage-download.googleapis.com/maven2'; },
};

export class NoAnswer extends Error {}

async function* piecesOf(body, max) {
  let size = 0;
  for await (const piece of body) {
    size += piece.length;
    if (size > max) throw new NoAnswer('the answer was too large');
    yield piece;
  }
}

// Asks a service, and lets `take` read the answer piece by piece. Gives null for "not found", and throws NoAnswer when it cannot be reached.
async function ask(url, take, { body, accept = 'application/json', signal, tries = 2, seconds = 25, max = 30_000_000 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { accept, 'user-agent': 'sentinel-checker', ...(body && { 'content-type': 'application/json' }) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.any([AbortSignal.timeout(seconds * 1000), ...(signal ? [signal] : [])]),
      });
      if (!response.ok) await response.body?.cancel();
      if (response.status === 404) return null;
      if (!response.ok) throw new NoAnswer(`answer ${response.status}`);
      return await take(piecesOf(response.body, max));
    } catch (err) {
      last = err;
      if (signal?.aborted) break;
      if (i + 1 < tries) await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw last instanceof NoAnswer ? last : new NoAnswer(last?.cause?.code ?? last?.message ?? 'no answer');
}

const whole = async (pieces) => Buffer.concat(await Array.fromAsync(pieces)).toString('utf8');
export function getJson(url, options) {
  return ask(url, async (pieces) => JSON.parse(await whole(pieces)), options);
}
export function getText(url, options) {
  return ask(url, whole, { accept: '*/*', max: 5_000_000, ...options });
}

// Remembers up to `max` answers for a day, so that apps with the same packages do not ask twice. "Not found" and failures are not kept.
export function remember(max, ask) {
  const kept = new Map();
  return (key, ...rest) => {
    const known = kept.get(key);
    if (known && Date.now() - known.since < 86_400_000) return known.answer;
    const answer = ask(key, ...rest);
    kept.delete(key);
    kept.set(key, { answer, since: Date.now() });
    if (kept.size > max) kept.delete(kept.keys().next().value);
    answer.then((a) => a ?? kept.delete(key), () => kept.delete(key));
    return answer;
  };
}

// Every version of an npm package. Its record can be 40 MB large, so it is searched while it comes in and never kept.
export function npmVersions(url, options) {
  return ask(url, async (pieces) => {
    const found = new Set();
    const decoder = new TextDecoder();
    let rest = '';
    for await (const piece of pieces) {
      rest += decoder.decode(piece, { stream: true });
      for (const m of rest.matchAll(/"version"\s*:\s*"(\d[^"]{0,80})"/g)) found.add(m[1]);
      rest = rest.slice(-120);
    }
    return [...found];
  }, { accept: 'application/vnd.npm.install-v1+json', seconds: 60, max: 200_000_000, ...options });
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
