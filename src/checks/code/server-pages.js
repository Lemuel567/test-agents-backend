// Pages that mix HTML with program code (JSP, ASPX and ERB). Each becomes one function, line for line, so that the same checks can read them.
import { SourceFile } from '../../engine/project.js';
import { closer } from '../text/reading.js';

const KINDS = [
  [/\.jsp[xf]?$/i, 'java'],
  [/\.(?:aspx|ascx|master)$/i, 'csharp'],
  [/\.(?:erb|rhtml)$/i, 'ruby'],
];
const kindOf = (path) => KINDS.find(([pattern]) => pattern.test(path))?.[1] ?? null;
export const isServerPage = (file) => Boolean(kindOf(file.path)) && /<%|\$\{/.test(file.text);

// <%! members %>, <%= shown %>, <% code %>, and ${shown} in JSP.
const OPEN = /<%(!|@|==|=|#|:|\$|--|-|%)?|<script\b[^<>]{0,300}?\brunat\s*=\s*["']?server\b[^<>]{0,300}>|\$\{([^{}]*)\}/gi;
function* partsOf(text) {
  const next = { code: closer(text, /%>/g), note: closer(text, /--%>/g), script: closer(text, /<\/script\s*>/gi) };
  let done = 0;
  for (const m of text.matchAll(OPEN)) {
    if (m.index < done) continue;
    const from = m.index + m[0].length;
    const isCode = m[0].startsWith('<%');
    const note = m[1] === '--' ? next.note(from) : null;
    const end = m[2] !== undefined ? { index: from, stop: from } : note ?? next[isCode ? 'code' : 'script'](from);
    if (!end) continue;
    done = end.stop;
    const inside = text.slice(from, end.index).replace(isCode ? /-$/ : /$/, '');
    yield { index: m.index, whole: text.slice(m.index, end.stop), mark: note ? '#' : m[1], code: isCode ? inside : undefined, shown: m[2], members: isCode || m[2] !== undefined ? undefined : inside };
  }
}
const newlines = (text) => text.replace(/[^\n]/g, '');

// Every shape has the same parts: where the function starts and ends, how a shown value looks, and how code ends.
const SHAPES = {
  java: {
    start: (name) => `class ${name} extends HttpJspBase { /* text/html */`,
    open: (n) => ` void showPage${n}(HttpServletRequest request, HttpServletResponse response, HttpSession session, ServletContext application, JspWriter out) throws Exception { `,
    close: ' } ',
    end: '}',
    show: (code) => `out.print(${code});`,
    run: (code) => ` ${code} `,
  },
  csharp: {
    start: (name) => `partial class ${name} : System.Web.UI.Page {`,
    open: (n) => ` void ShowPage${n}() { `,
    close: ' } ',
    end: '}',
    show: (code) => `Response.Write(${code});`,
    run: (code) => ` ${code} `,
  },
  ruby: {
    start: (name) => `class ${name}; `,
    open: (n) => `def show_page${n}; `,
    close: '; end; ',
    end: ' end',
    show: (code) => (/\bdo\s*(?:\|[^|]*\|)?\s*$/.test(code) ? `${code};` : `raw(${code});`),
    run: (code) => `${code}; `,
  },
};

// Returns a file that holds only the code of a page, or null when there is none.
export function codeOfPage(file, project) {
  const lang = kindOf(file.path);
  if (lang === 'csharp' && (/<%@[^%]*\bLanguage\s*=\s*["']?VB/i.test(file.text) || /CodeBehind\s*=\s*["'][^"']*\.vb["']/i.test(file.text))) return null;
  const shape = SHAPES[lang];
  // Rails cleans what <%= %> shows. A plain ERB page, as Sinatra uses, does not.
  const isRails = lang === 'ruby' && (/(^|\/)app\/views\//.test(file.path) || /\brails\b/.test(project.packageText));
  const name = (lang === 'csharp' && /\bInherits\s*=\s*["']([\w.]+)["']/i.exec(file.text)?.[1].split('.').at(-1)) || `Page_${file.name.replace(/\W+/g, '_')}`;
  let out = shape.start(name);
  let inside = false; // Whether the function that shows the page is open
  let depth = 0; // Blocks that are open: <% if (x) { %>
  let count = 0;
  let last = 0;
  let found = false;
  const enter = () => {
    if (inside) return;
    out += shape.open(count++ || '');
    inside = true;
  };
  const member = (code) => { // Fields and functions of the page
    if (depth > 0) return newlines(code);
    if (inside) out += shape.close;
    inside = false;
    return ` ${code} `;
  };
  // A comment ends with the code it is in, not with the line: <% // like this %>
  const REST = lang === 'ruby' ? /^((?:[^"'#\n]|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')*)#[^\n]*$/ : /^((?:[^"'/\n]|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/(?!\/))*)\/\/[^\n]*$/;
  const withoutEnd = (code) => {
    const cut = code.lastIndexOf('\n') + 1;
    return code.slice(0, cut) + code.slice(cut).replace(REST, '$1');
  };
  const add = (code) => {
    found = true;
    if (lang !== 'ruby') for (const c of code.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\/\/[^\n]*/g, '')) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
    return code;
  };
  for (const { index, whole, mark, code, members, shown } of partsOf(file.text)) {
    out += newlines(file.text.slice(last, index));
    last = index + whole.length;
    if (members !== undefined) out += lang === 'csharp' ? newlines(whole.slice(0, whole.indexOf('>'))) + member(add(members)) : newlines(whole);
    else if (shown !== undefined) {
      const value = lang === 'java' ? shownByJsp(file.text, index, shown) : null;
      if (value) {
        enter();
        out += shape.show(add(value));
      }
      out += newlines(whole);
    } else if (code === undefined || /^[@#$%:]$/.test(mark ?? '') || !code.trim()) out += newlines(whole);
    else if (mark === '!' && lang === 'java') {
      const text = member(code); // Closes the function first
      out += add(text);
    } else {
      enter();
      const isShown = mark === '=' || mark === '==';
      const plain = withoutEnd(code);
      out += isShown && (lang !== 'ruby' || mark === '==' || !isRails) ? shape.show(add(plain.trimEnd().replace(/;$/, ''))) + newlines(plain.slice(plain.trimEnd().length)) : shape.run(add(plain));
    }
  }
  if (!found) return null;
  if (inside) out += '} '.repeat(Math.max(0, Math.min(depth, 20))) + shape.close;
  const page = new SourceFile(file.path, out + shape.end + newlines(file.text.slice(last)), { isMade: true });
  page.lang = lang;
  page.isPage = true;
  return page;
}

// ${param.name} is shown as it is. Inside a tag such as <c:out value="${…}"/> it is up to the tag.
function shownByJsp(text, at, code) {
  const open = Math.max(0, at - 2000) + text.slice(Math.max(0, at - 2000), at).lastIndexOf('<');
  const tag = text[open] === '<' && !text.slice(open, at).includes('>') ? /^<(\w+:\w+)\b/.exec(text.slice(open, open + 60))?.[1] : null;
  if (tag && !(tag === 'c:out' && /escapeXml\s*=\s*["']false/i.test(text.slice(open, text.indexOf('>', at) + 1)))) return null;
  const m = /^\s*(?:(param|paramValues|header|cookie|requestScope|sessionScope|pageScope|applicationScope)(?:\.(\w+)|\[\s*["']([\w-]+)["']\s*\])|(\w+))((?:\.\w+(?:\(\))?)*)\s*$/.exec(code);
  if (!m) return null;
  const name = m[2] ?? m[3] ?? m[4];
  if (/^param/.test(m[1] ?? '')) return `request.getParameter("${name}")`;
  if (m[1] === 'header') return `request.getHeader("${name}")`;
  if (m[1] === 'cookie') return `request.getCookies()`;
  if (name === 'pageContext') return /request\.(queryString|requestURI|requestURL)/.test(m[5]) ? 'request.getQueryString()' : null;
  const rest = m[5].split('.').filter(Boolean).map((p) => (p.endsWith('()') ? `.${p}` : `.get${p[0].toUpperCase()}${p.slice(1)}()`)).join('');
  return `request.getAttribute("${name}")${rest}`;
}
