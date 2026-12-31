// Flaws that an AI model found by reading the code. The model explains each one in its own words. These texts only stand in for missing ones.
const why = 'An AI model read the code and came to this result. The line it points to is in your app, but the conclusion can be wrong.';
const fix = 'Look at the line and decide whether the AI model is right. Then change the code there.';
const rule = (field, title, cwe) => ({ field, severity: 'medium', title, why, fix, ...(cwe && { cwe }) });

export default {
  'by-ai-access': rule('security', 'People can reach what is not theirs', 'CWE-862'),
  'by-ai-login': rule('security', 'The login can be got around', 'CWE-287'),
  'by-ai-input': rule('security', 'What people send is used without a check', 'CWE-20'),
  'by-ai-only-in-browser': rule('security', 'The server does not enforce a rule', 'CWE-602'),
  'by-ai-secret': rule('security', 'A ready-made password or setting is in use', 'CWE-798'),
  'by-ai-private-data': rule('privacy', 'People see data that they do not need', 'CWE-359'),
  'by-ai-same-moment': rule('reliability', 'Two requests at once lead to a wrong result', 'CWE-362'),
  'by-ai-wrong-result': rule('reliability', 'The app comes to a wrong result'),
  'by-ai-breaks': rule('reliability', 'Something fails, and nobody is told'),
  'by-ai-data-lost': rule('reliability', 'What people enter gets lost'),
  'by-ai-unfinished': rule('completeness', 'A part of the app is not finished'),
  'by-ai-slow': rule('performance', 'The app gets slow with many entries'),
  'by-ai-setup': rule('setup', 'A part of the app cannot start'),
};
