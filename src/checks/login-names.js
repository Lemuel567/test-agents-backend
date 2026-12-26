// Checks stand in front of a page: app.get('/orders', requireLogin, showOrders).
// Some names sound like a login check, but they do something else and let every visitor go on.
const OTHER_JOB = new RegExp([
  'rate_?limit|limit(?!_?(?:to|access|ed))|throttl|slow_?down|bucket|dos_?protect', // They count requests.
  'csrf|xsrf|nosurf|forgery|authenticity|\\bcors\\b|with_?cors|hotlink', // They look at where a request comes from.
  'helmet|frame_?guard|secure_?headers?|(?:^|\\.)secure(?:_?middleware)?(?:\\.|_?with|\\(|$)|xss|hsts|nosniff|\\bhpp\\b|lusca|\\bcsp\\b|content_?security|(?:permissions|referrer|feature)_?policy|sanitiz',
  'https(?!ess|ec|er|t)|(?:require|force|ensure)_?ssl',
  // They also let in people without a login, or only those.
  'optional|maybe|permit_?all|allow_?(?:any|all)(?:$|\\W)|ClerkExpressWithAuth|stateful',
  '(?<!(?:non|no|not|reject|deny|block|forbid|disallow|redirect)_?)(?:anonymous|guests?)',
  'if_?(?:authenticated|auth|logged_?in|signed_?in)|forward_?auth|logged_?out|signed_?out|not_?(?:auth|logged|signed)|already_?(?:auth|logged|signed)',
  'authenticate_?session(?!s)', // Laravel's AuthenticateSession ends the logins on other devices after a new password.
  // They write down what happens, look at the form or prepare something.
  '(?:^|\\.|with_?)logged$|logg(?:er|ing)(?!_?in)',
  'valid(?!\\w*(?:session|token|auth|jwt|api_?key|role|permission|access))|upload|captcha|turnstile|verify_?(?:e_?mail|phone)',
  '(?:ensure|require)_?(?:db|database|connect|index|json|install|setup|params?|body)',
  '(?:^|\\.)(?:extract|attach|decode|parse|read)_?\\w*token|^(?:express-)?bearer_?-?token\\b|jwtauth\\.Verifier',
  '(?<!(?:require|ensure|is|check|verify|only|be)_?)author(?!i[sz])',
].join('|'), 'i');
// They open or load a session, and every visitor gets one.
const OPENS_SESSION = /^(?:[\w-]*[-.])?(?:(?:express|cookie|koa|iron|client|fastify)[-_]?)?sessions?(?:\.(?:Sessions?\w*|New\w*|Middleware|Start))?(?:\(|$)|load_?and_?save|MongoStore|\.initialize\b/i;

export const hasOtherJob = (name) => OTHER_JOB.test(name) || OPENS_SESSION.test(name);

// Words that a check uses when it is about the login at all.
export const ABOUT_LOGIN = /user|session|token|log(?:ged)?[_-]?in|signed|auth(?!or(?!i[sz]))|account|member|admin|role|owner|permission|api[_-]?key|secret|password|credential|passport|jwt|cookie|clerk|identity|principal|claims|signature/i;
