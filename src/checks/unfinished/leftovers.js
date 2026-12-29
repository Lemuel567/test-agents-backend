// Text from a chat with an AI helper that landed in the files of the app.
const COMMENT = String.raw`(?:^\s*(?:\/\/|#|\/\*+|\{\/\*|--|\*)|<!--)`;
const PART = 'code|imports?|functions?|routes?|logic|styles?|content|components?|page|file|methods?|fields?|props|states?|handlers?|sections?|html|css|js|javascript|schema|config(?:uration)?|views?|class(?:es)?|script|markup|template|elements?|inputs?|settings|models?|endpoints?|helpers?|rules|items';
// "... existing code ...", "... (keep your other routes here) ..."
const DOTS = new RegExp(String.raw`${COMMENT}\s*(?:\.{3}|…)\s*[([]?\s*(?:(?:the|your|all|and|keep|include|insert|add|same|with)\s+)*(?:rest|existing|other|remaining|previous|same|original|unchanged|current|rest\s+of)\b[^\n]{0,60}\b(?:${PART})\b`, 'i');
// "rest of your code remains the same", "the rest of the page stays the same"
const SAME = new RegExp(String.raw`${COMMENT}\s*(?:\.{3}|…)?\s*[([]?\s*(?:the\s+)?(?:rest|remainder)\s+of\s+(?:the|your|my)\s+(?:\w+\s+){0,2}?(?:${PART})\s+(?:\w+\s+)?(?:remains?|stays?|is|unchanged|goes|here)\b`, 'i');
const FENCE = /^\s*(?:`{3}|~{3})\s*[\w+#-]*\s*$/;

export function findChatLeftovers(file, report) {
  if (file.isTest || file.isExample) return;
  const hit = (line, certainty, note) => report({ rule: 'chat-leftover', file: file.path, line, certainty, note });
  const first = file.lines.findIndex((l) => l.trim());
  const last = file.lines.findLastIndex((l) => l.trim());
  if (first < 0) return;
  const fence = [first, last].find((i) => FENCE.test(file.lines[i]));
  if (fence !== undefined) hit(fence + 1, 'confirmed', `The line ${file.lines[fence].trim()} belongs to the chat, not to the code`);
  const i = file.lines.findIndex((l) => l.length < 200 && (DOTS.test(l) || SAME.test(l)));
  if (i >= 0) hit(i + 1, 'likely', `This line stands where code should be: ${(/<!--.*/.exec(file.lines[i])?.[0] ?? file.lines[i]).trim().slice(0, 80)}`);
}
