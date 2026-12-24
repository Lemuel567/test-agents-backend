// SENTINEL reads its own code, which must be free of the flaws it looks for in others.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { RULES } from '../src/rules/index.js';
import { runChecks } from '../src/engine/scan.js';
import { projectFromFolder } from '../src/engine/source.js';

test('SENTINEL finds no serious flaw in itself', async () => {
  const project = await projectFromFolder(fileURLToPath(new URL('..', import.meta.url)));
  const { hits } = await runChecks(CODE_CHECKS, project, { project, online: false });
  const serious = hits.filter((h) => h.file?.startsWith('src/') && !/^(?:info|low)$/.test(h.severity ?? RULES[h.rule].severity) && h.rule !== 'complex-function');
  assert.deepEqual(serious.map((h) => `${h.rule} ${h.certainty} ${h.file ?? ''}:${h.line ?? ''} ${h.note ?? ''}`), []);
});
