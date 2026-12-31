// Whether a page is only a frame that a script fills in the browser
const EMPTY = /<(div|main)\s+id=["']?(root|app|__next|___gatsby|q-app|svelte)(?=["'\s>])[^>]*>\s*<\/(div|main)>|<app-root[^>]*>\s*<\/app-root>/i;
const PLACE = /<(?:div|main)\s+id=["']?(?:root|app|__next|___gatsby|q-app|svelte)(?=["'\s>])[^<>]*>|<app-root[^<>]*>/i;

export function isShell(html) {
  if (EMPTY.test(html)) return true;
  // Some show a name, a turning circle or "Loading…" there until the script has filled it.
  const place = PLACE.exec(html);
  if (!place || !/<script\b[^<>]*\ssrc=/i.test(html)) return false;
  const rest = without(html.slice(place.index + place[0].length));
  return !/<(?:h1|form|input|a|img|table|article|section|p)[\s>]/i.test(rest) && rest.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim().length < 80;
}

// What only the browser or nobody gets to see
function without(html) {
  let text = html;
  for (const [from, to] of [['<!--', '-->'], ['<noscript', '</noscript>'], ['<script', '</script>'], ['<style', '</style>'], ['<svg', '</svg>']]) {
    const parts = text.split(from);
    text = parts[0] + parts.slice(1).map((part) => (part.includes(to) ? part.slice(part.indexOf(to) + to.length) : '')).join(' ');
  }
  return text;
}
