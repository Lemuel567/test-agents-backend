// Runs checks on small made-up apps held in memory.
import { Project } from '../src/engine/project.js';

export function makeProject(files, { origin = 'zip', assets = [], pkg = { dependencies: { express: '^4.18.0', mongoose: '^8.0.0' } } } = {}) {
  const texts = Object.entries(files).map(([path, text]) => ({ path, text }));
  if (pkg && !('package.json' in files)) texts.push({ path: 'package.json', text: JSON.stringify(pkg, null, 2) });
  return new Project({ name: 'sample', origin, texts, assets });
}

export async function runCheck(check, project, extra = {}) {
  const hits = [];
  await check.run({ project, report: (h) => hits.push(h), note() {}, cannot() {}, progress: async () => {}, fact() {}, ...extra });
  return hits;
}

export const rulesOf = (hits) => [...new Set(hits.map((h) => h.rule))].sort();
