// Program code that SENTINEL cannot read, or hardly. The report has to say so, or finding nothing there would look like a good sign.
import serverSettings from '../project/server-settings.js';

const HARDLY = ['Rust', 'Scala', 'C/C++']; // Only searched for a few signs of trouble.
const NO_PROGRAM = ['HTML', 'CSS', 'SQL', 'Shell scripts', 'Templates'];
const READABLE = /^(html|template|css|sql|schema|terraform|docker|yaml)$/;
const SETTINGS = /(?:^|\/)(?:wp-config|configuration|config(?:\.inc)?|settings|local)\.php$/;
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const sum = (languages) => languages.reduce((n, l) => n + l.lines, 0);

// How much of the program code is in languages that are not read, or hardly.
export function unreadIn(project) {
  const programs = project.languageStats().filter((l) => !NO_PROGRAM.includes(l.name));
  const [none, few] = [programs.filter((l) => !l.isRead), programs.filter((l) => HARDLY.includes(l.name))];
  const total = sum(programs) || 1;
  // WordPress, for example, with nothing but its settings
  const isOfOthers = project.copied.some((c) => c.isSystem) && !project.files.some((f) => (f.isCode || READABLE.test(f.lang)) && !SETTINGS.test(f.path));
  return { none, few, noneShare: sum(none) / total, fewShare: sum(few) / total, isEmpty: isOfOthers || (!programs.length && !project.files.some((f) => READABLE.test(f.lang)) && !serverSettings.applies(project)) };
}

export default {
  id: 'code-unread',
  surface: 'Languages that are not fully read',
  notApplicable: 'Every language in this app is read.',
  applies: (project) => {
    const { none, few, isEmpty } = unreadIn(project);
    return isEmpty || none.length + few.length > 0;
  },
  // A little of it does not change what the rest of the report is worth.
  fields: (project) => {
    const { noneShare, fewShare, isEmpty } = unreadIn(project);
    if (isEmpty || noneShare >= 0.1) return ['security', 'privacy', 'reliability', 'performance', 'quality', 'architecture', 'testing'];
    return fewShare >= 0.1 ? ['security', 'reliability'] : [];
  },
  isEssential: (project) => {
    const { noneShare, fewShare, isEmpty } = unreadIn(project);
    return isEmpty || noneShare + fewShare >= 0.5;
  },

  async run({ project, cannot }) {
    const { none, few, noneShare, isEmpty } = unreadIn(project);
    const others = project.copied.filter((c) => c.isSystem).map((c) => c.label);
    if (isEmpty) return cannot(others.length ? `Only code that was written by others was found, such as ${list([...new Set(others)])} itself. SENTINEL checks the code that you add to it.` : 'No program code was found in a language that SENTINEL knows.');
    const says = [];
    if (none.length) says.push(`${noneShare >= 0.5 ? 'Most of this app is written in a language that SENTINEL cannot read. ' : ''}Not read: ${list(none.map((l) => `${l.name} (${l.lines} ${l.lines === 1 ? 'line' : 'lines'})`))}. Flaws in that code are not in this report.`);
    if (few.length) says.push(`${list(few.map((l) => l.name))} code is only searched for a few well-known mistakes, so much more may be wrong there than this report shows.`);
    cannot(says.join(' '));
  },
};

