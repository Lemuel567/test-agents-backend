// Keeps one strange file from spoiling the rest. Files that could not be read are named in the report.
export class TooDeep extends Error {}

const DEEPEST = 250; // Nobody writes this many brackets inside brackets by hand, and the parsers crash on a few thousand.
const LONGEST_CHOICE = 2000; // if … else if … else if …

export function createGuard() {
  const failed = new Set();
  return {
    failed,
    // Runs `act` for a file, and gives null when that does not work.
    run(path, act) {
      try {
        return act();
      } catch (err) {
        if (!(err instanceof TooDeep || err instanceof RangeError)) console.error(`${path} could not be checked:`, err);
        failed.add(path);
        return null;
      }
    },
    tell(note) {
      const [first] = failed;
      if (failed.size) note(`${failed.size === 1 ? `${first} was` : `${failed.size} files, such as ${first}, were`} not checked completely. SENTINEL could not follow how ${failed.size === 1 ? 'it is' : 'they are'} written.`, { incomplete: true });
    },
  };
}

export function checkNesting(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 40 || c === 91 || c === 123) { // ( [ {
      if (++depth > DEEPEST) throw new TooDeep();
    } else if (depth && (c === 41 || c === 93 || c === 125)) depth--;
  }
  if ((text.match(/\belse\s+if\b/g)?.length ?? 0) > LONGEST_CHOICE) throw new TooDeep();
}
