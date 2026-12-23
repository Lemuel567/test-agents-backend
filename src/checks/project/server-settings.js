// Settings of web servers (nginx, Apache), clusters (Kubernetes) and cloud accounts (Terraform, CloudFormation), and old encryption in any code.
import { looksLikeSecret, SECRET_FIELD } from '../secret-shapes.js';
import { closing } from '../text/reading.js';
import { DATABASE_PORTS } from './containers.js';
import { isFrameworkSetting, readFramework } from './framework-settings.js';

const blank = (m) => m.replace(/[^\n]/g, ' ');
const DOORS = { 22: 'SSH, the remote control of the server,', 3389: 'Remote Desktop', 2375: 'Docker', ...DATABASE_PORTS };
const EVERYONE = /"(?:0\.0\.0\.0\/0|::\/0)"/;

const isNginx = (f) => f.lang === 'config' && /\bserver\s*\{|\blocation\s+[^{;]+\{|\bupstream\s+\w+\s*\{|^[ \t]*(?:ssl_protocols|autoindex|proxy_pass|ssl_certificate)\s+[^;\n]+;/m.test(f.text);
const isApache = (f) => f.name === '.htaccess' || (f.lang === 'config' && /<(VirtualHost|Directory|Location|IfModule)\b|^[ \t]*SSLProtocol\s/im.test(f.text));
const isCluster = (f) => f.lang === 'yaml' && /^apiVersion:/m.test(f.text) && /^kind:/m.test(f.text);
const isCloudYaml = (f) => /^(yaml|json)$/.test(f.lang) && /AWSTemplateFormatVersion|\bAWS::\w+::\w+|^provider:\s*\n\s+name:\s*aws/m.test(f.text);
const isCloud = (f) => f.lang === 'terraform' || isCloudYaml(f);

// Protocols that no longer keep data safe, in the settings of programs themselves.
const OLD_TLS = [
  [/^(javascript|typescript)$/, /\bminVersion\s*:\s*['"]TLSv1(?:\.1)?['"]|\bsecureProtocol\s*:\s*['"](?:SSLv\w+?|TLSv1(?:_1)?)_(?:client_|server_)?method['"]/g],
  [/^python$/, /\bssl\.PROTOCOL_(?:SSLv2|SSLv3|TLSv1(?:_1)?)\b|\bminimum_version\s*=\s*(?:ssl\.)?TLSVersion\.(?:SSLv3|TLSv1(?:_1)?)\b/g],
  [/^go$/, /\bMinVersion\s*:\s*tls\.Version(?:SSL30|TLS10|TLS11)\b/g],
  [/^csharp$/, /\bSecurityProtocolType\.(?:Ssl3|Tls|Tls11)\b|\bSslProtocols\.(?:Ssl2|Ssl3|Tls|Tls11)\b/g],
  [/^(java|kotlin|scala)$/, /\bSSLContext\.getInstance\(\s*"(?:SSLv[23]|TLSv1(?:\.1)?)"/g],
  [/^php$/, /\bCURL_SSLVERSION_(?:SSLv2|SSLv3|TLSv1_0|TLSv1_1)\b/g],
  [/^ruby$/, /\bssl_version\s*=\s*:(?:SSLv\w+|TLSv1(?:_1)?)\b|\bmin_version\s*=\s*(?:OpenSSL::SSL::)?(?:SSL3|TLS1(?:_1)?)_VERSION\b/g],
];

const oldTlsIn = (f) => OLD_TLS.filter(([lang]) => lang.test(f.lang)).flatMap(([, pattern]) => [...f.text.matchAll(pattern)]);

export default {
  id: 'server-settings',
  surface: 'Server and cloud settings',
  fields: ['security', 'reliability'],
  notApplicable: 'The app has no settings files for a web server, a framework, a cluster or a cloud account.',
  applies: (project) => project.files.some((f) => !f.isTest && (isNginx(f) || isApache(f) || isCluster(f) || isCloud(f) || oldTlsIn(f).length || isFrameworkSetting(f))),

  async run({ project, report }) {
    for (const file of project.files) {
      if (file.isTest) continue;
      const hit = (rule, index, certainty, note, secrets) => report({ rule, file: file.path, line: file.lineAt(index), certainty, note, secrets });
      if (isNginx(file)) readNginx(file, hit);
      if (isApache(file)) readApache(file, hit);
      if (isCluster(file)) readCluster(file, hit);
      if (file.lang === 'terraform') readTerraform(file, hit);
      else if (isCloudYaml(file)) readCloudYaml(file, hit);
      if (isFrameworkSetting(file)) readFramework(file, project, hit);
      for (const m of oldTlsIn(file)) hit('old-tls', m.index, 'confirmed', m[0].replace(/\s+/g, ' '));
    }
  },
};

function readNginx(file, hit) {
  const text = file.text.replace(/#[^\n]*/g, blank);
  for (const m of text.matchAll(/\bautoindex\s+on\s*;/g)) hit('directory-listing', m.index, 'confirmed', 'autoindex on');
  for (const m of text.matchAll(/\bssl_protocols\s+([^;]+);/g)) {
    const old = m[1].split(/\s+/).filter((p) => /^(SSLv[23]|TLSv1|TLSv1\.1)$/.test(p));
    if (old.length) hit('old-tls', m.index, 'confirmed', `ssl_protocols allows ${old.join(' and ')}`);
  }
  // location /files { alias /data/files/; } also answers /files../
  for (const m of text.matchAll(/\blocation\s+(?:\^~\s+)?(\/[^\s{]*[^/\s{])\s*\{([^{}]*)/g)) {
    if (/\balias\s+[^;\n]*\/\s*;/.test(m[2])) hit('path-traversal', m.index, 'confirmed', `The alias ends with a slash and "location ${m[1]}" does not. Add a slash there too`);
  }
}

function readApache(file, hit) {
  const text = file.text.replace(/^[ \t]*#[^\n]*/gm, blank);
  for (const m of text.matchAll(/^[ \t]*Options\b([^\n]*)/gim)) if (/(^|\s)\+?(Indexes|All)\b/i.test(m[1])) hit('directory-listing', m.index, 'confirmed', `Options${m[1].trimEnd()}`);
  for (const m of text.matchAll(/^[ \t]*SSLProtocol\b([^\n]*)/gim)) {
    const words = m[1].trim().split(/\s+/);
    const old = ['SSLv3', 'TLSv1', 'TLSv1.1'].filter((p) => (words.some((w) => w.toLowerCase() === p.toLowerCase() || w.toLowerCase() === `+${p.toLowerCase()}`) || (/^\+?all$/i.test(words[0]) && p !== 'SSLv3')) && !words.some((w) => w.toLowerCase() === `-${p.toLowerCase()}`));
    if (old.length) hit('old-tls', m.index, 'confirmed', `SSLProtocol allows ${old.join(' and ')}`);
  }
}

const WORKLOAD = /^(Pod|Deployment|StatefulSet|DaemonSet|ReplicaSet|Job|CronJob)$/;

function readCluster(file, hit) {
  const text = file.text.replace(/(^|\s)#[^\n]*/g, blank);
  let from = 0;
  for (const part of text.split(/^---[^\n]*$/m)) {
    const at = text.indexOf(part, from);
    from = at + part.length;
    const kind = /^kind:\s*["']?(\w+)/m.exec(part)?.[1];
    const each = (pattern, act) => { for (const m of part.matchAll(pattern)) act(m, at + m.index + m[0].search(/\S/)); };
    if (WORKLOAD.test(kind ?? '')) {
      each(/^[ \t]*(?:-\s+)?privileged:\s*true\b/gm, (m, i) => hit('compose-privileged', i, 'confirmed', 'privileged: true'));
      each(/^[ \t]*(hostPID|hostIPC|hostNetwork):\s*true\b/gm, (m, i) => hit('compose-privileged', i, 'potential', `${m[1]}: true`));
      each(/\bhostPath:\s*\n?\s*(?:type:\s*\S+\s*\n\s*)?path:\s*["']?(\/(?:etc|root|var\/run\/docker\.sock|run\/docker\.sock|run\/containerd\S*|var\/lib\/kubelet\S*|proc)?)["']?\s*$/gm, (m, i) => hit('compose-privileged', i, 'likely', `The folder ${m[1]} of the server is shared with the container`));
      each(/^[ \t]*(?:-\s+)?image:\s*["']?([^\s"'{}]+)["']?\s*$/gm, (m, i) => {
        const tag = /@sha256:/.test(m[1]) ? 'pinned' : /:([^/:]+)$/.exec(m[1])?.[1];
        if (!tag || tag === 'latest') hit('docker-latest', i, 'confirmed', tag ? m[1] : `${m[1]} has no version`);
      });
      each(/^[ \t]*-\s+name:\s*["']?(\w+)["']?\s*\n\s+value:\s*["']?([^\s"'{}$]+)["']?\s*$/gm, (m, i) => {
        if (SECRET_FIELD.test(m[1].toLowerCase()) && looksLikeSecret(m[2], m[1])) hit('hardcoded-secret', i, 'confirmed', `${m[1]} is written out`, [m[2]]);
      });
      if (/^(Deployment|StatefulSet|DaemonSet)$/.test(kind) && /^[ \t]*containers:/m.test(part) && !/\{\{|\blimits:/.test(part)) each(/^kind:/gm, (m, i) => hit('cluster-no-limits', i, 'likely', `${kind} ${/^\s{2}name:\s*["']?([\w.-]+)/m.exec(part)?.[1] ?? ''}`.trim()));
    }
    if (kind === 'Secret') readSecret(part, (index) => at + index, hit);
    if (kind === 'Service' && /\btype:\s*["']?(LoadBalancer|NodePort)/.test(part)) each(/^[ \t]*(?:-\s+)?port:\s*["']?(\d+)/gm, (m, i) => { if (DATABASE_PORTS[m[1]]) hit('compose-open-database', i, 'likely', `${DATABASE_PORTS[m[1]]} on port ${m[1]}`); });
    if (/^(Cluster)?Role$/.test(kind ?? '')) each(/^[ \t]*(?:-\s+)?verbs:\s*(?:\[\s*["']\*["']\s*\]|\n\s*-\s*["']\*["'])/gm, (m, i) => { if (/\bresources:\s*(?:\[\s*["']\*["']\s*\]|\n\s*-\s*["']\*["'])/.test(part)) hit('cloud-all-rights', i, 'likely', 'This role may do everything in the cluster'); });
    if (/RoleBinding$/.test(kind ?? '') && /roleRef:[\s\S]*?name:\s*["']?cluster-admin\b/.test(part) && /kind:\s*["']?ServiceAccount/.test(part)) each(/\bname:\s*["']?cluster-admin\b/g, (m, i) => hit('cloud-all-rights', i, 'likely', 'An app gets the role cluster-admin, which may do everything'));
  }
}

function readSecret(part, place, hit) {
  let inside = null;
  let offset = 0;
  for (const line of part.split('\n')) {
    const top = /^(\w+):/.exec(line)?.[1];
    if (top) inside = /^(data|stringData)$/.test(top) ? top : null;
    const m = inside && /^\s+["']?([\w.-]+)["']?:\s*["']?([^\s"'{}<>$|]+)["']?\s*$/.exec(line);
    if (m) {
      const value = inside === 'data' ? Buffer.from(m[2], 'base64').toString('utf8') : m[2];
      if (/^[\x20-\x7e]+$/.test(value) && looksLikeSecret(value, SECRET_FIELD.test(m[1].toLowerCase()) ? m[1] : 'password') && !/^(true|false|\d+|[\w.-]+\.(?:svc|local|com|net|io))$/.test(value) && (SECRET_FIELD.test(m[1].toLowerCase()) || /pass|key|token|secret/i.test(m[1]))) hit('hardcoded-secret', place(offset), 'confirmed', inside === 'data' ? `${m[1]} is only packed as base64, which anyone can unpack` : `${m[1]} is written out`, [m[2], value]);
    }
    offset += line.length + 1;
  }
}

// Every block of a Terraform file with the blocks around it: { type, labels, body, index, outer }.
function blocksOf(text, base = 0, outer = null) {
  const out = [];
  const pattern = /^[ \t]*([\w-]+)((?:[ \t]+(?:"[^"\n]*"|[\w-]+))*)[ \t]*(?:=[ \t]*)?\{/gm; // Quotes around the names are optional.
  let m;
  while ((m = pattern.exec(text))) {
    const open = m.index + m[0].length - 1;
    const end = closing(text, open);
    if (end < 0) break;
    const block = { type: m[1], labels: [...m[2].matchAll(/"([^"]*)"|([\w-]+)/g)].map((l) => l[1] ?? l[2]), body: text.slice(open + 1, end), index: base + m.index + m[0].search(/\S/), outer };
    out.push(block, ...blocksOf(block.body, base + open + 1, block));
    pattern.lastIndex = end;
  }
  return out;
}

const valueOf = (body, name) => new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*([^\\n]+)`, 'm').exec(body)?.[1].trim();

function readTerraform(file, hit) {
  const text = file.text.replace(/<<[-~]?(\w+)[\s\S]{0,10000}?^[ \t]*\1\s*$/gm, (m) => m.replace(/['`(){}[\]]/g, ' ')).replace(/"(?:\\.|[^"\\\n])*"|\/\*[\s\S]*?\*\/|(?:#|\/\/)[^\n]*/g, (m) => (m.startsWith('"') ? m : blank(m)));
  for (const b of blocksOf(text)) {
    const kind = b.type === 'resource' ? b.labels[0] : b.outer?.labels[0] ?? '';
    const isIn = b.type === 'ingress' || (/security_group_rule$/.test(kind) && /ingress/.test(valueOf(b.body, 'type') ?? '')) || /security_group_ingress_rule$/.test(kind) || (b.type === 'resource' && kind === 'google_compute_firewall' && !/EGRESS/.test(valueOf(b.body, 'direction') ?? '')) || (/network_security_rule$/.test(kind) || b.type === 'security_rule' ? /Inbound/i.test(b.body) && /Allow/i.test(b.body) : false);
    if (isIn && (EVERYONE.test(b.body) || /source_address_prefix\s*=\s*"(\*|Internet)"/i.test(b.body))) {
      const doors = openDoors(b.body);
      if (doors) hit('cloud-port-open', b.index, 'confirmed', doors);
    }
    if (b.type !== 'resource') continue;
    if (/^true\b/.test(valueOf(b.body, 'publicly_accessible') ?? '')) hit('cloud-port-open', b.index, 'confirmed', `The database "${b.labels[1]}" gets a public address`);
    if (/firewall_rule$/.test(kind) && /start_ip_address\s*=\s*"0\.0\.0\.0"/.test(b.body) && /end_ip_address\s*=\s*"255\.255\.255\.255"/.test(b.body)) hit('cloud-port-open', b.index, 'confirmed', 'The database accepts every address');
    if (/sql_database_instance$/.test(kind) && /authorized_networks[\s\S]*?"0\.0\.0\.0\/0"/.test(b.body)) hit('cloud-port-open', b.index, 'confirmed', 'The database accepts every address');
    checkStorage(b, kind, text, hit);
    if (/(db_instance|rds_cluster|ebs_volume|efs_file_system|docdb_cluster|redshift_cluster|neptune_cluster)$/.test(kind) && /^[ \t]*(storage_encrypted|encrypted)[ \t]*=[ \t]*false\b/m.test(b.body)) hit('cloud-not-encrypted', b.index, 'confirmed', `"${b.labels[1]}" is stored without encryption`);
    const open = /^[ \t]*(ssl_enforcement_enabled|require_ssl|enable_https_traffic_only|https_traffic_only_enabled|transit_encryption_enabled)[ \t]*=[ \t]*false\b/m.exec(b.body);
    if (open) hit('old-tls', b.index, 'confirmed', `"${b.labels[1]}" also accepts connections without encryption`);
    const tls = /\b(minimum_protocol_version|min_tls_version|minimum_tls_version|ssl_policy|tls_policy)\s*=\s*"(SSLv3|TLSv1(?:_2016)?|TLSv1\.1_2016|1\.[01]|TLS_?1_[01]|ELBSecurityPolicy-(?:2016-08|TLS-1-[01]\S*|2015-05))"/.exec(b.body);
    if (tls) hit('old-tls', b.index, 'confirmed', `${tls[1]} = "${tls[2]}"`);
  }
  for (const m of text.matchAll(/\bstatement\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) if (/\bactions\s*=\s*\[\s*"\*(?::\*)?"/.test(m[1]) && /\bresources\s*=\s*\[\s*"\*"/.test(m[1]) && !/effect\s*=\s*"Deny"/i.test(m[1])) hit('cloud-all-rights', m.index, 'confirmed', '"*" on everything ("*")');
  readPolicies(file.text.replace(/^[ \t]*(?:#|\/\/)[^\n]*/gm, blank), hit);
  for (const m of text.matchAll(/^[ \t]*(\w*(?:password|secret|secret_key|access_key|token))[ \t]*=[ \t]*"([^"$\n]+)"/gm)) if (looksLikeSecret(m[2], m[1]) && !SECRET_FIELD.test(m[1])) hit('hardcoded-secret', m.index, 'likely', `The value of "${m[1]}" is written out`, [m[2]]);
}

// Which doors a rule opens, or null when it only opens the ones a website needs.
function openDoors(body) {
  const from = Number(/\bfrom_port\s*=\s*"?(-?\d+)/.exec(body)?.[1] ?? NaN);
  const to = Number(/\bto_port\s*=\s*"?(-?\d+)/.exec(body)?.[1] ?? NaN);
  const isAll = /\b(?:ip_)?protocol\s*=\s*"(?:-1|all)"/i.test(body) || (from === 0 && to >= 65535) || /destination_port_range\s*=\s*"\*"/.test(body);
  if (isAll) return 'Every port is open to the whole internet';
  const ranges = Number.isNaN(from) ? [...(/\b(?:ports|destination_port_ranges?)\s*=\s*(\[[^\]]*\]|"[^"]*")/.exec(body)?.[1] ?? '').matchAll(/(\d+)(?:-(\d+))?/g)].map((m) => [Number(m[1]), Number(m[2] ?? m[1])]) : [[from, Number.isNaN(to) ? from : to]];
  const open = Object.keys(DOORS).map(Number).filter((p) => ranges.some(([a, b]) => p >= a && p <= b));
  return open.length ? `${DOORS[open[0]].replace(/,$/, '')} on port ${open[0]} is open to the whole internet` : null;
}

const HOLDS_PRIVATE = /backup|private|secret|internal|\blogs?\b|[_-]logs?\b|customer|user|client|patient|employee|document|invoice|contract|report|financ|payroll|\bdata\b|[_-]data\b|database|dump|state|upload|export|archive/i;

function checkStorage(b, kind, text, hit) {
  const acl = /^[ \t]*(?:acl|predefined_acl)[ \t]*=[ \t]*"(public-read-write|publicReadWrite|public-read|publicRead)"/m.exec(b.body)?.[1];
  // Whether open files are a mistake depends on what is in them, and the name often tells.
  const sure = !/\bwebsite(?:_configuration)?\b/.test(text) && HOLDS_PRIVATE.test(`${b.labels.join(' ')} ${valueOf(b.body, '(?:bucket|name)') ?? ''}`) ? 'likely' : 'potential';
  if (acl) hit('cloud-storage-public', b.index, /write/i.test(acl) ? 'confirmed' : sure, /write/i.test(acl) ? 'Everyone can also change and delete the files' : `acl = "${acl}"`);
  if (/storage_bucket_(?:iam_\w+|access_control)$/.test(kind) && /"(allUsers|allAuthenticatedUsers)"/.test(b.body)) hit('cloud-storage-public', b.index, sure, /"allUsers"/.test(b.body) ? 'Open to allUsers' : 'Open to everyone with a Google account');
  if (/^[ \t]*(container_access_type)[ \t]*=[ \t]*"(blob|container)"/m.test(b.body)) hit('cloud-storage-public', b.index, sure, `container_access_type = ${valueOf(b.body, 'container_access_type')}`);
  if (/public_access_block$/.test(kind) && /=[ \t]*false\b/.test(b.body)) hit('cloud-storage-public', b.index, sure, 'The protection against public files is switched off');
}

// "Action": "*" on "Resource": "*" in the JSON or YAML of an access policy. "s3:*" is everything within one service.
function readPolicies(text, hit) {
  for (const m of text.matchAll(/["']?\bActions?["']?\s*[:=]\s*(?:\[\s*)?((?:["'][\w:*-]+["'][\s,]*)+)/g)) {
    const all = [...m[1].matchAll(/["']([\w:*-]+)["']/g)].map((a) => a[1]);
    const every = all.find((a) => /^\*(:\*)?$/.test(a)) ?? all.find((a) => /^(?:iam|s3|ec2|lambda|dynamodb|rds|kms|secretsmanager|sts|organizations):\*$/.test(a));
    if (!every) continue;
    const start = Math.max(0, m.index - 300);
    const around = text.slice(start, m.index + m[0].length + 200);
    const effect = /Effect["']?\s*[:=]\s*["']?(\w+)(?![\s\S]*Effect)/.exec(text.slice(start, m.index))?.[1] ?? /Effect["']?\s*[:=]\s*["']?(\w+)/.exec(text.slice(m.index, m.index + m[0].length + 200))?.[1];
    if (effect !== 'Deny' && /["']?\bResources?["']?\s*[:=]\s*(?:\[\s*)?["']\*["']/.test(around)) hit('cloud-all-rights', m.index, every.startsWith('*') ? 'confirmed' : 'potential', `"${every}" on everything ("*")`);
  }
}

function readCloudYaml(file, hit) {
  const text = file.text.replace(/(^|\s)#[^\n]*/g, (m) => (file.lang === 'yaml' ? blank(m) : m));
  for (const m of text.matchAll(/["']?CidrIp(?:v6)?["']?\s*:\s*["']?(?:0\.0\.0\.0\/0|::\/0)/g)) {
    // The ports stand in the same entry, before or after the address.
    const before = text.slice(Math.max(0, m.index - 260), m.index);
    const after = text.slice(m.index, m.index + 260);
    const entry = before.slice(Math.max(before.lastIndexOf('- '), before.lastIndexOf('{'), before.lastIndexOf('Properties'), 0)) + after.slice(0, /\n\s*-\s|\}/.exec(after.slice(10))?.index ?? 250);
    const doors = openDoors(entry.replace(/["']?FromPort["']?\s*:/, 'from_port =').replace(/["']?ToPort["']?\s*:/, 'to_port =').replace(/["']?IpProtocol["']?\s*:\s*["']?(-1|\w+)["']?/, 'protocol = "$1"'));
    if (doors && !/Egress/.test(before.slice(-400))) hit('cloud-port-open', m.index, 'confirmed', doors);
  }
  for (const m of text.matchAll(/["']?PubliclyAccessible["']?\s*:\s*["']?true/g)) hit('cloud-port-open', m.index, 'confirmed', 'The database gets a public address');
  for (const m of text.matchAll(/["']?AccessControl["']?\s*:\s*["']?(PublicReadWrite|PublicRead)\b/g)) hit('cloud-storage-public', m.index, /Write/.test(m[1]) ? 'confirmed' : !/WebsiteConfiguration/.test(text) && HOLDS_PRIVATE.test(text.slice(Math.max(0, m.index - 200), m.index + 200)) ? 'likely' : 'potential', /Write/.test(m[1]) ? 'Everyone can also change and delete the files' : 'AccessControl: PublicRead');
  for (const m of text.matchAll(/["']?StorageEncrypted["']?\s*:\s*["']?false/g)) hit('cloud-not-encrypted', m.index, 'confirmed', 'StorageEncrypted: false');
  for (const m of text.matchAll(/["']?(?:MinimumProtocolVersion|SslPolicy)["']?\s*:\s*["']?(SSLv3|TLSv1(?:_2016)?|TLSv1\.1_2016|ELBSecurityPolicy-(?:2016-08|2015-05|TLS-1-[01]\S*?))["']?\s*,?\s*$/gm)) hit('old-tls', m.index, 'confirmed', m[1]);
  readPolicies(text, hit);
}
