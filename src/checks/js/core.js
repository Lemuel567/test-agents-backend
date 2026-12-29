// Which ready-made ESLint rules are used, and which SENTINEL rule each one belongs to.
// value: [SENTINEL rule, ESLint options, certainty]
export const CORE = {
  'no-const-assign': ['will-crash'],
  'no-class-assign': ['will-crash'],
  'no-func-assign': ['broken-logic'],
  'no-import-assign': ['will-crash'],
  'no-this-before-super': ['will-crash'],
  'constructor-super': ['will-crash'],
  'no-obj-calls': ['will-crash'],
  'no-new-native-nonconstructor': ['will-crash'],
  'no-unsafe-optional-chaining': ['will-crash', [], 'likely'],
  'no-setter-return': ['broken-logic'],
  'getter-return': ['missing-return'],
  'array-callback-return': ['missing-return', [{ allowImplicit: true, checkForEach: false }], 'likely'],
  'no-cond-assign': ['broken-logic', ['except-parens']],
  'no-constant-condition': ['broken-logic', [{ checkLoops: 'none' }]],
  'no-constant-binary-expression': ['broken-logic'],
  'no-dupe-else-if': ['broken-logic'],
  'no-self-compare': ['broken-logic', [], 'likely'],
  'no-self-assign': ['broken-logic'],
  'no-unsafe-negation': ['broken-logic'],
  'no-unsafe-finally': ['broken-logic'],
  'no-compare-neg-zero': ['broken-logic'],
  'no-async-promise-executor': ['broken-logic', [], 'likely'],
  'no-unmodified-loop-condition': ['broken-logic', [], 'potential'],
  'no-loss-of-precision': ['broken-logic'],
  'use-isnan': ['broken-logic'],
  'valid-typeof': ['broken-logic'],
  'for-direction': ['broken-logic'],
  'no-unused-expressions': ['broken-logic', [{ allowShortCircuit: true, allowTernary: true, allowTaggedTemplates: true, enforceForJSX: true }], 'likely'],
  'no-dupe-keys': ['duplicate-keys'],
  'no-dupe-class-members': ['duplicate-keys'],
  'no-duplicate-case': ['duplicate-keys'],
  'no-unreachable': ['unreachable-code'],
  'no-fallthrough': ['switch-fallthrough', [{ allowEmptyCase: true }], 'likely'],
  'no-undef': ['undefined-name', [{ typeof: false }], 'likely'],
  'no-unused-vars': ['unused-code', [{ args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_|^React$|^h$' }]],
  'eqeqeq': ['loose-equality', ['always', { null: 'ignore' }]],
  'no-var': ['old-var'],
  'no-debugger': ['debug-leftovers'],
  'no-alert': ['debug-leftovers', [], 'likely'],
  'complexity': ['complex-function', [{ max: 20 }]],
  'max-depth': ['deep-nesting', [{ max: 5 }]],
  'max-params': ['too-many-parameters', [{ max: 6 }]],
  'max-lines-per-function': ['long-function', [{ max: 200, skipBlankLines: true, skipComments: true, IIFEs: false }]],

  'react-hooks/rules-of-hooks': ['hook-rules'],
  'react-hooks/exhaustive-deps': ['effect-deps', [], 'likely'],

  'jsx-a11y/alt-text': ['image-no-alt'],
  'jsx-a11y/anchor-is-valid': ['fake-link', [{ aspects: ['noHref', 'invalidHref', 'preferButton'] }]],
  'jsx-a11y/anchor-has-content': ['control-no-name', [], 'likely'],
  'jsx-a11y/heading-has-content': ['control-no-name', [], 'likely'],
  'jsx-a11y/click-events-have-key-events': ['click-no-keyboard'],
  'jsx-a11y/no-static-element-interactions': ['click-no-keyboard', [{ handlers: ['onClick', 'onMouseDown', 'onMouseUp'] }]],
  'jsx-a11y/no-noninteractive-element-interactions': ['click-no-keyboard', [{ handlers: ['onClick'] }]],
  'jsx-a11y/tabindex-no-positive': ['tab-order'],
  'jsx-a11y/html-has-lang': ['no-page-language'],
  'jsx-a11y/lang': ['no-page-language'],
  'jsx-a11y/iframe-has-title': ['frame-no-title'],
  'jsx-a11y/media-has-caption': ['media-access', [], 'likely'],
  'jsx-a11y/aria-props': ['aria-misuse'],
  'jsx-a11y/aria-proptypes': ['aria-misuse'],
  'jsx-a11y/aria-role': ['aria-misuse', [{ ignoreNonDOM: true }]],
  'jsx-a11y/aria-unsupported-elements': ['aria-misuse'],
  'jsx-a11y/role-has-required-aria-props': ['aria-misuse'],
  'jsx-a11y/role-supports-aria-props': ['aria-misuse'],
  'jsx-a11y/aria-activedescendant-has-tabindex': ['aria-misuse'],
};

// Rules that misread TypeScript, or that its compiler already covers.
export const NOT_FOR_TYPESCRIPT = new Set(['no-undef', 'no-dupe-class-members', 'no-unused-expressions']);

// Turns an ESLint message into a short note in plain words. Null keeps the finding without a note.
export function noteFor(ruleId, message) {
  const quoted = /['"`]([^'"`]+)['"`]/.exec(message)?.[1];
  switch (ruleId) {
    case 'no-const-assign': return `"${quoted}" is a constant, so it cannot be changed`;
    case 'no-undef': return `"${quoted}" is not defined`;
    case 'no-unused-vars': return `"${quoted}" is never used`;
    case 'no-dupe-keys': return `"${quoted}" is there twice`;
    case 'no-dupe-class-members': return `"${quoted}" is there twice`;
    case 'no-duplicate-case': return 'Two cases check for the same value';
    case 'no-debugger': return 'debugger stops the page when the browser tools are open';
    case 'no-alert': return 'alert() stops the page until it is closed';
    case 'complexity': return `${/'([^']+)'/.exec(message)?.[1] ?? 'This function'} has ${/complexity of (\d+)/.exec(message)?.[1]} paths. Aim for 10 or fewer`;
    case 'max-lines-per-function': return `${/'([^']+)'/.exec(message)?.[1] ?? 'This function'} is ${/\((\d+)\)/.exec(message)?.[1]} lines long`;
    case 'max-params': return `${/\((\d+)\)/.exec(message)?.[1]} values`;
    case 'max-depth': return `${/\((\d+)\)/.exec(message)?.[1]} levels deep`;
    case 'no-cond-assign': return 'A single = sets the value. Use === to compare';
    case 'use-isnan': return 'Nothing equals NaN. Use Number.isNaN()';
    case 'no-async-promise-executor': return 'Errors inside "new Promise(async …)" are lost';
    case 'no-unsafe-optional-chaining': return 'This stops with an error when the value before ?. is missing';
    case 'no-unused-expressions': return 'This line does nothing. A call or an assignment may be missing';
    case 'no-unmodified-loop-condition': return `"${quoted}" never changes inside the loop, so it may never end`;
    case 'no-self-assign': return 'A value is assigned to itself';
    case 'no-self-compare': return 'A value is compared with itself';
    case 'no-constant-condition': return 'This question always has the same answer';
    case 'no-constant-binary-expression': return /newly constructed|never be equal/.test(message) ? 'Two new objects or lists are never equal, even with the same content' : 'One side is always the same, so this always goes the same way';
    case 'no-dupe-else-if': return 'The same question was already asked above, so this part never runs';
    case 'no-unsafe-finally': return `"${/ThrowStatement/.test(message) ? 'throw' : /BreakStatement/.test(message) ? 'break' : /ContinueStatement/.test(message) ? 'continue' : 'return'}" inside "finally" swallows every error, also the unexpected ones`;
    case 'no-unsafe-negation': return 'The ! only belongs to the first word. Write !(a in b)';
    case 'valid-typeof': return 'typeof never gives this word';
    case 'for-direction': return 'The counter runs in the wrong direction';
    case 'no-func-assign': return `"${quoted}" is a function, and here it gets a new value`;
    case 'no-setter-return': return 'What a setter returns is thrown away';
    case 'no-compare-neg-zero': return '=== -0 is also true for 0. Use Object.is()';
    case 'no-loss-of-precision': return 'This number is too long to be stored exactly';
    case 'array-callback-return': return 'Some paths return nothing from this callback';
    case 'react-hooks/exhaustive-deps': return /missing (?:dependency|dependencies):/.test(message) ? `Missing: ${[...message.matchAll(/'([^']+)'/g)].map((m) => m[1]).slice(0, 4).join(', ')}` : null;
    case 'eqeqeq': return null;
    default: break;
  }
  if (ruleId.startsWith('jsx-a11y/click') || ruleId.includes('element-interactions')) return 'It reacts to clicks but not to the keyboard';
  if (ruleId.startsWith('jsx-a11y/aria') || ruleId.startsWith('jsx-a11y/role')) return message.replace(/\s+/g, ' ').slice(0, 140);
  if (ruleId === 'constructor-super' || ruleId === 'no-obj-calls' || ruleId === 'no-this-before-super' || ruleId === 'react-hooks/rules-of-hooks') return message.replace(/\s+/g, ' ').split('. ')[0].slice(0, 140);
  return null;
}
