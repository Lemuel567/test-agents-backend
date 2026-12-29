// Signs of the code that stand in the text of a React page: people see them, or the page is not built at all.
//   <p>Hello</p>}      {items.map(row)};      // TODO: show the total

const STRAY = /Unexpected token\b.{0,20}\bDid you mean\b.{0,40}(?:&gt;|&rbrace;|\{["']\}["']\}|\{["']>["']\})/;
const OUTSIDE_TEXT = ['next', '@vitejs/plugin-react-swc', '@swc/core', 'rolldown-vite', '@rspack/core', 'parcel', 'react-native', 'expo'];
const WITH_BABEL = ['react-scripts', 'babel-loader', '@babel/core', '@babel/preset-react', 'gatsby'];

/** The bracket that a script fails at: { sign, at, line }, or null when something else is wrong with it. */
export function strayIn(failure, code) {
  if (!STRAY.test(failure.message)) return null;
  let start = 0;
  for (let line = 1; line < failure.line; line++) start = code.indexOf('\n', start) + 1;
  // Not every reader counts the first place of a line as 1.
  const at = [failure.column - 1, failure.column, failure.column - 2].map((c) => start + c).find((i) => /[}>]/.test(code[i] ?? ''));
  return at === undefined ? null : { sign: code[at], at, line: failure.line };
}

/** Vite 8, Next.js and TypeScript refuse such a page. Babel and older versions of Vite draw the sign. */
export function drawsStrays(file, project) {
  if (/\.tsx?$/.test(file.path) || project.hasPackage(...OUTSIDE_TEXT)) return false;
  const vite = project.majorVersion('vite', file.path);
  return vite === null ? file.lang === 'html' || project.hasPackage(...WITH_BABEL) : vite < 8;
}

/** What to report about one of them. An arrow in a text, Home > Shop, belongs there when it is drawn. */
export function aboutStray({ sign, at, line }, code, isDrawn) {
  if (!isDrawn) return { rule: 'syntax-error', line, note: `A "${sign}" too many stands in the text of the page` };
  if (sign === '>' && code[at - 1] !== '>') return null;
  return { rule: 'stray-sign', line, note: `People see a "${sign}" on the page` };
}

const AS_NOTE = { title: 'A note for developers is shown on the page', why: 'Between the parts of a page, // does not start a note. React takes the line as text and shows it to everybody.', fix: 'Write the note in curly brackets, or delete it.', example: '{/* TODO: show the total */}' };

export function straySignRules({ hit }) {
  return {
    JSXText(node) {
      const { value, parent } = node;
      if (/^(?:code|pre|kbd|samp|style|script|Code|CodeBlock|SyntaxHighlighter|Trans)$/.test(parent.openingElement?.name?.name ?? '')) return;
      const line = (index) => ({ loc: { start: { line: node.loc.start.line + value.slice(0, index).split('\n').length - 1 } } });
      const comment = /(?:^|\n)[ \t]*(\/\/(?![ \t]*\S*\.\w{2,}\/)[ \t]*[^\s/][^\n]{0,200})/.exec(value);
      if (comment) hit('stray-sign', line(comment.index + comment[0].indexOf('//')), 'likely', `People see "${comment[1].trim().slice(0, 60)}"`, null, AS_NOTE);
      // {items.map(row)}; and <Card />);
      const after = parent.children[parent.children.indexOf(node) - 1];
      const alone = parent.children.at(-1) === node ? /^([;)][;)}\]]*)[ \t]*(?:\n|$)/ : /^([;)][;)}\]]*)[ \t]*\n/; // At the end of its line
      const signs = after && after.type !== 'JSXText' ? alone.exec(value)?.[1] : null;
      const isClosed = signs?.includes(')') && parent.children.some((c) => c.type === 'JSXText' && c.value.includes('('));
      if (signs && !isClosed) hit('stray-sign', line(0), 'likely', `People see "${signs}" on the page`);
    },
  };
}
