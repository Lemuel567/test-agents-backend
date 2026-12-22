// Flaws in the settings of web servers, clusters and cloud accounts.
const field = 'security';
const V = (s) => `CVSS:3.1/${s}`;

export default {
  'directory-listing': {
    field, severity: 'medium', cwe: 'CWE-548', cvss: V('AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N'),
    title: 'Visitors can see a list of all files in a folder',
    why: 'A folder without a start page shows everything in it, including backups and files that nobody links to.',
    fix: 'Switch the list off: remove "autoindex on" in nginx, write "Options -Indexes" in Apache, or leave out serve-index in Node.js.',
  },
  'old-tls': {
    field, severity: 'medium', cwe: 'CWE-327', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N'),
    title: 'Connections with old encryption, or none, are allowed',
    why: 'Someone on the same network may be able to read along. TLS 1.0, TLS 1.1 and everything before them have known weaknesses, and browsers stopped using them in 2020.',
    fix: 'Allow only TLS 1.2 and 1.3.',
    example: 'ssl_protocols TLSv1.2 TLSv1.3;',
  },
  'cloud-port-open': {
    field, severity: 'medium', cwe: 'CWE-668', cvss: V('AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:L/A:N'),
    title: 'A server or database in the cloud is open to the whole internet',
    why: 'Programs try passwords on every open server all day. One weak password or one known flaw is enough to get in.',
    fix: 'Allow only your own address, or connect through a VPN. A database only needs to be reached by your app.',
    example: 'cidr_blocks = ["203.0.113.7/32"]',
  },
  'cloud-storage-public': {
    field, severity: 'high', cwe: 'CWE-552', cvss: V('AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N'),
    title: 'Everyone can open the files in this cloud storage',
    why: 'Many large data leaks came from storage like this. It is only right for files that everybody may see, such as the pictures of a website.',
    fix: 'Make the storage private and let your app hand out links that work for a short time.',
    example: 'acl = "private"',
  },
  'cloud-not-encrypted': {
    field, severity: 'low', cwe: 'CWE-311', cvss: V('AV:P/AC:H/PR:H/UI:N/S:U/C:H/I:N/A:N'),
    title: 'Data in the cloud is stored without encryption',
    why: 'Copies and discarded disks can be read by whoever gets hold of them. Many laws and customers ask for encryption.',
    fix: 'Switch it on. For an existing database, make a copy with encryption and move to that.',
    example: 'storage_encrypted = true',
  },
  'cloud-all-rights': {
    field, severity: 'medium', cwe: 'CWE-250', cvss: V('AV:N/AC:H/PR:L/UI:N/S:U/C:H/I:L/A:L'),
    title: 'A program may do everything in your cloud account',
    why: 'If someone breaks into this program, they can delete your data, read everything and run up a large bill.',
    fix: 'List only the actions and the parts that this program really needs.',
    example: 'actions   = ["s3:GetObject"]\nresources = ["arn:aws:s3:::my-app-uploads/*"]',
  },
  'cluster-no-limits': {
    field: 'reliability', severity: 'low',
    title: 'A container may use all the memory of the server',
    why: 'If this app uses more and more memory, the other apps on the same server stop too.',
    fix: 'Set limits for memory and processor time.',
    example: 'resources:\n  limits:\n    memory: 512Mi\n    cpu: 500m',
  },
};
