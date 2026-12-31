// Names in code that say what a value is about, the same in every language.
export const PAYMENT = /stripe|paymentIntents?|checkout|paystack|razorpay|flutterwave|\bflw\b|paypal|braintree|mollie|xendit|midtrans|hubtel|mpesa/i;
export const ORDER = /^(\w*(order|booking|purchase|reservation))s?(Model)?$/i;
// The visitor may say how many. The price is what counts.
export const HOW_MANY = /^(?:qty|quantit\w*|count|how_?many|number|num|pieces|units?|tickets?|seats?|persons?|people|guests?|nights?|days?|hours?|weeks?|months?)$/i;
export const PRICE = /^(total(price|amount|cost)?|grandtotal|subtotal|amount|price|\w+price|unit_?amount|discount\w*|cost)$/i;
export const MONEY = /^(balance|\w+_?balance|wallet|credits?|points|coins|funds)$/i;
export const STOCK = /^(stock|\w+_?stock|countInStock|inventory|seats\w*|available(Seats|Tickets|Quantity)|tickets(Left|Available|Remaining)|(?:total_?|no_?of_?)?votes?(?:_?(?:count|total))?)$/i;
export const FREE_AMOUNT = /donat|top-?up|deposit|\btips?\b|fundrais|contribut/i; // Here people do choose the amount.
// The database does it in one step, or keeps others waiting. A transaction alone does not: two of them can read the same old number. Only MongoDB stops the second one.
const ONE_STEP = /FOR\s+UPDATE|for_update|lockForUpdate|sharedLock|with_lock|\block[!\w]*\(|\block!|\.LOCK\b|\block\s*:|\bLOCK\b|Locking\{|PESSIMISTIC|OPTIMISTIC|serializable|\$inc\b|\.(?:increment|decrement)\(|redlock|mutex|startSession|withTransaction|\bF\(\s*['"]/i;
export const inOneStep = (text) => ONE_STEP.test(text) || (/transaction/i.test(text) && /mongo/i.test(text));
export const readFirst = (what, text) => `${what} is read first and saved later${/transaction|\batomic\b/i.test(text) ? '. The transaction alone does not keep others waiting' : ''}`;

// Amounts of money that are added up or compared.
export const MONEY_NAME = /^_?(?:(?:account|user|wallet|current|available|opening|closing|total|sub|grand|unit|sale|list|net|gross|order|item|product|base|final|paid|due|min|max)_?)*(?:balance|price|amount|cost|total|salary|fee|tax|discount|payment|revenue|subtotal|credit)(?:_?(?:paid|due|amount|price|usd|eur))?$/i;

// Values that belong to one visitor: currentUser, loginName, cart, session_token
export const PERSON_NAME = /^_?(?:(?:current|logged_?in|active|my|the|login|auth|session)_?)*(?:user|account|customer|member|cart|basket|session|token|password|e?_?mail|order|profile|person|visitor|principal)s?(?:_?(?:id|name|email|e?mail|role|data|info|token))?$|^(?:is_?)?(?:logged_?in|is_?admin|authenticated)$/i;

// --- Logging in ---
export const LOGIN_PART = /log-?in|sign-?in|authenticate|forg[eo]t|reset|recover|passport|LocalStrategy|session/i;
export const NAME_PARAM = /\b(e-?mail\w*|user_?name|login|identifier|phone\w*)\b/i;
// Small tables that are meant to be read whole: categories, roles, countries, settings
export const SMALL_LIST = /categor|\btag|tags?$|role|countr|currenc|status|type|setting|config|language|locale|permission|option|level|plan|region|cit(?:y|ies)|state|faq|menu|feature|semester|department|facult|subject|course|class(?:es)?$|section|slider|banner|service|social/i;
// WHERE title LIKE ? OR author LIKE ?: as long as the search box is empty, this is the whole table. rest: what follows the name of the table
const LIKE = String.raw`\(?\s*(?:(?:lower|upper)\s*\(\s*)?[\w.\`]+(?:\s*\))?\s+i?like\s+(?:(?:lower|upper)\s*\(\s*)?(?:\?|%s|:\w+|["']%?\u0000%?["']|concat\([^()]*\))(?:\s*\)){0,2}`;
const ONLY_SEARCHES = new RegExp(String.raw`^\s*(?:(?:as\s+)?\w+\s+)?where\s+${LIKE}(?:\s+(?:or|and)\s+${LIKE})*(?:\s+order\s+by\b[\w\s,.\`]*)?;?\s*$`, 'i');
// if ($search !== ''), if not q: somebody has thought about it. isset() is not enough, because an empty box is sent, too.
const SEARCHED = /\$\w*(?:search|keyword|term|filter)|\$q\b|\[["'](?:q|query|search|keyword|term|filter)|(?<![\w$.'"])(?:q|query|\w*(?:search|keyword|term|filter)\w*)\b(?!\s*\()/i;
export const isOpenSearch = (rest, code) => ONLY_SEARCHES.test(rest) && !code.split('\n').some((l) => /\bif\b/.test(l) && SEARCHED.test(l.replace(/\bisset\s*\([^()]*\)/g, '')));
// Answers that tell whether an account exists: "User not found".
export const REVEALS = /^\W*(?:(?:the|this|that|your|given|provided|entered|sorry)\W+){0,2}(?:(?:no such|unknown|invalid|incorrect|wrong)\s+(?:login\s+)?(?:user(?:\s?name)?|e-?mail(?:\s+address)?|account)\b(?!.*(?:\bor\b|\band\b|\/|password|credential))|(?:user(?:\s?name)?|e-?mail(?:\s+address)?|account)\b[^.]{0,30}?\b(?:not (?:found|registered|exist)|does(?:n.?t| not) exist|is not registered)|no (?:user|account) (?:found|with|exists|registered)|(?:invalid|incorrect|wrong) password\W*$|password (?:is )?(?:incorrect|wrong|invalid)\W*$)/i;
