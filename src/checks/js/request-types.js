// Types of an app with a name such as AppRequest. Some are what a visitor sends, with more fields. Others only sound like it, such as a saved request in a tool for testing servers.
const VISITORS = /\b(?:Request|NextRequest|FastifyRequest|NextApiRequest|IncomingMessage|HttpRequest|ExpressRequest|Http2ServerRequest|APIGateway(?:Proxy)?Event\w*|VercelRequest|NowRequest|FunctionsHttpRequest|HonoRequest)\b/;
const DEFINED = /\b(?:interface|type|class)\s+([A-Za-z_$][\w$]*)\s*(?:<[^<>{}=]*>)?\s*([^{;]{0,400})(\{[^}]{0,900})?/g;
const byProject = new WeakMap();

function typesIn(project) {
  if (byProject.has(project)) return byProject.get(project);
  const types = new Map();
  for (const file of project.files) {
    if (!/\.[cm]?tsx?$/.test(file.path) || file.isTest) continue;
    for (const [, name, about, fields = ''] of file.text.matchAll(DEFINED)) {
      if (/equest|Req$|Message$|Event$/.test(name) && !/^\s*(?:[,}]|from\b)/.test(about)) types.set(name, [...(types.get(name) ?? []), { about: about.trimStart().split(/\n\s*\n|\n(?=(?:export|const|let|function|import|type|interface|class)\b)/)[0], fields: /\n\s*\n/.test(about) ? '' : fields }]);
    }
  }
  byProject.set(project, types);
  return types;
}

// Whether a type is what a visitor sends. Null when the app does not define it, so that nothing is known about it.
export function isVisitorsType(project, name, seen = new Set()) {
  const types = project ? typesIn(project) : null;
  if (!types?.has(name)) return null;
  if (seen.has(name)) return false;
  seen.add(name);
  return types.get(name).some(({ about, fields }) => {
    if (VISITORS.test(about)) return true;
    // { body, query } is what arrives. A request that the app sends has { url, method, headers }.
    if (/\b(?:query|cookies|session|ip)\??\s*:/.test(fields) && /\b(?:body|params|headers)\??\s*:/.test(fields)) return true;
    return [...about.matchAll(/[A-Za-z_$][\w$]*/g)].some(([other]) => types.has(other) && isVisitorsType(project, other, seen));
  });
}
