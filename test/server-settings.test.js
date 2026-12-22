import assert from 'node:assert/strict';
import { test } from 'node:test';
import settings from '../src/checks/project/server-settings.js';
import { makeProject, rulesOf, runCheck } from './helpers.js';

const nginx = (inside) => `server {\n  listen 443 ssl;\n  ${inside}\n}`;
const site = (inside) => `<VirtualHost *:443>\n<Directory /var/www>\n${inside}\n</Directory>\n</VirtualHost>`;
const deploy = (inside, kind = 'Deployment') => `apiVersion: apps/v1\nkind: ${kind}\nmetadata:\n  name: shop\nspec:\n  template:\n    spec:\n      containers:\n        - name: web\n          image: shop:1.2\n          resources:\n            limits:\n              memory: 512Mi\n${inside}`;
const group = (ports, from = '0.0.0.0/0') => `resource "aws_security_group" "web" {\n  ingress {\n    from_port   = ${ports[0]}\n    to_port     = ${ports[1]}\n    protocol    = "tcp"\n    cidr_blocks = ["${from}"]\n  }\n  egress {\n    from_port   = 0\n    to_port     = 0\n    protocol    = "-1"\n    cidr_blocks = ["0.0.0.0/0"]\n  }\n}`;
const policy = (action, effect = 'Allow') => `resource "aws_iam_policy" "p" {\n  policy = jsonencode({\n    Statement = [{\n      Effect   = "${effect}"\n      Action   = "${action}"\n      Resource = "*"\n    }]\n  })\n}`;
const stack = (inside) => `AWSTemplateFormatVersion: "2010-09-09"\nResources:\n${inside}`;

