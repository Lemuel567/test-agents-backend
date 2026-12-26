// Questions to a directory of users (LDAP) and to XML files (XPath) that are put together from text, for the languages that the engine follows.
import { LDAP, LDAP_SPOT, LDAP_TEXT, ROBOT, XPATH, XPATH_SPOT, XPATH_TEXT } from '../text/lookups.js';
import { looksLikeQuery } from './names.js';

const SEARCHES = [
  { needs: LDAP, shape: LDAP_TEXT, spot: LDAP_SPOT, rule: 'ldap-injection' },
  { needs: XPATH, shape: XPATH_TEXT, spot: XPATH_SPOT, rule: 'xpath-injection' },
];
export const searchesIn = (info) => (info.searches ??= SEARCHES.filter((x) => x.needs.test(info.text) && (x.needs === LDAP || !ROBOT.test(info.text))));

// What kind of question a text is, if any. Values in it are reported where it is put together, and not again where it is asked.
export function questionIn(plain, info) {
  const isSearch = searchesIn(info).some((x) => x.shape.test(plain));
  return looksLikeQuery(plain) ? (isSearch ? ['sql', 'search'] : ['sql']) : isSearch ? ['search'] : [];
}
