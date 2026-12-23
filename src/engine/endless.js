// Shortens what nobody types by hand and what makes a search take minutes: pictures and fonts inside the code, endless spaces and endless empty lines.
const DATA_KEPT = 400;
const SPACES_KEPT = 200;
const LINES_KEPT = 100;
const ENDLESS = /(?<![\w+/=%.-])[\w+/=%.-]{3000,}|[ \t]{201,}|(?:[ \t]*\r?\n){101,}/g;

// Returns { text, data, gaps }. data: long words that were cut, as { index, size }. gaps: empty lines that were left out, as { index, count }.
export function cutEndless(text) {
  const data = [];
  const gaps = [];
  let removed = 0;
  const short = text.replace(ENDLESS, (m, at) => {
    const index = at - removed;
    let kept;
    if (/\S/.test(m[0])) {
      kept = `${m.slice(0, DATA_KEPT)}…`;
      data.push({ index, size: m.length });
    } else if (m.includes('\n')) {
      kept = '\n'.repeat(LINES_KEPT);
      gaps.push({ index: index + LINES_KEPT, count: m.split('\n').length - 1 - LINES_KEPT });
    } else kept = m.slice(0, SPACES_KEPT);
    removed += m.length - kept.length;
    return kept;
  });
  return { text: short, data, gaps };
}
