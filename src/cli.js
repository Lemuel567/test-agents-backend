// Checks an app from the command line, without the server.
import { stat, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { loadEnvFile } from './config.js';
import { SEVERITIES } from './engine/report.js';
import { parseGithubLink, UserError } from './engine/source.js';
import { runJob } from './job.js';
import { toMarkdown } from './report/markdown.js';

const HELP = `Check an app and print what was found.

  npm run check -- ../my-app                     a folder or a ZIP file
  npm run check -- https://github.com/me/app     a public GitHub project
  npm run check -- --site https://my-app.com     a live site

Options
  --site <address>     Look at this live site, alone or together with the code
  --mine               Confirm that the site is yours or that you may check it (needed for --site)
  --local              Allow sites on this computer, such as http://localhost:3000
  --offline            Do not look up packages online
  --out <file.md>      Save the full report as Markdown
  --json <file.json>   Save the full report as JSON
  --fail-on <level>    End with exit code 1 if something at least this serious was found: ${SEVERITIES.join(', ')}
`;

async function readTarget(target) {
  const found = await stat(target).catch(() => null);
  if (found?.isDirectory()) return { folder: target };
  if (found?.isFile()) return { zip: target };
  const github = /github\.com/i.test(target) ? parseGithubLink(target) : null;
  if (github) return { github };
  throw new UserError(`"${target}" is not a folder, a ZIP file or a GitHub link.`);
}

async function main() {
  loadEnvFile();
  let given;
  try {
    given = parseArgs({ allowPositionals: true, options: { site: { type: 'string' }, mine: { type: 'boolean' }, local: { type: 'boolean' }, offline: { type: 'boolean' }, out: { type: 'string' }, json: { type: 'string' }, 'fail-on': { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  } catch (err) {
    throw new UserError(`${err.message.split('. ')[0]}.\n\n${HELP}`);
  }
  const { values, positionals } = given;
  if (values.help || (!positionals.length && !values.site)) return console.log(HELP);
  if (values['fail-on'] && !SEVERITIES.includes(values['fail-on'])) throw new UserError(`--fail-on needs one of: ${SEVERITIES.join(', ')}.`);
  if (values.site && !values.mine) throw new UserError('Add --mine to confirm that this site is yours or that you have permission to check it.');

  const job = { ...(positionals.length && (await readTarget(positionals[0]))), site: values.site };
  const report = await runJob(job, {
    online: !values.offline, allowLocal: values.local,
    onProgress: async (percent, step) => process.stderr.isTTY && process.stderr.write(`\r\u001b[K${String(percent).padStart(3)}%  ${step}`),
  });
  if (process.stderr.isTTY) process.stderr.write('\r\u001b[K');

  console.log(`\n${report.app.name}: ${report.verdict.title}${report.verdict.score === null ? '' : ` (${report.verdict.score} out of 100)`}\n${report.verdict.text}\n`);
  for (const f of report.fields) console.log(`  ${f.name.padEnd(26)} ${f.score === null ? (f.status === 'partial' ? 'no score' : 'not checked') : String(f.score).padStart(3)}${f.status === 'partial' && f.score !== null ? '  (partly checked)' : ''}`);
  console.log('');
  for (const f of report.findings) {
    const place = f.places[0];
    const where = place.file ? `${place.file}${place.line ? `:${place.line}` : ''}` : place.url ?? '';
    console.log(`${f.id}  ${f.severity.toUpperCase().padEnd(8)}  ${f.title}\n              ${[where, f.total > 1 && `and ${f.total - 1} more`, f.certainty !== 'confirmed' && f.certainty].filter(Boolean).join(', ')}`);
  }
  if (report.together.length) console.log(`\nThese flaws make each other worse:\n${report.together.map((c) => `  ${c.title} (${c.findings.map((key) => report.findings.find((f) => f.key === key).id).join(' and ')})`).join('\n')}`);
  if (report.tryouts.length) console.log(`\nThings to try yourself, because no tool can:\n${report.tryouts.map((t) => `  ${t.title}`).join('\n')}`);
  for (const n of report.notes) console.log(`\nNote: ${n}`);
  if (values.out) await writeFile(values.out, toMarkdown(report));
  if (values.json) await writeFile(values.json, JSON.stringify(report, null, 2));
  console.log(values.out ? `\nThe full report is in ${values.out}.` : '\nAdd --out report.md to save the full report, with how to fix each flaw.');
  const level = SEVERITIES.indexOf(values['fail-on']);
  if (level >= 0 && report.findings.some((f) => f.certainty !== 'potential' && SEVERITIES.indexOf(f.severity) <= level)) process.exitCode = 1;
  return undefined;
}

main().catch((err) => {
  console.error(err instanceof UserError ? err.message : err);
  process.exitCode = 2;
});
