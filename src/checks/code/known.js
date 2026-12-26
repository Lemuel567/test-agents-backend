// What is known about names at one point of a function. A branch can be tried and taken back, and the ends of several branches can be joined.
export class Known {
  constructor(entries, merge) {
    this.now = new Map(entries);
    this.merge = merge; // What is known after several branches. It gets the value of each: undefined when that branch knows nothing.
    this.branches = []; // For each branch that is being tried: the names it changed, and what was known about them before.
  }

  get(name) {
    return this.now.get(name);
  }

  has(name) {
    return this.now.has(name);
  }

  set(name, value) {
    this.remember(name);
    this.now.set(name, value);
  }

  delete(name) {
    if (!this.now.has(name)) return;
    this.remember(name);
    this.now.delete(name);
  }

  remember(name) {
    const own = this.branches.at(-1);
    if (own && !own.has(name)) own.set(name, this.now.get(name));
  }

  // Starts a branch. Returns its number.
  start() {
    return this.branches.push(new Map());
  }

  // What is different now from the moment when a branch was started.
  since(branch) {
    const out = new Map();
    for (let i = branch - 1; i < this.branches.length; i++) for (const name of this.branches[i].keys()) out.set(name, this.now.get(name));
    return out;
  }

  // Takes a branch back: everything is as it was before.
  undo() {
    for (const [name, before] of this.branches.pop()) {
      if (before === undefined) this.now.delete(name);
      else this.now.set(name, before);
    }
  }

  // Goes on with all that is possible after several branches. Each one is what since() returned.
  join(ends) {
    for (const name of new Set(ends.flatMap((end) => [...end.keys()]))) {
      const value = this.merge(ends.map((end) => (end.has(name) ? end.get(name) : this.now.get(name))));
      if (value === undefined) this.delete(name);
      else this.set(name, value);
    }
  }
}
