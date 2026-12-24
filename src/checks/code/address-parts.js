// What somebody types into the address goes into the function behind it: delete($id) for /orders/delete/{id}.
// That is free text, unless the app says otherwise: int $id, {id:[0-9]+}, {id<\d+>}, (:num), whereNumber('id').
const ANYTHING = /\.[+*]|\[\^/; // A rule such as .* or [^/]+ still lets every text through.
const TEXT = /^(?:|\??string|mixed)$/i;
const plain = (name) => name.replace(/^&?\$|_/g, '').toLowerCase();

// /users/{id:[0-9]+}/{name}, orders/(:num)/(:any) → [{ name, isFree }]
function partsIn(raw) {
  const out = [];
  for (const m of raw.matchAll(/\{!?(\w+)\??(?::((?:[^{}]|\{[^{}]{0,40}\}){0,200})|<([^<>]{0,200})>(?:\?[^{}]{0,80})?)?\}|\((:\w+|[^()/]{0,200})\)/g)) {
    const rule = m[2] ?? m[3] ?? m[4];
    out.push({ name: m[1] ?? '', isFree: rule === undefined || (rule.startsWith(':') ? /^:(?:any|segment)$/.test(rule) : ANYTHING.test(rule)) });
  }
  return out;
}

/** Whether a rule for a part of the address lets every text through. */
export const letsAllThrough = (rule) => ANYTHING.test(rule);

/**
 * The parameters of a function that hold free text from the address.
 * params: [{ name, type }]. limited: names that have a rule elsewhere. byOrder: the names do not have to be the same.
 */
export function textsFrom(params, { raw, limited, byOrder = true, isSlim = false }) {
  const parts = partsIn(raw).map((p) => ({ ...p, isFree: p.isFree && !limited?.has(p.name) }));
  if (!parts.length) return [];
  const names = params.map((p) => ({ name: p.name.replace(/^&?\$/, ''), type: p.type }));
  // Slim hands over all of them in one list: function ($request, $response, array $args)
  if (isSlim && /^(?:args|arguments|params|parameters)$/i.test(names[2]?.name ?? '')) return parts.every((p) => p.isFree) ? [names[2].name] : [];
  return names.filter((p) => TEXT.test(p.type)).filter((p, i) => (parts.find((x) => x.name && plain(x.name) === plain(p.name)) ?? (byOrder && !isSlim ? parts[i] : null))?.isFree).map((p) => p.name);
}
