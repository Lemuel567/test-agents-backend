// The report as a Markdown file. Everything that comes from the checked app is escaped, so it can never change the report itself.
import { AI_CHECK } from '../ai/answers.js';

const SEVERITY = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };
const CERTAINTY = { confirmed: 'Confirmed (seen directly)', likely: 'Likely (strong evidence)', potential: 'Potential (please check by hand)' };
const BY_AI = { confirmed: 'Found by an AI model', likely: 'Likely (found by an AI model, which agreed when it looked a second time)', potential: 'Potential (found by an AI model, which could not confirm it, so please check by hand)' };
const STATUS = { checked: 'Checked', partial: 'Partly checked', failed: 'Could not run', 'not-applicable': 'Does not apply' };
const SHOWN = 10;

const text = (value) => String(value ?? '').replace(/\s+/g, ' ').replace(/[\\`*_{}[\]<>#|~]/g, '\\$&').trim();
const code = (value) => {
  const one = String(value ?? '').replace(/\s+/g, ' ').trim();
  const ticks = '`'.repeat(Math.max(0, ...(one.match(/`+/g) ?? []).map((t) => t.length)) + 1);
  return `${ticks}${/^`|`$/.test(one) ? ` ${one} ` : one}${ticks}`;
};
const block = (value) => {
  const fence = '`'.repeat(Math.max(3, ...(value.match(/`+/g) ?? []).map((t) => t.length + 1)));
  return `${fence}\n${value}\n${fence}`;
};
const cell = (value) => text(value).replace(/\n/g, ' ');
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const day = (iso) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : 'unknown');

function placeLine(p) {
  const where = p.file ? `${code(p.file)}${p.line ? `, line ${p.line}` : ''}` : p.url ? `${code(p.url)}${p.line > 1 ? `, line ${p.line}` : ''}` : 'The whole project';
  return `${where}${p.note ? `: ${text(p.note)}` : ''}${p.second ? `. An AI model looked at this too and ${p.second.agrees ? 'agrees' : 'has doubts'}: ${text(p.second.reason)}` : ''}`;
}

const said = (learned) => `SENTINEL learned this from people's answers: this kind of finding was ${learned.from === 'potential' ? `right in ${learned.right}` : `wrong in ${learned.all - learned.right}`} of ${plural(learned.all, 'app')}.`;

function finding(f, isLive, answer) {
  const lines = [`### ${f.id}: ${text(f.title)}`, ''];
  lines.push(`- **Severity:** ${SEVERITY[f.severity]}${f.cvss ? ` (CVSS ${f.cvss.score.toFixed(1)}, ${code(f.cvss.vector)})` : ''}`);
  lines.push(`- **Confidence:** ${answer === 'right' ? 'Confirmed by a person' : (f.check === AI_CHECK ? BY_AI : CERTAINTY)[f.certainty]}${f.learned ? `. ${said(f.learned)}` : ''}`);
  const category = [f.owasp && `OWASP ${f.owasp}`, f.cwe, f.wcag && `WCAG ${f.wcag}`].filter(Boolean).join(', ');
  if (category) lines.push(`- **Category:** ${category}`);
  lines.push(`- **Affected:** ${plural(f.total, 'place')}`, '');
  lines.push('**Description and impact**', '', text(f.why), '');
  const first = f.places[0];
  const see = first?.file ? `Open ${code(first.file)}${first.line ? ` at line ${first.line}` : ''}.` : first?.url ? `Open ${code(first.url)}${isLive ? ' and look at the element or header named below' : ''}.` : 'Look at the list of files in the project.';
  lines.push('**How to see it**', '', `1. ${see}`);
  if (first?.note) lines.push(`2. ${text(first.note)}`);
  lines.push('');
  lines.push('**Evidence**', '');
  for (const p of f.places.slice(0, SHOWN)) lines.push(`- ${placeLine(p)}`);
  if (f.total > SHOWN) lines.push(`- and ${plural(f.total - Math.min(SHOWN, f.places.length), 'more place')}`);
  const shown = f.places.find((p) => p.code?.lines.some((l) => l.trim()));
  if (shown) lines.push('', block(shown.code.lines.map((l, i) => `${String(shown.code.from + i).padStart(5)}  ${l}`).join('\n')));
  else if (first?.element) lines.push('', block(first.element));
  lines.push('', '**How to fix it**', '', text(f.fix));
  if (f.example) lines.push('', block(f.example));
  if (f.links?.length) lines.push('', '**References**', '', ...f.links.map((l) => `- [${text(l.title)}](${encodeURI(l.url).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))})`));
  return lines.join('\n');
}

export function toMarkdown(report) {
  const { app, verdict, counts, fields, coverage } = report;
  const findings = report.findings.filter((f) => !report.hidden.includes(f.key));
  const hidden = report.findings.filter((f) => report.hidden.includes(f.key));
  const out = [`# Report: ${text(app.name)}`, '', `Made by SENTINEL on ${day(report.finishedAt)}.`, ''];

  out.push('## Executive summary', '', `**${text(verdict.title)}**${verdict.score === null ? '' : ` (${verdict.score} out of 100)`}. ${text(verdict.text)}`, '');
  const target = [app.files && `${plural(app.files, 'file')} with ${plural(app.lines, 'line')} of code`, app.site && `the live site ${code(app.site.url)}`].filter(Boolean).join(' and ');
  out.push(`- **Checked:** ${target || 'nothing'}`);
  if (app.languages.length) out.push(`- **Languages:** ${app.languages.map((l) => text(l.name)).join(', ')}${app.frameworks.length ? `. **Built with:** ${app.frameworks.map(text).join(', ')}` : ''}`);
  out.push(`- **When:** ${day(report.startedAt)} to ${day(report.finishedAt)}`);
  out.push(`- **Findings:** ${Object.entries(counts).map(([s, n]) => `${n} ${SEVERITY[s].toLowerCase()}`).join(', ')}`, '');
  const top = findings.filter((f) => (f.certainty !== 'potential' || report.answers?.[f.key] === 'right') && /critical|high|medium/.test(f.severity)).slice(0, 5);
  if (top.length) out.push('**The biggest risks**', '', ...top.map((f, i) => `${i + 1}. **${text(f.title)}.** ${text(f.why)}`), '');

  const change = report.comparison;
  if (change) {
    out.push('## Since the last report', '', `- **Fixed:** ${change.fixed.length ? change.fixed.map((f) => text(f.title)).join('; ') : 'nothing yet'}`, `- **New:** ${change.added.length ? change.added.map((f) => `${text(f.title)} (${f.id})`).join('; ') : 'nothing'}`, `- **Still there:** ${change.remaining.length}`);
    if (change.unknown.length) out.push(`- **Could not be checked again:** ${change.unknown.map((f) => text(f.title)).join('; ')}`);
    out.push('');
  }

  out.push('## The 12 fields', '', '| Field | Score | Critical | High | Medium | Low | Info |', '|---|---|---|---|---|---|---|');
  for (const f of fields) out.push(`| ${cell(f.name)} | ${f.score === null ? (f.status === 'partial' ? 'No score' : 'Not checked') : `${f.score}${f.status === 'partial' ? ' (partly checked)' : ''}`} | ${Object.values(f.counts).join(' | ')} |`);
  out.push('');

  if (report.together.length) {
    out.push('## Flaws that make each other worse', '', 'Each of these flaws is bad on its own. Together they are worse. Fixing one of them already breaks the chain.', '');
    for (const c of report.together) out.push(`- **${text(c.title)}.** ${text(c.why)} Found here: ${c.findings.map((key) => findings.find((f) => f.key === key)).map((f) => `${text(f.title)} (${f.id})`).join(' and ')}.`);
    out.push('');
  }

  out.push('## Findings', '');
  if (!findings.length) out.push('Nothing was found in what could be checked. That does not prove there are no flaws.', '');
  for (const f of findings) out.push(finding(f, Boolean(app.site), report.answers?.[f.key]), '');

  if (hidden.length) out.push('## Left out by a person', '', 'These do not count in the scores.', '', ...hidden.map((f) => `- ${f.id}: ${text(f.title)} (${SEVERITY[f.severity]}, ${plural(f.total, 'place')}). ${report.answers?.[f.key] === 'wrong' ? 'This is wrong' : 'This is fine in this app'}.`), '');

  if (report.endpoints.length) {
    const login = { yes: 'Yes', no: 'No', public: 'Meant to be public', unknown: 'Not clear' };
    out.push('## Server addresses found in the code', '', '| Method | Address | Login needed | Where |', '|---|---|---|---|');
    for (const e of report.endpoints.slice(0, 200)) out.push(`| ${cell(e.method)} | ${cell(e.path)} | ${login[e.login] ?? 'Not clear'} | ${cell(e.file)}, line ${e.line} |`);
    if (report.endpointsTotal > 200) out.push('', `And ${report.endpointsTotal - 200} more.`);
    out.push('');
  }

  out.push('## Coverage', '', `| What was looked at | ${fields.map((f) => cell(f.name)).join(' | ')} | Result |`, `|---|${fields.map(() => '---|').join('')}---|`);
  for (const c of coverage) out.push(`| ${cell(c.surface)} | ${fields.map((f) => (c.fields.includes(f.id) ? (c.status === 'checked' ? 'Yes' : c.status === 'partial' ? 'Partly' : 'No') : '')).join(' | ')} | ${STATUS[c.status]}${c.why ? `: ${cell(c.why)}` : ''} |`);
  out.push('');

  out.push('## How it was checked', '', 'SENTINEL reads the code and looks at live pages like a visitor would. It never runs the app, never attacks it and never sends forms. Package names and versions were compared with public databases of known problems. Secrets are masked in this report.', '');
  if (coverage.some((c) => c.id === AI_CHECK && c.status !== 'not-applicable')) out.push('With permission, an AI model read the code as well. Passwords, keys and addresses of people were hidden from it first. Every line that it points to was looked up in the app, but its conclusions can be wrong.', '');
  if (app.leftOut?.folders.length || app.leftOut?.files.length) {
    out.push('Left out, because it is not code written for this app:', '');
    for (const f of app.leftOut.folders) out.push(`- ${code(`${f.path}/`)} (${plural(f.files, 'file')})`);
    for (const f of app.leftOut.files) out.push(`- ${code(f.path)}: ${text(f.reason)}`);
    if (app.leftOut.moreFiles) out.push(`- and ${plural(app.leftOut.moreFiles, 'more file')}`);
    out.push('');
  }

  if (report.tryouts?.length) {
    out.push('## Try these yourself', '', 'Some flaws only show up when a person uses the app. These tests fit your app. Use a copy with made-up accounts, not the one your customers use.', '');
    let part = null;
    for (const t of report.tryouts) {
      if (t.part !== part) out.push(`### ${text(t.part)}`, '');
      part = t.part;
      out.push(`**${text(t.title)}**`, '', ...t.steps.map((s, i) => `${i + 1}. ${text(s)}`), '', `This should happen: ${text(t.good)}`, '');
      if (t.places.length) out.push(`Addresses: ${t.places.map((p) => code(p.address)).join(', ')}`, '');
    }
  }

  out.push('## Not tested', '', 'No tool can find every flaw. These need a person:', '');
  for (const f of fields) for (const l of f.limits) out.push(`- **${text(f.name)}:** ${text(l)}`);
  for (const n of report.notes) out.push(`- ${text(n)}`);
  return `${out.join('\n')}\n`;
}
