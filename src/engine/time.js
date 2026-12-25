// How long the parts of a check may take. Each check has a process of its own, so this holds for one check.
// Without a limit, as on the command line, every part gets its usual time.
let pace = 1;
let end = Infinity;

// pace: how much longer everything takes on this server than on a normal computer
// end: when no new part should start any more, so that there is still a report
export function setTime(time) {
  ({ pace = 1, end = Infinity } = time ?? {});
}

// The moment at which something has to stop that normally gets this many milliseconds.
export const until = (ms) => Math.min(Date.now() + ms * pace, end);
export const isTimeUp = () => Date.now() > end;
export const hasTimeFor = (ms) => Date.now() + ms < end;
