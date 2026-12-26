// Whether code makes sure that a text cannot be long: text.slice(0, 200), if (text.length > 200) …, z.string().max(200)
const LIMITS = /\.(?:slice|substring|substr)\(\s*(?:0\s*,\s*(?:\d|[A-Z_]{3,}|max|most|limit|len|size|count)|-\d)|\bmax_?(?:imum|length|len|size|chars|bytes)\b|\bmax\s*[:(]|\bMAX_|isLength|truncat|\b(?:\d{2,}|[A-Z_]{3,})\s*[<>]=?\s*[\w$.]+\.length\b/;
const COMPARES = /\.length\s*(?:[<>]=?|[!=]==?)\s*(\d+|[A-Za-z_$][\w$.]*)/g; // name.length > 200, name.length > LIMIT, but not name.length > 0 or name.length > other.length

export const limitsLength = (code) => LIMITS.test(code) || [...code.matchAll(COMPARES)].some(([, by]) => (/^\d/.test(by) ? by.length > 1 : !/\.length$|^(?:undefined|null)$/.test(by)));
