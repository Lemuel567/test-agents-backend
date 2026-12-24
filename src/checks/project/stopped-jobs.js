// GitHub jobs that can no longer run, because they ask for a machine or a step that GitHub has switched off.
import { parse } from 'yaml';

// The machines that are left: https://github.com/actions/runner-images#available-images
const OLD_MACHINE = /^(?:ubuntu-(?:16|18|20)\.04|macos-(?:10\.15|1[1-4])(?:-(?:large|xlarge))?|windows-(?:2016|2019))$/i;
// https://github.com/orgs/community/discussions/142581 (artifacts)
// https://github.blog/changelog/2024-12-05-notice-of-upcoming-releases-and-breaking-changes-for-github-actions/ (cache)
const OLD_STEP = /^\s*(?:-\s+)?uses:\s*["']?(actions\/(?:(?:upload|download)-artifact@v[1-3](?:\.[\d.]+)?|cache(?:\/\w+)?@(?:v[12](?:\.[\d.]+)?|v3\.[0-3](?:\.\d+)?|v4\.[01](?:\.\d+)?)))["']?\s*(?:#.*)?$/;
const LIMIT = 200_000; // Characters

export function findStoppedJobs(file, hit) {
  const machines = machinesIn(file.text);
  file.lines.forEach((text, i) => {
    if (/^\s*(?:#|(?:-\s+)?(?:name|if|run|key)\s*:)/.test(text)) return;
    const step = OLD_STEP.exec(text)?.[1];
    if (step) hit('job-cannot-run', i + 1, 'confirmed', `GitHub no longer runs ${step}`);
    const words = text.split(/[\s,'"[\]{}#]+/);
    const gone = machines.filter((name) => words.includes(name));
    if (gone.length) hit('job-cannot-run', i + 1, 'confirmed', `GitHub no longer has a machine called ${gone.join(' or ')}`);
  });
}

// The machines from the past that the jobs ask for, also through a list of them: runs-on: ${{ matrix.os }}
function machinesIn(text) {
  if (text.length > LIMIT) return [];
  let flow;
  try {
    flow = parse(text, { logLevel: 'silent' });
  } catch {
    return [];
  }
  const found = new Set();
  for (const job of Object.values(flow?.jobs ?? {})) {
    const asked = [job?.['runs-on']?.labels ?? job?.['runs-on'] ?? []].flat().map(String);
    if (asked.includes('self-hosted')) continue; // Their own machines have names of their own.
    const matrix = job?.strategy?.matrix;
    for (const label of asked) {
      const name = /^\$\{\{\s*matrix\.([\w-]+)/.exec(label)?.[1];
      const values = name ? [matrix?.[name], ...[matrix?.include ?? []].flat().map((x) => x?.[name])].flat() : [label];
      // { name: Linux, image: ubuntu-20.04 }
      for (const value of values.flatMap((v) => (v && typeof v === 'object' ? Object.values(v) : [v]))) if (typeof value === 'string' && OLD_MACHINE.test(value)) found.add(value);
    }
  }
  return [...found];
}
