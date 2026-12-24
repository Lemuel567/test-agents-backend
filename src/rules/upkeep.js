// Code quality, structure, tests, docs and setup.
export default {
  // --- Code quality ---
  'complex-function': {
    field: 'quality', severity: 'medium',
    title: 'Some functions have too many paths through them',
    why: 'Each extra condition doubles what you need to keep in mind and test. Bugs hide in functions like these.',
    fix: 'Split them into smaller functions that each do one thing, and return early instead of nesting.',
  },
  'long-function': {
    field: 'quality', severity: 'low',
    title: 'Some functions are very long',
    why: 'It is hard to see what they do, and changing one part can break another.',
    fix: 'Move each step into its own function with a clear name.',
  },
  'deep-nesting': {
    field: 'quality', severity: 'low',
    title: 'Code is nested too deeply',
    why: 'It is hard to follow which conditions apply at the innermost level.',
    fix: 'Return early, or move the inner part into its own function.',
  },
  'too-many-parameters': {
    field: 'quality', severity: 'low',
    title: 'Some functions take too many separate values',
    why: 'It is easy to pass them in the wrong order without noticing.',
    fix: 'Pass one object with named fields.',
  },
  'huge-file': {
    field: 'quality', severity: 'low',
    title: 'Some files are very long',
    why: 'They are slow to understand, and people working on them at the same time get in each other\'s way.',
    fix: 'Split them by topic.',
  },
  'duplicate-code': {
    field: 'quality', severity: 'medium',
    title: 'The same code appears in several places',
    why: 'A bug fixed in one copy stays in the others.',
    fix: 'Move the shared part into one function and call it from each place.',
  },
  'unused-code': {
    field: 'quality', severity: 'low',
    title: 'Some variables or imports are never used',
    why: 'They distract readers, and may be a sign that something was forgotten.',
    fix: 'Delete them.',
  },
  'debug-leftovers': {
    field: 'quality', severity: 'low',
    title: 'Debugging code was left in',
    why: 'It clutters the console, can reveal private data, and a leftover "debugger" or alert() stops the page.',
    fix: 'Remove it, or use a logger that you can switch off.',
  },
  'loose-equality': {
    field: 'quality', severity: 'low',
    title: 'Values are compared with == instead of ===',
    why: '== quietly converts values first, so 0 == "" and null == undefined are both true. That leads to surprises.',
    fix: 'Use === and !==.',
  },
  'old-var': {
    field: 'quality', severity: 'info',
    title: 'Old-style "var" is used',
    why: 'var leaks out of the block it is in, which causes hard-to-find bugs.',
    fix: 'Use const, or let if the value changes.',
  },
  'todo-notes': {
    field: 'quality', severity: 'info',
    title: 'There are unfinished notes in the code',
    why: 'TODO and FIXME notes mark work that someone meant to come back to.',
    fix: 'Do them, or move them to your task list.',
  },
  'commented-out-code': {
    field: 'quality', severity: 'info',
    title: 'Old code was commented out and left behind',
    why: 'Readers wonder whether it still matters. Git already keeps old versions for you.',
    fix: 'Delete it.',
  },
  'type-checks-skipped': {
    field: 'quality', severity: 'low',
    title: 'TypeScript checks are switched off in places',
    why: '"any" and @ts-ignore hide exactly the mistakes TypeScript is there to catch.',
    fix: 'Write the real type, or use "unknown" and check the value.',
  },
  'wildcard-import': {
    field: 'quality', severity: 'low',
    title: 'Everything is imported from a module at once',
    why: 'You cannot see where a name comes from, and names can overwrite each other.',
    fix: 'Import only the names you use.',
  },

  // --- Structure ---
  'circular-imports': {
    field: 'architecture', severity: 'medium',
    title: 'Files depend on each other in a circle',
    why: 'Part of one file may not be ready when the other needs it, which causes "undefined" errors that depend on loading order.',
    fix: 'Move the shared part into a third file that both can use.',
  },
  'one-big-file': {
    field: 'architecture', severity: 'medium',
    title: 'Most of the app is in a single file',
    why: 'Everything is tangled together, so every change risks breaking something else.',
    fix: 'Split it by responsibility, for example pages, data access and shared helpers.',
  },
  'unused-file': {
    field: 'architecture', severity: 'info',
    title: 'Some files do not seem to be used',
    why: 'Nothing loads them. They may be left over from an earlier version.',
    fix: 'Delete them if you no longer need them.',
  },
  'knows-too-much': {
    field: 'architecture', severity: 'low',
    title: 'Some files depend on too many others',
    why: 'A change almost anywhere can affect them, so they break often.',
    fix: 'Split them up, so each part only needs a few others.',
  },
  'database-in-browser-code': {
    field: 'architecture', severity: 'high',
    title: 'Browser code tries to connect to the database directly',
    why: 'Browsers cannot do this safely. It either fails or sends the database password to every visitor.',
    fix: 'Put database code on a server and have the page ask the server for data.',
  },

  // --- Automated tests ---
  'no-tests': {
    field: 'testing', severity: 'medium', atMost: 20,
    title: 'There are no automated tests',
    why: 'The only way to find out that something broke is for a user to run into it.',
    fix: 'Start with a few tests for the most important things, such as logging in and saving data.',
  },
  'few-tests': {
    field: 'testing', severity: 'low', atMost: 60,
    title: 'Only a small part of the app has tests',
    why: 'Most changes can break something without any test noticing.',
    fix: 'Add a test whenever you fix a bug, and cover the features that matter most.',
  },
  'placeholder-test-script': {
    field: 'testing', severity: 'low',
    title: 'The test command does nothing',
    why: 'Running "npm test" only prints an error, so nobody will use it.',
    fix: 'Point it at your test tool.',
    example: '"test": "vitest run"',
  },
  'focused-test': {
    field: 'testing', severity: 'high',
    title: 'A leftover ".only" switches off all the other tests',
    why: 'The tests look green, but only this one is running.',
    fix: 'Remove .only.',
  },
  'skipped-test': {
    field: 'testing', severity: 'low',
    title: 'Some tests are switched off',
    why: 'They no longer protect anything.',
    fix: 'Repair them and switch them back on, or delete them.',
  },
  'test-no-check': {
    field: 'testing', severity: 'medium',
    title: 'Some tests do not check anything',
    why: 'They pass whatever the code does.',
    fix: 'Compare the result with what it should be.',
    example: 'expect(total).toBe(42)',
  },
  'no-ci': {
    field: 'testing', severity: 'low',
    title: 'Tests do not run automatically',
    why: 'Someone has to remember to run them.',
    fix: 'Run them on every push, for example with a GitHub Actions workflow.',
  },
  'job-cannot-run': {
    field: 'setup', severity: 'medium',
    title: 'An automatic job on GitHub can no longer run',
    why: 'It asks for a machine or a step that GitHub has switched off. The tests, the checks or the release that the job should take care of no longer happen.',
    fix: 'Use "ubuntu-latest" as the machine, and the newest version of the step.',
    example: 'runs-on: ubuntu-latest\nsteps:\n  - uses: actions/checkout@v7',
  },

  // --- Docs and setup ---
  'no-readme': {
    field: 'setup', severity: 'medium', atMost: 60,
    title: 'There is no README',
    why: 'Nobody else can tell what the app is or how to start it. In a few months, neither can you.',
    fix: 'Add a README.md that says what the app does, how to install it and how to run it.',
  },
  'template-readme': {
    field: 'setup', severity: 'low', atMost: 70,
    title: 'The README is still the one from the starter template',
    why: 'It describes the tool you started from, not your app.',
    fix: 'Say what the app does and how to run it.',
  },
  'thin-readme': {
    field: 'setup', severity: 'low', atMost: 80,
    title: 'The README does not explain how to run the app',
    why: 'Someone new has to guess the steps.',
    fix: 'List the commands to install and start it, and any settings it needs.',
  },
  'no-licence': {
    field: 'setup', severity: 'info',
    title: 'There is no licence',
    why: 'Without one, nobody else is allowed to use or build on the code, even if it is public.',
    fix: 'If you want to share it, add a LICENSE file. choosealicense.com helps you pick one.',
  },
  'no-gitignore': {
    field: 'setup', severity: 'medium',
    title: 'There is no .gitignore file',
    why: 'Secrets, installed packages and build files can end up in the repository by accident.',
    fix: 'Add a .gitignore that lists at least .env, installed packages and build output.',
  },
  'installed-packages-included': {
    field: 'setup', severity: 'low',
    title: 'Installed packages or build output are stored with the code',
    why: 'They make the project huge, and may not work on another computer. They can always be created again.',
    fix: 'Add these folders to .gitignore and remove them from the project.',
  },
  'settings-not-documented': {
    field: 'setup', severity: 'medium',
    title: 'The app needs settings that are not written down',
    why: 'Anyone who tries to run it will get errors without knowing which settings are missing.',
    fix: 'Add a .env.example that lists every setting with a safe sample value.',
  },
  'no-start-command': {
    field: 'setup', severity: 'low',
    title: 'There is no standard command to start the app',
    why: 'People and hosting services expect "npm start" or "npm run dev" to work.',
    fix: 'Add the command to "scripts" in package.json.',
    example: '"start": "node server.js"',
  },
};
