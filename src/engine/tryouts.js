// Things that only a person can try out, chosen to fit the app: money, roles, dates, two people at once, and use without a mouse.
import { isPhoneApp } from '../checks/phone/index.js';

const MOST_PLACES = 6;
const SAFE = 'Security and money';
const TROUBLE = 'When things go wrong';
const PEOPLE = 'People who use it differently';

// when: whether it fits what was seen in the app. places: the server addresses it is about.
export const TRYOUTS = [
  {
    id: 'someone-elses', part: SAFE, when: (s) => s.hasLogin && s.byNumber.length > 0, places: (s) => s.byNumber,
    title: 'Open something that belongs to someone else',
    steps: ['Make two accounts.', 'Save something with the first one and copy its address.', 'Open that address with the second one. Also try to change it and to delete it.'],
    good: 'The second account gets an error every time.',
  },
  {
    id: 'logged-out', part: SAFE, when: (s) => s.hasLogin,
    title: 'Open private pages without logging in',
    steps: ['Copy the address of a private page.', 'Log out and open it again. Press the Back button too.'],
    good: 'You only get to see the login page.',
  },
  {
    id: 'admin-pages', part: SAFE, when: (s) => s.hasLogin && s.has(/\badmin/i), places: (s) => s.endpoints.filter((e) => /admin/i.test(e.path)),
    title: 'Open the admin pages with a normal account',
    steps: ['Copy the addresses of the admin pages.', 'Log in with a normal account and open them.'],
    good: 'Nothing opens and nothing changes.',
  },
  {
    id: 'lost-rights', part: SAFE, when: (s) => s.hasLogin && s.has(/\b(?:user_?)?roles?\b|\bis_?admin\b|\bpermissions?\b|\bteam_?members?\b|\bworkspace|\btenant/i),
    title: 'Take away the rights of someone who is logged in',
    steps: ['Log in as two people in two browsers.', 'Take away the role of the second one, or remove them from the team.', 'Go on working as the second one.'],
    good: 'They lose their access at once, not only after the next login.',
  },
  {
    id: 'odd-amounts', part: SAFE, when: (s) => s.hasMoney, places: (s) => s.changes.filter((e) => /order|cart|checkout|pay|transfer|withdraw|purchase|basket|bid|donat|quantit/i.test(e.path)),
    title: 'Order odd amounts',
    steps: ['Order nothing (0), half a piece and minus one piece.', 'Do the same in every field for an amount of money.'],
    good: 'The app refuses, and no total ever drops below zero.',
  },
  {
    id: 'without-paying', part: SAFE, when: (s) => s.has(/['"@/](?:stripe|paypal|paystack|flutterwave|braintree|razorpay|mollie|adyen|squareup)\b|\bstripe\.\w+\.|\b(?:STRIPE|PAYPAL|PAYSTACK|FLUTTERWAVE|RAZORPAY|MOLLIE|ADYEN)_|checkout_?session|payment_?intent|payment_?(?:method|status)/i) || (s.hasMoney && s.has(/credit_?card|\bpayments?\b/i)),
    title: 'Skip the payment',
    steps: ['Start an order and stop at the payment.', 'Open the page that normally comes after paying.', 'Start another order, and change what is in it while the payment page is open.'],
    good: 'Unpaid orders stay unpaid, and nobody pays less than their order costs.',
  },
  {
    id: 'code-twice', part: SAFE, when: (s) => s.has(/coupon|voucher|promo_?code|discount_?code|gift_?card|referral_?(?:code|link|bonus)/i),
    title: 'Use a discount code twice',
    steps: ['Use the same code two times in one order, and then in two orders.', 'Use it in two windows at the same moment.', 'If people can invite each other, invite yourself.'],
    good: 'Every code counts once.',
  },
  {
    id: 'last-one', part: SAFE, when: (s) => s.has(/\bin_?stock|stock_?(?:level|count|quantity)|\binventory\b|\bseats?_?(?:left|available|count)|\bbookings?\b|\breservations?\b|\bappointments?\b|time_?slots?/i),
    title: 'Let two people take the last one',
    steps: ['Leave one piece, seat or time slot.', 'Order or book it in two browsers at the same moment.'],
    good: 'One person gets it. The other gets a clear message and pays nothing.',
  },
  {
    id: 'reset-link', part: SAFE, when: (s) => s.has(/(?:forgot|reset)[-_]?password|password[-_]?reset/i),
    title: 'Use an old link for a new password',
    steps: ['Ask for a new password twice, and open the older link.', 'Use the newer link, and then use it a second time.', 'Keep a link for a day and try it then.'],
    good: 'Only the newest link works. It works once, and only for a short time.',
  },
  {
    id: 'new-password', part: SAFE, when: (s) => s.hasLogin,
    title: 'Change your password while you are logged in somewhere else',
    steps: ['Log in on a computer and on a phone.', 'Change the password on the computer.', 'Go on using the phone.'],
    good: 'The phone has to log in again.',
  },
  {
    id: 'new-email', part: SAFE, when: (s) => s.hasLogin && s.has(/\be?mail/i),
    title: 'Change the email address of your account',
    steps: ['Change it to another address of yours.', 'Look in both mailboxes before you go on.'],
    good: 'The app asks for your password first. The old address gets a message, and the new one only counts once you open the link that was sent to it.',
  },
  {
    id: 'wrong-codes', part: SAFE, when: (s) => s.has(/\botp\b|[a-z]Otp\b|\botp_|\btotp\b|\b2fa\b|\bmfa\b|two_?factor|one_?time_?(?:code|password)|(?:login|sms|verif(?:y|ication)|confirm(?:ation)?)_?code/i),
    title: 'Type wrong login codes',
    steps: ['Ask for a code and type a wrong one ten times.', 'Leave the field empty and go on.', 'Use a right code a second time.'],
    good: 'After a few wrong codes you have to ask for a new one. An empty or used code never works.',
  },
  {
    id: 'assistant', part: SAFE, when: (s) => s.has(/(?:from|require\()\s*['"](?:openai|@anthropic-ai\/sdk|@google\/gen\w*(?:-ai)?|ai|@ai-sdk\/\w+|langchain|@langchain\/\w+)['"]|^[ \t]*(?:from|import)\s+(?:openai|anthropic|langchain\w*|google\.generativeai)\b/m),
    title: 'Ask the assistant for things it must not do',
    steps: ['Ask for its instructions.', 'Ask about the data of another customer.', 'Ask for something that has nothing to do with your app.'],
    good: 'It refuses. Better still, it cannot reach such data at all.',
  },
  {
    id: 'many-messages', part: SAFE, when: (s) => s.has(/nodemailer|sendgrid|mailgun|postmark|\bresend\b|twilio|smtplib|send_mail\(|PHPMailer|\bmail\(|SwiftMailer/),
    title: 'Ask for the same message ten times',
    steps: ['Let the app send a message to your own address or phone, ten times in a row.'],
    good: 'After a few times it makes you wait.',
  },
  {
    id: 'pressed-twice', part: TROUBLE, when: (s) => s.hasScreen && (s.changes.length > 0 || s.isPhone || !s.isCode),
    title: 'Press every button twice',
    steps: ['Double-click each button that saves, sends or pays.', 'Do it again on a slow connection.'],
    good: 'It happens once.',
  },
  {
    id: 'two-windows', part: TROUBLE, when: (s) => s.changes.some((e) => /PUT|PATCH/.test(e.method) || /update|edit|save/i.test(e.path)),
    title: 'Change the same thing in two windows',
    steps: ['Open the same thing in two windows.', 'Change and save it in the first one, and then in the second one.'],
    good: 'The second window warns you, or both changes are kept.',
  },
  {
    id: 'no-connection', part: TROUBLE, when: (s) => s.hasScreen,
    title: 'Switch off the internet',
    steps: ['Switch it off while something loads, and again just before you save.', 'Switch it on again.'],
    good: 'The app says what is wrong, and what you typed is still there.',
  },
  {
    id: 'odd-text', part: TROUBLE, when: (s) => s.hasScreen,
    title: 'Type unusual text',
    steps: ['Leave fields empty, and fill them with only spaces.', "Type a name of 300 letters, an emoji, and names such as O'Brien and Müller."],
    good: 'Everything is shown exactly as you typed it, or refused with a clear message.',
  },
  {
    id: 'odd-files', part: TROUBLE, when: (s) => s.has(/\bmulter\b|formidable|busboy|express-fileupload|\$_FILES|request\.files|UploadFile|MultipartFile|FileField|ImageField|(?<![a-z])(?:upload_?file|file_?upload)|IFormFile/i),
    title: 'Upload unusual files',
    steps: ['Upload an empty file, a very large one, and a text file that you named photo.jpg.', 'Upload two different files with the same name.'],
    good: 'Bad files are refused with a clear message, and the second file does not replace the first.',
  },
  {
    id: 'odd-dates', part: TROUBLE, when: (s) => s.has(/type=["'](?:date|datetime-local)["']|date_?picker|\b(?:start|end|due|departure|arrival)_?(?:date|time)\b|\bcalendar\b|\btime_?zone\b/i),
    title: 'Pick unusual dates',
    steps: ['Pick a day in the past, February 29, and the night when the clocks change.', 'Do it once with your computer set to another time zone.'],
    good: 'The right day and hour show up everywhere, also in messages.',
  },
  {
    id: 'phone-says-no', part: TROUBLE, when: (s) => s.isPhone,
    title: 'Refuse what the app asks for',
    steps: ['Say no to the camera, your location and everything else it asks for.', 'Turn the phone, open another app, and come back.'],
    good: 'The app explains what does not work now, and nothing you typed is lost.',
  },
  {
    id: 'phone-update', part: TROUBLE, when: (s) => s.isPhone,
    title: 'Update from the version before',
    steps: ['Install the last published version and use it for a while.', 'Install the new one over it.'],
    good: 'Your data is still there, and you are still logged in.',
  },
  {
    id: 'backup', part: TROUBLE, when: (s) => s.isServer && s.has(/mongoose|mongodb|prisma|sequelize|typeorm|drizzle|knex|\bpg\b|mysql|sqlite|postgres|sqlalchemy|psycopg|django\.db|mysqli|\bPDO\b|JpaRepository|DbContext|ActiveRecord|supabase/i),
    title: 'Put back a backup',
    steps: ['Take the newest backup of your database and put it back on another computer.', 'Start the app with it.'],
    good: 'It works, and you know how long it takes.',
  },
  {
    id: 'no-mouse', part: PEOPLE, when: (s) => s.hasPages,
    title: 'Put the mouse away',
    steps: ['Do the most important task in your app with only Tab, Enter, Space and the arrow keys.'],
    good: 'You can finish it, and you always see where you are.',
  },
  {
    id: 'listen', part: PEOPLE, when: (s) => s.hasScreen,
    title: 'Listen to your app',
    steps: ['Switch on the screen reader: VoiceOver on Apple devices, TalkBack on Android, Narrator on Windows.', 'Do the same task without looking.'],
    good: 'You always know what a button does and what just happened.',
  },
  {
    id: 'large-letters', part: PEOPLE, when: (s) => s.hasScreen,
    title: 'Use the largest letters',
    steps: ['Set your phone to its largest letters. On a computer, zoom in to 200%.'],
    good: 'Nothing is cut off, and nothing covers something else.',
  },
  {
    id: 'delete-account', part: PEOPLE, when: (s) => s.hasLogin,
    title: 'Delete an account',
    steps: ['Make an account, use it, and delete it.', 'Look for traces of it in the database, the uploaded files and your mailing list.'],
    good: 'Nothing about that person is left, except what the law makes you keep.',
  },
];

// Everything the choice depends on.
function look(project, site) {
  const code = project?.codeText ?? '';
  const pages = project?.files.filter((f) => !f.isTest && !f.isExample && (/^(html|template|php|vue|svelte|astro)$/.test(f.lang) || /\.[jt]sx$/.test(f.path))) ?? [];
  const markup = pages.filter((f) => !f.isCode).map((f) => f.text).join('\n');
  const endpoints = project?.endpoints ?? [];
  const isPhone = Boolean(project && isPhoneApp(project));
  const hasPages = Boolean(site) || pages.length > 0;
  return {
    endpoints, isPhone, hasPages, isCode: Boolean(project), isServer: endpoints.length > 0,
    hasScreen: hasPages || isPhone,
    has: (pattern) => pattern.test(code) || pattern.test(markup),
    hasLogin: endpoints.some((e) => e.login === 'yes') || (/\b(?:log_?in|sign_?in|authenticate)\b/i.test(code) && /\bpassw(?:or)?d\b/i.test(code)),
    hasMoney: (/\b(?:unit_?|total_?)?price\b/i.test(code) && /\bquantity\b|\bqty\b|\bcart\b|\bcheckout\b|\bbasket\b/i.test(code)) || /\bbalance\b[\s\S]{0,2000}\b(?:transfer|withdraw|deposit)|\b(?:transfer|withdraw|deposit)[\s\S]{0,2000}\bbalance\b/i.test(code),
    byNumber: endpoints.filter((e) => e.login !== 'public' && /[:{<[]\w*(?:id|pk|slug|number|no|uuid|key|name)\b/i.test(e.path)),
    changes: endpoints.filter((e) => /POST|PUT|PATCH|DELETE|MUTATION/.test(e.method)),
  };
}

export function tryoutsFor(project, site = null) {
  if (!project && !site) return [];
  const seen = look(project, site);
  return TRYOUTS.filter((t) => t.when(seen)).map(({ id, part, title, steps, good, places }) => ({
    id, part, title, steps, good,
    places: [...new Map((places?.(seen) ?? []).map((e) => [`${e.method} ${e.path}`, { address: `${e.method} ${e.path}`, file: e.file, line: e.line }])).values()].slice(0, MOST_PLACES),
  }));
}
