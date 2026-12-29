// What counts as paid, and things that may be used only once.
import { brief } from '../text/reading.js';
import { sentIn, settingsIn } from './sent.js';
import { isInList } from './roles.js';
import { asksAdmin } from './words.js';

const PAID = 'is_?paid|paid|paid_?at|payment_?status|payment_?completed|is_?premium|premium|is_?pro|is_?subscribed|subscription_?status';
const STATUS = 'status|order_?status|booking_?status|state|payment_?state';
const ABOUT_ORDERS = /order|payment|\bpay|_pay|booking|purchase|invoice|checkout|reservation|subscri|upgrade|premium|donation|ticket|enrol|deposit|top_?up/i;
const ORDER_TABLE = /\b(?:order|payment|booking|purchase|invoice|reservation|subscription|donation)s?(?:Model|_model|Repository|Service)?\s*(?:\.|->|::)/i;
// 'paid', OrderStatus.PAID, Order.STATUS_PAID, but not NOT_PAID
const PAID_WORD = /^["'`]?(?!.*(?:not|to_?be|part(?:ly|ially)?|half|never|awaiting)_?paid)(?:[\w.:]*[._:])?(?:paid|payed|payment_?(?:received|completed|successful))["'`]?$/i;
const DONE_WORD = /^["'`]?(?:\w*[._:])?(?:completed?|success(?:ful)?|succeeded|confirmed|active|processing)["'`]?$/i;
const YES = /^(?:true|True|1|["'](?:1|yes|true)["']|new\s+Date|Date\.now|moment|dayjs|datetime|timezone\.now|time\.time|date\(|now\(|DateTime|LocalDate|Instant|Time\.(?:now|current)|time\.Now|NOW\(|CURRENT_TIMESTAMP)/;

// The function asks the payment service, or checks its signature.
const ASKS_SERVICE = /stripe|paypal(?!_?(?:id|email|transaction))\w*\s*[.(]|paystack|flutterwave|\bflw\b|razorpay|braintree|mollie|xendit|midtrans|mpesa|hubtel|\bsquare\b|adyen|klarna|payu|iyzico|paytm|cashfree|instamojo|payfast|coinbase|\bmomo\b|vnpay|zalopay|payos|lemonsqueezy|paddle|verify\w*(?:Payment|Transaction|Signature|Order|Webhook|Receipt|Purchase)|(?:payment|transaction)\w*[._]?(?:verify|retrieve|capture|confirm|charge|process|authorize)|(?:verify|check|confirm|capture|charge|process|validate|execute|fetch|get)_?\w*(?:payment|transaction|charge|receipt)\w*\s*\(|createHmac|hash_hmac|hmac\.|HMAC|constructEvent|signature|\baxios\b|\bfetch\s*\(|requests\.(?:get|post)|httpx|curl_|Http::|HttpClient|RestTemplate|WebClient|http\.(?:Get|Post)|Net::HTTP|HTTParty|Faraday|\bgot\(|gateway/i;
const OTHER_MONEY = /balance|wallet|credits?\b|points|\bcash|\bcod\b|on_?delivery|refund|cancel|coupon_?total|manual|bank_?transfer|===?\s*0\b|<=\s*0\b|\bfree\b|is_?free|trial/i;
// Sellers and staff may mark an order as paid, for example after a payment in cash.
const STAFF = /seller|vendor|merchant|staff|manager|employee|cashier|driver|rider|courier|operator|partner|restaurant|(?:shop|store|hotel)_?owner|permission|\bhas_?role|require_?role/i;
const FROM_SERVICE = /webhook|callback|\bipn\b|notify|notification|_hook|hooks?\b|cron|job|seed|admin|dashboard|internal|test/i;

export function checkPaid(fn, { report }) {
  if (!fn.routes.length || fn.forAdmins || !/paid|payment|premium|status|subscri|is_?pro|state/i.test(fn.text) || !(ABOUT_ORDERS.test(`${fn.says} ${fn.owner}`) || ORDER_TABLE.test(fn.bare)) || FROM_SERVICE.test(fn.says) || asksAdmin(fn.text)) return;
  if (!fn.routes.some((r) => /^(?:POST|PUT|PATCH|ALL|GET)$/.test(r.method)) || fn.routes.every((r) => r.guards.some((g) => STAFF.test(g)))) return;
  if (ASKS_SERVICE.test(withoutPlainFields(fn.bare)) || OTHER_MONEY.test(fn.bare)) return;
  const sent = sentIn(fn);
  const hit = (s, note, certainty = 'likely') => report({ rule: 'paid-from-browser', file: fn.file.path, line: fn.lineAt(s.index), certainty, note });
  for (const s of settingsIn(fn, PAID)) {
    if (/^(?:false|False|0|null|None|nil|["'](?:pending|unpaid|not|no|failed|awaiting)\w*["'])/i.test(s.value)) continue;
    if (sent.isSent(s.value)) return void hit(s, `${s.name} = ${brief(s.value)}, straight from the browser`);
    if (YES.test(s.value) || PAID_WORD.test(s.value) || (/payment|subscription/i.test(s.name) && DONE_WORD.test(s.value))) return void hit(s, `${s.name} is set to ${brief(s.value)}, and nothing asks the payment service`);
  }
  for (const s of settingsIn(fn, STATUS)) {
    if (PAID_WORD.test(s.value)) return void hit(s, `${s.name} is set to ${brief(s.value)}, and nothing asks the payment service`);
    if (DONE_WORD.test(s.value) && /payment|\bpay|_pay|checkout/i.test(fn.says)) return void hit(s, `${s.name} is set to ${brief(s.value)}, and nothing asks the payment service`, 'potential');
    if (sent.isSent(s.value) && !sent.look(s.value).bySchema && !isInList(fn, s)) return void hit(s, `${s.name} = ${brief(s.value)}, straight from the browser`, 'potential');
  }
}

// paymentResult: { id: req.body.id, … } and payment_method: these names do not ask anybody.
const withoutPlainFields = (bare) => bare.replace(/\b(?:payment|transaction|paypal|stripe)_?(?:method|result|id|intent_?id|status|details?|info|type|date|reference|ref|email|amount|token|payer_?id)s?\b/gi, ' ');

// --- Coupons, codes and invitations that work once ---
const USED = 'used|is_?used|redeemed|is_?redeemed|claimed|is_?claimed|used_?at|redeemed_?at|(?:has|is)_?voted|voted|has_?(?:claimed|played|spun|received)';
const ONE_STEP = /transaction|\$transaction|startSession|FOR UPDATE|for_update|\block\w*\(|lockForUpdate|with_lock|redlock|mutex|atomic|serializable|synchronized|@Transactional|findOneAnd(?:Update|Delete)|findByIdAndDelete|modifiedCount|rowCount|affectedRows|affected_rows|RowsAffected|matchedCount|\.count\s*(?:===?|!==?|>|<)|updated\s*(?:===?|==)|changes\b/i;
const ONE_USE = /coupon|voucher|promo|discount|gift|redeem|claim|invit|code|token|ticket|reward|bonus|referral|offer|vote|ballot|poll|spin|play/i;

export function checkUsedOnce(fn, { report }) {
  if (!/used|redeemed|claimed|voted|has_?(?:played|spun|received)/i.test(fn.bare) || !ONE_USE.test(`${fn.says} ${fn.bare}`) || ONE_STEP.test(fn.bare)) return;
  const isAsync = /\bawait\b|\.then\s*\(/.test(fn.bare) || !/^(?:javascript|typescript)$/.test(fn.lang);
  if (!isAsync || !/coupon|voucher|promo|gift|redeem|claim|reward|bonus|referral|ticket|invit|vote|ballot|poll|spin|play/i.test(`${fn.says} ${fn.bare}`)) return;
  const asked = new RegExp(`(?:\\bif\\b|\\bunless\\b|&&|\\|\\||\\bor\\b|\\band\\b|\\breturn\\b)[^;{\\n]{0,100}?(?:\\.|->|\\[["'])(?:is_?|get_?)?(?:${USED})\\b`, 'i').exec(fn.text);
  if (!asked) return;
  const saved = settingsIn(fn, USED).find((s) => s.index > asked.index && YES.test(s.value));
  if (saved) report({ rule: 'used-twice-at-once', file: fn.file.path, line: fn.lineAt(saved.index), certainty: 'likely', note: `${saved.name} is looked at first and set in a later step` });
}
