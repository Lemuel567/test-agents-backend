// Pairs of small apps for the tests: harmless code that must not be reported, next to the flaw that must still be found.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { runChecks } from '../src/engine/scan.js';
import { makeProject } from './helpers.js';

export const line = (...rows) => `${rows.join('\n')}\n`;

export async function look(files, pkg) {
  const project = makeProject(files, { pkg: pkg ? { dependencies: pkg } : null });
  const { hits, notes } = await runChecks(CODE_CHECKS, project, { project, online: false });
  assert.deepEqual(notes.filter((n) => /stopped|could not be read|not checked completely/.test(n.text ?? n)), []);
  return { hits, endpoints: project.endpoints ?? [] };
}

// sure: findings that are only to be checked by hand do not count.
export function cases(list) {
  for (const { rule, about, fine, flawed, pkg, sure } of list) {
    test(`${rule}: ${about}`, async () => {
      const shown = ({ hits }) => hits.filter((h) => h.rule === rule && !(sure && h.certainty === 'potential')).map((h) => `${h.rule} ${h.file}:${h.line} ${h.note ?? ''}`);
      for (const files of [fine].flat()) assert.deepEqual(shown(await look(files, pkg)), [], 'the harmless code is reported');
      for (const files of [flawed].flat()) assert.notDeepEqual(shown(await look(files, pkg)), [], 'the flaw is missed');
    });
  }
}