// [rule, what, file, text with the flaw, text without it]
const CASES = [
  ['directory-listing', 'nginx', 'nginx.conf', nginx('autoindex on;'), nginx('# autoindex on;\n  autoindex off;')],
  ['directory-listing', 'Apache', '.htaccess', 'Options +Indexes +FollowSymLinks', 'Options -Indexes +FollowSymLinks'],
  ['directory-listing', 'Apache site', 'site.conf', site('Options Indexes FollowSymLinks'), site('Options FollowSymLinks')],
  ['old-tls', 'nginx', 'nginx.conf', nginx('ssl_protocols TLSv1 TLSv1.1 TLSv1.2;'), nginx('ssl_protocols TLSv1.2 TLSv1.3;')],
  ['old-tls', 'Apache', 'ssl.conf', site('SSLProtocol all -SSLv3'), site('SSLProtocol all -SSLv3 -TLSv1 -TLSv1.1')],
  ['old-tls', 'Node.js', 'server.js', "https.createServer({ key, cert, minVersion: 'TLSv1.1' }, app);", "https.createServer({ key, cert, minVersion: 'TLSv1.2' }, app);"],
  ['old-tls', 'Go', 'main.go', 'c := &tls.Config{MinVersion: tls.VersionTLS10}', 'c := &tls.Config{MinVersion: tls.VersionTLS12}'],
  ['old-tls', 'C#', 'a.cs', 'ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls11;', 'ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;'],
  ['old-tls', 'Terraform', 'main.tf', 'resource "aws_cloudfront_distribution" "d" {\n  viewer_certificate {\n    minimum_protocol_version = "TLSv1"\n  }\n}', 'resource "aws_cloudfront_distribution" "d" {\n  viewer_certificate {\n    minimum_protocol_version = "TLSv1.2_2021"\n  }\n}'],
  ['path-traversal', 'nginx alias', 'nginx.conf', nginx('location /files {\n    alias /data/files/;\n  }'), nginx('location /files/ {\n    alias /data/files/;\n  }')],
  ['compose-privileged', 'cluster', 'k8s/a.yaml', deploy('          securityContext:\n            privileged: true'), deploy('          securityContext:\n            privileged: false')],
  ['compose-privileged', 'shared folder', 'k8s/a.yaml', deploy('      volumes:\n        - name: s\n          hostPath:\n            path: /var/run/docker.sock'), deploy('      volumes:\n        - name: s\n          hostPath:\n            path: /data/shop')],
  ['docker-latest', 'cluster', 'k8s/a.yaml', deploy('        - name: db\n          image: redis:latest'), deploy('        - name: db\n          image: redis:7.4')],
  ['hardcoded-secret', 'cluster secret', 'k8s/s.yaml', `apiVersion: v1\nkind: Secret\nmetadata:\n  name: db\ndata:\n  password: ${Buffer.from('Tr0ub4dor!x').toString('base64')}`, 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: db\nstringData:\n  password: "{{ .Values.password }}"'],
  ['compose-open-database', 'cluster', 'k8s/s.yaml', 'apiVersion: v1\nkind: Service\nspec:\n  type: LoadBalancer\n  ports:\n    - port: 5432', 'apiVersion: v1\nkind: Service\nspec:\n  type: ClusterIP\n  ports:\n    - port: 5432'],
  ['cloud-all-rights', 'cluster role', 'k8s/r.yaml', 'apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRole\nrules:\n  - apiGroups: ["*"]\n    resources: ["*"]\n    verbs: ["*"]', 'apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRole\nrules:\n  - apiGroups: [""]\n    resources: ["pods"]\n    verbs: ["get", "list"]'],
  ['cluster-no-limits', 'cluster', 'k8s/a.yaml', deploy('').replace(/ {10}resources:[\s\S]*Mi\n/, ''), deploy('')],
  ['cloud-port-open', 'remote control', 'main.tf', group([22, 22]), group([443, 443])],
  ['cloud-port-open', 'every port', 'main.tf', group([0, 65535]), group([22, 22], '10.0.0.0/16')],
  ['cloud-port-open', 'database', 'main.tf', 'resource "aws_db_instance" "main" {\n  engine              = "postgres"\n  publicly_accessible = true\n}', 'resource "aws_db_instance" "main" {\n  engine              = "postgres"\n  publicly_accessible = false\n}'],
  ['cloud-port-open', 'Google', 'main.tf', 'resource "google_compute_firewall" "ssh" {\n  allow {\n    protocol = "tcp"\n    ports    = ["22"]\n  }\n  source_ranges = ["0.0.0.0/0"]\n}', 'resource "google_compute_firewall" "web" {\n  allow {\n    protocol = "tcp"\n    ports    = ["80", "443"]\n  }\n  source_ranges = ["0.0.0.0/0"]\n}'],
  ['cloud-port-open', 'CloudFormation', 'stack.yaml', stack('  Web:\n    Type: AWS::EC2::SecurityGroup\n    Properties:\n      SecurityGroupIngress:\n        - IpProtocol: tcp\n          FromPort: 22\n          ToPort: 22\n          CidrIp: 0.0.0.0/0'), stack('  Web:\n    Type: AWS::EC2::SecurityGroup\n    Properties:\n      SecurityGroupIngress:\n        - IpProtocol: tcp\n          FromPort: 443\n          ToPort: 443\n          CidrIp: 0.0.0.0/0\n        - IpProtocol: tcp\n          FromPort: 22\n          ToPort: 22\n          CidrIp: 10.0.0.0/8')],
  ['cloud-storage-public', 'storage', 'main.tf', 'resource "aws_s3_bucket_acl" "backups" {\n  bucket = aws_s3_bucket.backups.id\n  acl    = "public-read"\n}', 'resource "aws_s3_bucket_acl" "backups" {\n  bucket = aws_s3_bucket.backups.id\n  acl    = "private"\n}'],
  ['cloud-not-encrypted', 'database', 'main.tf', 'resource "aws_db_instance" "main" {\n  storage_encrypted = false\n}', 'resource "aws_db_instance" "main" {\n  storage_encrypted = true\n}'],
  ['cloud-all-rights', 'policy', 'main.tf', policy('*'), policy('s3:GetObject')],
  ['cloud-all-rights', 'everything in one service', 'main.tf', policy('s3:*'), policy('s3:ListAllMyBuckets')],
  ['old-tls', 'a database without encryption', 'main.tf', 'resource "azurerm_mysql_server" "m" {\n  ssl_enforcement_enabled = false\n}', 'resource "azurerm_mysql_server" "m" {\n  ssl_enforcement_enabled = true\n}'],
  ['old-tls', 'a part of the nginx settings', 'conf/tls.conf', 'ssl_session_timeout 5m;\nssl_protocols TLSv1 TLSv1.2;', 'ssl_session_timeout 5m;\nssl_protocols TLSv1.2 TLSv1.3;'],
  ['cloud-all-rights', 'a policy that forbids', 'main.tf', policy('*'), policy('*', 'Deny')],
];

for (const [rule, what, path, bad, good] of CASES) {
  test(`${rule}: ${what}`, async () => {
    const flawed = makeProject({ [path]: bad }, { pkg: null });
    assert.equal(settings.applies(flawed), true);
    const hits = await runCheck(settings, flawed);
    assert.ok(rulesOf(hits).includes(rule), `the flaw is found: ${rulesOf(hits)}`);
    assert.ok(!rulesOf(await runCheck(settings, makeProject({ [path]: good }, { pkg: null }))).includes(rule), 'clean settings are left alone');
  });
}

test('open storage is only called likely when its name says that private things are in it', async () => {
  const bucket = (name) => ({ 'main.tf': `resource "aws_s3_bucket_acl" "${name}" {\n  bucket = aws_s3_bucket.${name}.id\n  acl    = "public-read"\n}` });
  const certainty = async (name) => (await runCheck(settings, makeProject(bucket(name), { pkg: null }))).find((h) => h.rule === 'cloud-storage-public').certainty;
  assert.deepEqual([await certainty('customer_files'), await certainty('pictures')], ['likely', 'potential']);
});

test('the line of a flaw in the second part of a cluster file', async () => {
  const project = makeProject({ 'k8s/all.yaml': 'apiVersion: v1\nkind: Namespace\nmetadata:\n  name: shop\n---\napiVersion: v1\nkind: Pod\nmetadata:\n  name: web\nspec:\n  containers:\n    - name: web\n      image: shop\n' }, { pkg: null });
  assert.deepEqual((await runCheck(settings, project)).map((h) => [h.rule, h.line]), [['docker-latest', 13]]);
});

test('an app without such files says so', () => {
  assert.equal(settings.applies(makeProject({ 'a.js': 'export const a = 1;', 'b.yaml': 'name: x' })), false);
});
