// Cloud functions: a list says which function answers which address, and who may call it. AWS Lambda has serverless.yml and SAM templates, Azure function.json.
import { LineCounter, isMap, isSeq, parseDocument } from 'yaml';

const FILES = /(^|\/)(?:serverless|template|template-[\w-]+|sam)\.ya?ml$/;
const LIMIT = 400_000; // Characters
const VERB = /^(?:GET|POST|PUT|PATCH|DELETE|ANY|ALL|\*)$/i;
const known = new WeakMap(); // Project → its addresses

const isObject = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const text = (x) => (typeof x === 'string' ? x : '');

// [{ method, path, guards, to, name, file, line }]. to and name: "src/orders" and "remove" for src/orders.remove
export function cloudAddresses(project) {
  if (!known.has(project)) known.set(project, project.files.filter((f) => !f.isTest && !f.isExample && f.text.length < LIMIT).flatMap((f) => (FILES.test(f.path) ? read(f) : f.name === 'function.json' ? azure(f, project) : [])));
  return known.get(project);
}

// { "bindings": [{ "type": "httpTrigger", "authLevel": "anonymous", "methods": ["delete"], "route": "orders/{id}" }], "scriptFile": "../dist/removeOrder.js" }
function azure(file, project) {
  let all;
  try {
    all = JSON.parse(file.text);
  } catch {
    return [];
  }
  const http = Array.isArray(all?.bindings) ? all.bindings.find((b) => isObject(b) && b.type === 'httpTrigger') : null;
  if (!http) return [];
  const isPython = project.byPath.has(`${file.dir}/__init__.py`);
  const { to } = place(file, '', isPython ? '__init__.main' : (text(all.scriptFile) || 'index.js'));
  const methods = Array.isArray(http.methods) && http.methods.length ? http.methods.filter((m) => VERB.test(m)) : ['ANY'];
  return methods.map((m) => ({ ...address(m, `api/${text(http.route) || file.dir.split('/').at(-1)}`), to, name: isPython ? 'main' : text(all.entryPoint) || 'default', file: file.path, line: 1, guards: http.authLevel === 'anonymous' ? [] : ['key check'] }));
}

function read(file) {
  const lines = new LineCounter();
  let doc;
  let all;
  try {
    doc = parseDocument(file.text, { lineCounter: lines, logLevel: 'silent', strict: false, uniqueKeys: false });
    all = doc.toJS({ maxAliasCount: 100 });
  } catch {
    return []; // Not YAML, or only with a program around it
  }
  if (!isObject(all)) return [];
  const lineOf = (...keys) => {
    let node = doc.contents;
    let pair = null;
    for (const key of keys) {
      if (isMap(node)) pair = node.items.find((i) => String(i.key?.value ?? i.key) === String(key));
      else if (isSeq(node)) pair = { key: node.items[key], value: node.items[key] };
      else break;
      node = pair?.value;
    }
    const at = pair?.key?.range?.[0];
    return at === undefined ? 1 : lines.linePos(at).line;
  };
  return [...serverless(all, file, lineOf), ...sam(all, file, lineOf)];
}

const place = (file, folder, handler) => {
  const at = handler.lastIndexOf('.');
  const parts = [];
  for (const p of `${file.dir ? `${file.dir}/` : ''}${folder ? `${folder}/` : ''}${handler.slice(0, at)}`.split('/')) if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p);
  return { to: parts.join('/'), name: handler.slice(at + 1) };
};
const address = (method, path) => (VERB.test(method) && path ? { method: /^(?:ANY|\*)$/i.test(method) ? 'ALL' : method.toUpperCase(), path: path === '*' ? '/*' : `/${path.replace(/^\/+/, '')}` } : null);

// functions: { removeOrder: { handler: src/orders.remove, events: [{ httpApi: 'DELETE /orders/{id}' }] } }
function serverless(all, file, lineOf) {
  if (!isObject(all.functions) || !isObject(all.provider)) return [];
  const out = [];
  for (const [key, fn] of Object.entries(all.functions)) {
    if (!isObject(fn) || !text(fn.handler).includes('.')) continue;
    const base = { ...place(file, '', fn.handler), file: file.path };
    for (const [i, event] of (Array.isArray(fn.events) ? fn.events : []).entries()) {
      const http = isObject(event) ? event.httpApi ?? event.http : null;
      if (!http) continue;
      const [method, path] = typeof http === 'string' ? (http === '*' ? ['*', '*'] : http.trim().split(/\s+/)) : [text(http.method), text(http.path)];
      const found = address(method, path ?? '');
      if (!found) continue;
      const who = isObject(http) ? http.authorizer : null;
      const guards = who ? [`authorizer(${isObject(who) ? text(who.name ?? who.type) || '…' : who})`] : http.private === true ? ['API key'] : [];
      out.push({ ...found, ...base, guards, line: lineOf('functions', key, 'events', i) });
    }
    if (fn.url) out.push({ method: 'ALL', path: `/${key}`, ...base, guards: isObject(fn.url) && fn.url.authorizer ? [`authorizer(${fn.url.authorizer})`] : [], line: lineOf('functions', key, 'url') });
  }
  return out;
}

// Resources: { RemoveOrder: { Type: AWS::Serverless::Function, Properties: { Handler, CodeUri, Events: { … } } } }
function sam(all, file, lineOf) {
  if (!isObject(all.Resources)) return [];
  const out = [];
  const common = isObject(all.Globals) ? all.Globals : {};
  const byDefault = [common.Api, common.HttpApi, ...Object.values(all.Resources).filter((r) => /^AWS::Serverless::(?:Http)?Api$/.test(r?.Type)).map((r) => r.Properties)].map((p) => p?.Auth?.DefaultAuthorizer).find(Boolean);
  for (const [key, resource] of Object.entries(all.Resources)) {
    if (resource?.Type !== 'AWS::Serverless::Function' || !isObject(resource.Properties)) continue;
    const own = resource.Properties;
    const handler = text(own.Handler ?? common.Function?.Handler);
    if (!handler.includes('.')) continue;
    const base = { ...place(file, text(own.CodeUri ?? common.Function?.CodeUri), handler), file: file.path };
    for (const [name, event] of Object.entries(isObject(own.Events) ? own.Events : {})) {
      if (!/^(?:Http)?Api$/.test(event?.Type)) continue;
      const settings = isObject(event.Properties) ? event.Properties : {};
      const found = address(text(settings.Method) || 'ANY', text(settings.Path) || '*');
      const who = settings.Auth?.Authorizer ?? byDefault;
      if (found) out.push({ ...found, ...base, guards: who && who !== 'NONE' ? [`authorizer(${text(who) || '…'})`] : settings.Auth?.ApiKeyRequired ? ['API key'] : [], line: lineOf('Resources', key, 'Properties', 'Events', name) });
    }
    if (isObject(own.FunctionUrlConfig)) out.push({ method: 'ALL', path: `/${key}`, ...base, guards: own.FunctionUrlConfig.AuthType === 'NONE' ? [] : ['authorizer(AWS_IAM)'], line: lineOf('Resources', key, 'Properties', 'FunctionUrlConfig') });
  }
  return out;
}
