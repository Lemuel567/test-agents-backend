// The fields a report covers. `limits` says what these checks cannot see, and is shown in every report.
export const FIELDS = [
  {
    id: 'security',
    name: 'Security',
    question: 'Could someone break in, steal data or take over accounts?',
    weight: 3,
    limits: [
      'Whether the business rules are right, such as who should be allowed to see or change what.',
      'Secrets in old versions of the code. Only the current files are read, not the git history.',
      'How the app behaves under a real attack. SENTINEL reads and looks; it never attacks.',
    ],
  },
  {
    id: 'privacy',
    name: 'Privacy',
    question: "Is people's personal data handled carefully?",
    weight: 1.5,
    limits: ['Whether the app meets a specific law such as GDPR. That needs a legal review.'],
  },
  {
    id: 'dependencies',
    name: 'Third-party packages',
    question: 'Are the packages, languages and databases the app relies on safe and up to date?',
    weight: 1.5,
    limits: ['Problems in a package that nobody has reported publicly yet.', 'What a licence means for your plans. If you earn money with the app, ask a lawyer.'],
  },
  {
    id: 'reliability',
    name: 'Bugs and reliability',
    question: 'Will it crash, hang or do the wrong thing?',
    weight: 2,
    limits: ['Whether each feature gives the right result. That takes tests written for this app.'],
  },
  {
    id: 'completeness',
    name: 'Completeness',
    question: 'Is everything on it finished, and does every button do something?',
    weight: 1.5,
    limits: ['Whether a feature that you planned is missing. SENTINEL only knows what is there, not what you had in mind.'],
  },
  {
    id: 'performance',
    name: 'Speed',
    question: 'Is it fast, and will it stay fast with more users?',
    weight: 1,
    limits: ['How it copes with heavy traffic. No load testing is done.'],
  },
  {
    id: 'accessibility',
    name: 'Accessibility',
    question: 'Can everyone use it, including people with disabilities?',
    weight: 1.5,
    limits: ['What it is like to use with a real screen reader. Automatic checks find only part of these problems.'],
  },
  {
    id: 'web',
    name: 'Mobile, links and search',
    question: 'Does it work on phones, and can people find it?',
    weight: 1,
    limits: ['Whether the design is clear and pleasant. That takes watching real people use it.'],
  },
  {
    id: 'quality',
    name: 'Code quality',
    question: 'Is the code easy to read and change?',
    weight: 1,
    limits: ['Whether names and comments make sense to a human reader.'],
  },
  {
    id: 'architecture',
    name: 'Structure',
    question: 'Is the app organised so it can grow?',
    weight: 1,
    limits: ['Whether this is the right design for what the app needs to do.'],
  },
  {
    id: 'testing',
    name: 'Automated tests',
    question: 'Would you find out quickly if something broke?',
    weight: 1,
    limits: ['Whether the tests pass. The app and its tests are never run.'],
  },
  {
    id: 'setup',
    name: 'Docs and setup',
    question: 'Could another developer run it from scratch?',
    weight: 0.75,
    limits: ['Whether the written instructions are correct. They are read, not followed.'],
  },
];

export const FIELD_IDS = FIELDS.map((f) => f.id);
