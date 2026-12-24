// Encryption and password hashing in every language. Each flaw has the same code done right, which must stay quiet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODE_CHECKS } from '../src/checks/index.js';
import { makeProject, runCheck } from './helpers.js';

const CHECKS = CODE_CHECKS.map((c) => c.check).filter((c) => /^(code-js|code-python|code-php|code-other|encryption|phone)$/.test(c.id));
const FILE = { js: 'crypt.js', py: 'crypt.py', php: 'crypt.php', java: 'src/main/java/shop/Crypt.java', kt: 'src/main/kotlin/shop/Crypt.kt', cs: 'Crypt.cs', go: 'crypt.go', rb: 'crypt.rb', dart: 'lib/crypt.dart', swift: 'Crypt.swift' };

// The rules found in one file, each with the certainty and the note.
async function look(lang, code, more = {}) {
  const project = makeProject({ [FILE[lang]]: code, ...more }, lang === 'js' ? {} : { pkg: null });
  const hits = [];
  for (const check of CHECKS) if (check.applies(project)) hits.push(...await runCheck(check, project));
  return hits;
}

const java = (body, fields = '') => `package shop;\nimport javax.crypto.Cipher;\nimport javax.crypto.spec.*;\nimport java.security.SecureRandom;\npublic class Crypt {\n  ${fields}\n  public static byte[] run(byte[] data, SecretKeySpec key, String password, byte[] salt) throws Exception {\n${body}\n  }\n}\n`;
const kotlin = (body, fields = '') => `package shop\nimport javax.crypto.Cipher\nimport javax.crypto.spec.*\nimport java.security.SecureRandom\nclass Crypt(private val key: SecretKeySpec) {\n  ${fields}\n  fun run(data: ByteArray, password: String, salt: ByteArray): ByteArray {\n${body}\n  }\n}\n`;
const cs = (body, fields = '') => `using System.Security.Cryptography;\nusing System.Text;\npublic class Crypt {\n  ${fields}\n  public byte[] Run(byte[] data, byte[] key, string password, byte[] salt) {\n${body}\n  }\n}\n`;
const go = (body, fields = '') => `package shop\nimport (\n  "crypto/aes"\n  "crypto/cipher"\n  "crypto/rand"\n  "io"\n)\n${fields}\nfunc run(data, key []byte, password string, salt []byte) ([]byte, error) {\n${body}\n}\n`;
const rb = (body) => `require 'openssl'\nclass Crypt\n  def run(data, key, password, salt)\n${body}\n  end\nend\n`;
const py = (body, top = '') => `import os\nimport hashlib\nfrom Crypto.Cipher import AES\n${top}\n\ndef run(data, key, password, salt):\n${body}\n`;
const php = (body) => `<?php\nfunction run($data, $key, $password, $salt) {\n${body}\n}\n`;
const js = (body, top = '') => `const crypto = require('crypto');\n${top}\nexports.run = (data, key, password, salt) => {\n${body}\n};\n`;

// rule, language, flawed, right
const CASES = [
  // The same starting value for every message
  ['weak-encryption', 'java', java('    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");\n    c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, new byte[12]));\n    return c.doFinal(data);'), java('    byte[] iv = new byte[12];\n    new SecureRandom().nextBytes(iv);\n    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");\n    c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));\n    return c.doFinal(data);')],
  ['weak-encryption', 'java', java('    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");\n    c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, IV.getBytes(StandardCharsets.UTF_8)));\n    return c.doFinal(data);', 'private static final String IV = "abcdefghijkl";'), java('    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");\n    c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, makeIv()));\n    return c.doFinal(data);')],
  ['weak-encryption', 'kt', kotlin('    val iv = ByteArray(12)\n    val c = Cipher.getInstance("AES/GCM/NoPadding")\n    c.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))\n    return c.doFinal(data)'), kotlin('    val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }\n    val c = Cipher.getInstance("AES/GCM/NoPadding")\n    c.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))\n    return iv + c.doFinal(data)')],
  ['weak-encryption', 'cs', cs('    using var aes = Aes.Create();\n    aes.Key = key;\n    aes.IV = Encoding.UTF8.GetBytes(StartValue);\n    return aes.CreateEncryptor().TransformFinalBlock(data, 0, data.Length);', 'private const string StartValue = "1234567890123456";'), cs('    using var aes = Aes.Create();\n    aes.Key = key;\n    aes.GenerateIV();\n    return aes.CreateEncryptor().TransformFinalBlock(data, 0, data.Length);')],
  ['weak-encryption', 'cs', cs('    using var aes = Aes.Create();\n    var iv = new byte[16];\n    return aes.CreateEncryptor(key, iv).TransformFinalBlock(data, 0, data.Length);'), cs('    using var aes = Aes.Create();\n    var iv = new byte[16];\n    RandomNumberGenerator.Fill(iv);\n    return aes.CreateEncryptor(key, iv).TransformFinalBlock(data, 0, data.Length);')],
  ['weak-encryption', 'go', go('  block, err := aes.NewCipher(key)\n  if err != nil { return nil, err }\n  iv := []byte("1234567890123456")\n  out := make([]byte, len(data))\n  cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, data)\n  return out, nil'), go('  block, err := aes.NewCipher(key)\n  if err != nil { return nil, err }\n  iv := make([]byte, aes.BlockSize)\n  if _, err := io.ReadFull(rand.Reader, iv); err != nil { return nil, err }\n  out := make([]byte, len(data))\n  cipher.NewCBCEncrypter(block, iv).CryptBlocks(out, data)\n  return append(iv, out...), nil')],
  ['weak-encryption', 'go', go('  block, _ := aes.NewCipher(key)\n  gcm, _ := cipher.NewGCM(block)\n  nonce := make([]byte, gcm.NonceSize())\n  return gcm.Seal(nil, nonce, data, nil), nil'), go('  block, _ := aes.NewCipher(key)\n  gcm, _ := cipher.NewGCM(block)\n  nonce := make([]byte, gcm.NonceSize())\n  if _, err := rand.Read(nonce); err != nil { return nil, err }\n  return gcm.Seal(nonce, nonce, data, nil), nil')],
  ['weak-encryption', 'rb', rb("    cipher = OpenSSL::Cipher.new('aes-256-gcm').encrypt\n    cipher.key = key\n    cipher.iv = '123456789012'\n    cipher.update(data) + cipher.final"), rb("    cipher = OpenSSL::Cipher.new('aes-256-gcm').encrypt\n    cipher.key = key\n    iv = cipher.random_iv\n    iv + cipher.update(data) + cipher.final")],
  ['weak-encryption', 'py', py('    iv = b"1234567890123456"\n    return AES.new(key, AES.MODE_CBC, iv).encrypt(data)'), py('    iv = os.urandom(16)\n    return iv + AES.new(key, AES.MODE_CBC, iv).encrypt(data)')],
  ['weak-encryption', 'py', py('    return Cipher(algorithms.AES(key), modes.CTR(bytes(16))).encryptor().update(data)', 'from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes'), py('    nonce = os.urandom(16)\n    return nonce + Cipher(algorithms.AES(key), modes.CTR(nonce)).encryptor().update(data)', 'from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes')],
  ['weak-encryption', 'php', php('    $iv = str_repeat("\\0", 16);\n    return openssl_encrypt($data, "aes-256-gcm", $key, OPENSSL_RAW_DATA, $iv, $tag);'), php('    $iv = random_bytes(16);\n    return $iv . openssl_encrypt($data, "aes-256-gcm", $key, OPENSSL_RAW_DATA, $iv, $tag);')],
  ['weak-encryption', 'js', js("  return CryptoJS.AES.encrypt(data, key, { iv: CryptoJS.enc.Utf8.parse('1234567890123456') }).toString();", "const CryptoJS = require('crypto-js');"), js('  return CryptoJS.AES.encrypt(data, key, { iv: CryptoJS.lib.WordArray.random(16) }).toString();', "const CryptoJS = require('crypto-js');")],
  ['weak-encryption', 'js', js("  return crypto.webcrypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, key, data);"), js("  const iv = crypto.webcrypto.getRandomValues(new Uint8Array(12));\n  return crypto.webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);")],
  ['weak-encryption', 'dart', "import 'package:encrypt/encrypt.dart';\nfinal iv = IV.fromLength(16);\nString hide(Encrypter e, String text) => e.encrypt(text, iv: iv).base64;\n", "import 'package:encrypt/encrypt.dart';\nString hide(Encrypter e, String text) {\n  final iv = IV.fromSecureRandom(16);\n  return iv.base64 + e.encrypt(text, iv: iv).base64;\n}\n"],
  ['weak-encryption', 'swift', 'import CryptoSwift\nfunc hide(_ data: [UInt8], key: [UInt8]) throws -> [UInt8] {\n  return try AES(key: key, blockMode: CBC(iv: "1234567890123456".bytes)).encrypt(data)\n}\n', 'import CryptoSwift\nfunc hide(_ data: [UInt8], key: [UInt8]) throws -> [UInt8] {\n  let iv = AES.randomIV(AES.blockSize)\n  return try iv + AES(key: key, blockMode: CBC(iv: iv)).encrypt(data)\n}\n'],

  // Hidden data that can be changed
  ['unsealed-encryption', 'js', js("  const d = crypto.createDecipheriv(METHOD, key, data.subarray(0, 16));\n  return Buffer.concat([d.update(data.subarray(16)), d.final()]);", "const METHOD = 'aes-256-cbc';"), js("  const mac = crypto.createHmac('sha256', key).update(data.subarray(32)).digest();\n  if (!crypto.timingSafeEqual(mac, data.subarray(0, 32))) throw new Error('changed');\n  const d = crypto.createDecipheriv(METHOD, key, data.subarray(32, 48));\n  return Buffer.concat([d.update(data.subarray(48)), d.final()]);", "const METHOD = 'aes-256-cbc';")],
  ['unsealed-encryption', 'js', js('  return CryptoJS.AES.decrypt(data, key).toString(CryptoJS.enc.Utf8);', "const CryptoJS = require('crypto-js');"), js("  const d = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));\n  d.setAuthTag(data.subarray(12, 28));\n  return Buffer.concat([d.update(data.subarray(28)), d.final()]);")],
  ['unsealed-encryption', 'py', py('    return AES.new(key, AES.MODE_CBC, data[:16]).decrypt(data[16:])'), py('    cipher = AES.new(key, AES.MODE_GCM, nonce=data[:12])\n    return cipher.decrypt_and_verify(data[28:], data[12:28])')],
  ['unsealed-encryption', 'php', php('    return openssl_decrypt(substr($data, 16), "AES-256-CBC", $key, OPENSSL_RAW_DATA, substr($data, 0, 16));'), php('    $mac = hash_hmac("sha256", substr($data, 32), $key, true);\n    if (!hash_equals($mac, substr($data, 0, 32))) { return null; }\n    return openssl_decrypt(substr($data, 48), "AES-256-CBC", $key, OPENSSL_RAW_DATA, substr($data, 32, 16));')],
  ['unsealed-encryption', 'java', java('    Cipher c = Cipher.getInstance(METHOD);\n    c.init(Cipher.DECRYPT_MODE, key, new IvParameterSpec(data, 0, 16));\n    return c.doFinal(data, 16, data.length - 16);', 'private static final String METHOD = "AES/CBC/PKCS5Padding";'), java('    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");\n    c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, data, 0, 12));\n    return c.doFinal(data, 12, data.length - 12);')],
  ['unsealed-encryption', 'kt', kotlin('    val c = Cipher.getInstance("AES/CTR/NoPadding")\n    c.init(Cipher.DECRYPT_MODE, key, IvParameterSpec(data, 0, 16))\n    return c.doFinal(data, 16, data.size - 16)'), kotlin('    val c = Cipher.getInstance("ChaCha20-Poly1305")\n    c.init(Cipher.DECRYPT_MODE, key, IvParameterSpec(data, 0, 12))\n    return c.doFinal(data, 12, data.size - 12)')],
  ['unsealed-encryption', 'cs', cs('    using var aes = Aes.Create();\n    return aes.CreateDecryptor(key, data[..16]).TransformFinalBlock(data, 16, data.Length - 16);'), cs('    using var gcm = new AesGcm(key, 16);\n    var plain = new byte[data.Length - 28];\n    gcm.Decrypt(data.AsSpan(0, 12), data.AsSpan(28), data.AsSpan(12, 16), plain);\n    return plain;')],
  ['unsealed-encryption', 'go', go('  block, err := aes.NewCipher(key)\n  if err != nil { return nil, err }\n  cipher.NewCBCDecrypter(block, data[:16]).CryptBlocks(data[16:], data[16:])\n  return data[16:], nil'), go('  block, err := aes.NewCipher(key)\n  if err != nil { return nil, err }\n  gcm, err := cipher.NewGCM(block)\n  if err != nil { return nil, err }\n  return gcm.Open(nil, data[:12], data[12:], nil)')],
  ['unsealed-encryption', 'rb', rb("    cipher = OpenSSL::Cipher.new('aes-256-cbc').decrypt\n    cipher.key = key\n    cipher.iv = data[0, 16]\n    cipher.update(data[16..]) + cipher.final"), rb("    cipher = OpenSSL::Cipher.new('aes-256-gcm').decrypt\n    cipher.key = key\n    cipher.iv = data[0, 12]\n    cipher.auth_tag = data[12, 16]\n    cipher.update(data[28..]) + cipher.final")],

  // RSA with the old padding
  ['old-rsa-padding', 'java', java('    Cipher c = Cipher.getInstance("RSA/ECB/PKCS1Padding");\n    c.init(Cipher.DECRYPT_MODE, privateKey);\n    return c.doFinal(data);'), java('    Cipher c = Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding");\n    c.init(Cipher.DECRYPT_MODE, privateKey);\n    return c.doFinal(data);')],
  ['old-rsa-padding', 'kt', kotlin('    val c = Cipher.getInstance("RSA")\n    c.init(Cipher.ENCRYPT_MODE, publicKey)\n    return c.doFinal(data)'), kotlin('    val s = Signature.getInstance("SHA256withRSA")\n    s.initSign(privateKey)\n    return s.sign()')],
  ['old-rsa-padding', 'js', js('  return crypto.privateDecrypt({ key, padding: crypto.constants.RSA_PKCS1_PADDING }, data);'), js("  return crypto.privateDecrypt({ key, oaepHash: 'sha256' }, data);")],
  ['old-rsa-padding', 'py', py('    return PKCS1_v1_5.new(key).encrypt(data)', 'from Crypto.Cipher import PKCS1_v1_5'), py('    return PKCS1_v1_5.new(key).sign(data)', 'from Crypto.Signature import PKCS1_v1_5')],
  ['old-rsa-padding', 'py', py('    return private_key.decrypt(data, padding.PKCS1v15())', 'from cryptography.hazmat.primitives.asymmetric import padding'), py('    return private_key.sign(data, padding.PKCS1v15(), hashes.SHA256())', 'from cryptography.hazmat.primitives.asymmetric import padding')],
  ['old-rsa-padding', 'php', php('    openssl_private_decrypt($data, $plain, $key);\n    return $plain;'), php('    openssl_private_decrypt($data, $plain, $key, OPENSSL_PKCS1_OAEP_PADDING);\n    return $plain;')],
  ['old-rsa-padding', 'cs', cs('    using var rsa = RSA.Create(2048);\n    return rsa.Encrypt(data, RSAEncryptionPadding.Pkcs1);'), cs('    using var rsa = RSA.Create(2048);\n    return rsa.Encrypt(data, RSAEncryptionPadding.OaepSHA256);')],
  ['old-rsa-padding', 'go', go('  return rsa.DecryptPKCS1v15(rand.Reader, privateKey, data)'), go('  return rsa.DecryptOAEP(sha256.New(), rand.Reader, privateKey, data, nil)')],
  ['old-rsa-padding', 'rb', rb('    OpenSSL::PKey::RSA.new(key).private_decrypt(data)'), rb('    OpenSSL::PKey::RSA.new(key).private_decrypt(data, OpenSSL::PKey::RSA::PKCS1_OAEP_PADDING)')],

  // One salt for every password
  ['same-salt', 'js', js("  return crypto.scryptSync(password, 'salt', 64).toString('hex');"), js("  const own = crypto.randomBytes(16);\n  return `${own.toString('hex')}:${crypto.scryptSync(password, own, 64).toString('hex')}`;")],
  ['same-salt', 'js', js('  return crypto.pbkdf2Sync(password, SALT, 600000, 64, \'sha512\').toString(\'hex\');', "const SALT = 'pepper-and-salt';"), js("  return crypto.pbkdf2Sync(password, salt, 600000, 64, 'sha512').toString('hex');")],
  ['same-salt', 'py', py("    return hashlib.pbkdf2_hmac('sha256', password.encode(), b'shop', 600000)"), py("    own = os.urandom(16)\n    return own + hashlib.pbkdf2_hmac('sha256', password.encode(), own, 600000)")],
  ['same-salt', 'php', php('    return hash_pbkdf2("sha256", $password, "shop-salt", 600000, 64);'), php('    $own = random_bytes(16);\n    return bin2hex($own) . hash_pbkdf2("sha256", $password, $own, 600000, 64);')],
  ['same-salt', 'java', java('    PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), SALT, 600000, 256);\n    return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();', 'private static final byte[] SALT = { 1, 2, 3, 4, 5, 6, 7, 8 };'), java('    PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, 600000, 256);\n    return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();')],
  ['same-salt', 'cs', cs('    return Rfc2898DeriveBytes.Pbkdf2(password, Encoding.UTF8.GetBytes("shop-salt"), 600000, HashAlgorithmName.SHA256, 32);'), cs('    var own = RandomNumberGenerator.GetBytes(16);\n    return Rfc2898DeriveBytes.Pbkdf2(password, own, 600000, HashAlgorithmName.SHA256, 32);')],
  ['same-salt', 'go', go('  return argon2.IDKey([]byte(password), []byte("shop-salt"), 1, 64*1024, 4, 32), nil'), go('  own := make([]byte, 16)\n  if _, err := rand.Read(own); err != nil { return nil, err }\n  return append(own, argon2.IDKey([]byte(password), own, 1, 64*1024, 4, 32)...), nil')],
  ['same-salt', 'rb', rb("    OpenSSL::KDF.pbkdf2_hmac(password, salt: 'shop-salt', iterations: 600_000, length: 32, hash: 'sha256')"), rb("    own = SecureRandom.random_bytes(16)\n    own + OpenSSL::KDF.pbkdf2_hmac(password, salt: own, iterations: 600_000, length: 32, hash: 'sha256')")],

  // Hashing that is set too fast
  ['low-hash-rounds', 'js', js("  return crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');"), js("  return crypto.pbkdf2Sync(password, salt, 600000, 64, 'sha512').toString('hex');")],
  ['low-hash-rounds', 'py', py("    return hashlib.pbkdf2_hmac('sha256', password.encode(), salt, ROUNDS)", 'ROUNDS = 10_000'), py("    return hashlib.pbkdf2_hmac('sha256', password.encode(), salt, ROUNDS)", 'ROUNDS = 600_000')],
  ['low-hash-rounds', 'py', py('    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(4))', 'import bcrypt'), py('    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(12))', 'import bcrypt')],
  ['low-hash-rounds', 'php', php("    return password_hash($password, PASSWORD_BCRYPT, ['cost' => 5]);"), php("    return password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);")],
  ['low-hash-rounds', 'java', java('    return new BCryptPasswordEncoder(4).encode(password).getBytes();'), java('    return new BCryptPasswordEncoder(12).encode(password).getBytes();')],
  ['low-hash-rounds', 'kt', kotlin('    val spec = PBEKeySpec(password.toCharArray(), salt, 1000, 256)\n    return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded'), kotlin('    val spec = PBEKeySpec(password.toCharArray(), salt, 600_000, 256)\n    return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded')],
  ['low-hash-rounds', 'cs', cs('    return new Rfc2898DeriveBytes(password, salt, 1000, HashAlgorithmName.SHA256).GetBytes(32);'), cs('    return new Rfc2898DeriveBytes(password, salt, 600_000, HashAlgorithmName.SHA256).GetBytes(32);')],
  ['low-hash-rounds', 'cs', cs('    return Encoding.UTF8.GetBytes(BCrypt.Net.BCrypt.HashPassword(password, workFactor: 5));'), cs('    return Encoding.UTF8.GetBytes(BCrypt.Net.BCrypt.HashPassword(password, workFactor: 12));')],
  ['low-hash-rounds', 'go', go('  return bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)'), go('  return bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)')],
  ['low-hash-rounds', 'rb', rb('    BCrypt::Password.create(password, cost: 4)'), rb('    BCrypt::Password.create(password, cost: 12)')],
];

test('encryption and password hashing in every language', async () => {
  for (const [rule, lang, flawed, right] of CASES) {
    const place = `${rule} in ${lang}:\n${flawed}`;
    assert.ok((await look(lang, flawed)).some((h) => h.rule === rule), `missed ${place}`);
    const alarms = (await look(lang, right)).filter((h) => /^(weak-encryption|unsealed-encryption|old-rsa-padding|same-salt|low-hash-rounds)$/.test(h.rule));
    assert.deepEqual(alarms.map((h) => `${h.rule}: ${h.note}`), [], `false alarm in ${lang}:\n${right}`);
  }
});

const OURS = /^(weak-encryption|unsealed-encryption|old-rsa-padding|same-salt|low-hash-rounds)$/;
const notes = async (lang, code, more) => (await look(lang, code, more)).filter((h) => OURS.test(h.rule)).map((h) => `${h.rule} (${h.certainty})${h.note ? `: ${h.note}` : ''}`);

// Code that looks like one of these mistakes and is none
const FINE = [
  ['java', 'the start is read from the message', java('    byte[] iv = new byte[12];\n    System.arraycopy(data, 0, iv, 0, 12);\n    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");\n    c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));\n    return c.doFinal(data, 12, data.length - 12);')],
  ['java', 'the start is handed over, and another function has a fixed one that is not used', `${java('    return null;', 'static byte[] hide(byte[] data, SecretKeySpec key, byte[] iv) throws Exception {\n    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");\n    c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));\n    return c.doFinal(data);\n  }\n  static int size() { byte[] iv = new byte[12]; return iv.length; }')}`],
  ['java', 'RSA has no ECB mode, whatever the name says', java('    Cipher c = Cipher.getInstance("RSA/ECB/OAEPPadding");\n    c.init(Cipher.ENCRYPT_MODE, publicKey);\n    return c.doFinal(data);')],
  ['cs', 'the start is copied from the message', cs('    using var aes = new AesGcm(key, 16);\n    var nonce = new byte[12];\n    Array.Copy(data, 0, nonce, 0, 12);\n    aes.Encrypt(nonce, data, data, nonce);\n    return data;')],
  ['go', 'the start is the first part of the message', go('  block, _ := aes.NewCipher(key)\n  gcm, _ := cipher.NewGCM(block)\n  nonce := data[:12]\n  return gcm.Seal(nil, nonce, data[12:], nil), nil')],
  ['py', 'the start is the first part of the message', py('    iv = data[:12]\n    return AES.new(key, AES.MODE_GCM, nonce=iv).decrypt_and_verify(data[28:], data[12:28])')],
  ['js', 'a class that is given its start', "const crypto = require('crypto');\nclass Hider {\n  constructor(key, iv) {\n    this.key = key;\n    this.iv = iv;\n  }\n  hide(data) {\n    const c = crypto.createCipheriv('aes-256-gcm', this.key, this.iv);\n    return Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);\n  }\n}\nmodule.exports = { Hider };\n"],
  ['js', 'a strong secret becomes a key', js("  return crypto.createCipheriv('aes-256-gcm', crypto.scryptSync(process.env.SECRET, 'salt', 32), crypto.randomBytes(12)).update(data);")],
  ['js', 'a strong secret under the name password', js("  return crypto.scryptSync(password, 'salt', 32);", "const password = process.env.FILE_PASSWORD;").replace('(data, key, password, salt)', '(data)')],
  ['js', 'keys made from other keys', js("  return crypto.webcrypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(16), info: data }, password, 256);")],
  ['php', 'the price of a product', php("    User::create(['name' => 'Ama', 'password' => Hash::make($password)]);\n    return Product::create(['name' => 'Tea', 'cost' => 5]);")],
  ['php', 'the salt stands in the stored hash', php('    return hash_equals($data, crypt($password, $data));')],
  ['py', 'fewer rounds in the tests', "class Config:\n    BCRYPT_LOG_ROUNDS = 13\n\nclass TestingConfig(Config):\n    BCRYPT_LOG_ROUNDS = 4\n"],
  ['rb', 'fewer rounds in the tests', "Devise.setup do |config|\n  config.stretches = Rails.env.test? ? 1 : 12\n  # bcrypt\nend\n"],
  ['go', 'the hash comes first since Go 1.24', go('  return pbkdf2.Key(sha256.New, password, salt, 600_000, 32)')],
  ['cs', 'a signature is no encryption', cs('    using var rsa = RSA.Create(2048);\n    return rsa.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);')],
];

test('code that only looks like it stays quiet', async () => {
  for (const [lang, title, code] of FINE) assert.deepEqual(await notes(lang, code), [], `${title} (${lang}):\n${code}`);
});

test('how sure it is depends on where the hidden data comes from', async () => {
  const own = js("  const d = crypto.createDecipheriv('aes-256-cbc', process.env.KEY, data.subarray(0, 16));\n  return Buffer.concat([d.update(data.subarray(16)), d.final()]).toString();").replace('exports.run = (data, key, password, salt) =>', 'exports.openText = (data) =>');
  assert.deepEqual(await notes('js', own), ['unsealed-encryption (potential): This matters when others can get at the hidden data, such as in a cookie, a link or a file']);
  const server = { 'server.js': "const app = require('express')();\nconst { openText } = require('./crypt');\napp.get('/me', (req, res) => { res.send(openText(req.cookies.me)); });\n" };
  assert.deepEqual(await notes('js', own, server), ['unsealed-encryption (likely): The data comes from a visitor']);
});

test('a start or a salt from the settings is the same every time too', async () => {
  assert.deepEqual(await notes('js', js("  return crypto.createCipheriv('aes-256-gcm', key, Buffer.from(process.env.CRYPT_IV, 'hex')).update(data);")), ['weak-encryption (likely): The starting value (IV) comes from a setting, so it is the same every time']);
  assert.deepEqual(await notes('py', "import hashlib, os\n\ndef run(password):\n    return hashlib.pbkdf2_hmac('sha256', password.encode(), os.environ['SALT'].encode(), 600000)\n"), ['same-salt (likely)']);
});

test('a value is followed to a constant in another file, a small function, and the calls of the function around it', async () => {
  const START = 'weak-encryption (likely): The starting value (IV) is the same every time';
  const ruby = { 'config/initializers/key.rb': "RG_IV = 'abcdefghijklmnop'\n" };
  const rails = "module Encryption\n  def self.hide(val)\n    aes = OpenSSL::Cipher.new(cipher_type)\n    aes.encrypt\n    aes.iv = iv[0..15] if iv != nil\n    aes.update(val) + aes.final\n  end\n\n  def self.show(val)\n    aes = OpenSSL::Cipher.new(cipher_type)\n    aes.decrypt\n    aes.update(val) + aes.final\n  end\n\n  def self.iv\n    raise 'No IV' if !(RG_IV)\n    RG_IV\n  end\n\n  def self.cipher_type\n    'aes-256-cbc'\n  end\nend\n";
  assert.deepEqual((await notes('rb', rails, ruby)).map((n) => n.split(':')[0]).sort(), ['unsealed-encryption (potential)', 'weak-encryption (likely)']);
  const page = (iv) => `<?php\ndefine ("ALGO", "aes-128-cbc");\ndefine ("START", "1234567812345678");\nfunction hide ($text, $key, $iv) {\n    return openssl_encrypt($text, ALGO, $key, OPENSSL_RAW_DATA, $iv);\n}\nfunction show ($text, $key, $iv) {\n    return openssl_decrypt($text, ALGO, $key, OPENSSL_RAW_DATA, $iv);\n}\necho hide("userid:2", $key, ${iv});\n`;
  assert.deepEqual((await notes('php', page('START'))).map((n) => n.split(':')[0]).sort(), ['unsealed-encryption (potential)', 'weak-encryption (likely)']);
  assert.deepEqual((await notes('php', page('random_bytes(16)'))).map((n) => n.split(':')[0]), ['unsealed-encryption (potential)']);
  assert.deepEqual(await notes('java', java('    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");\n    c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, start()));\n    return c.doFinal(data);\n  }\n  private static byte[] start() {\n    return "abcdefghijkl".getBytes();')), [START]);
  assert.deepEqual(await notes('js', js("  return crypto.createCipheriv('aes-256-gcm', key, START.slice(0, 12)).update(data);", "const { START } = require('./settings');"), { 'settings.js': "exports.START = 'abcdefghijklmnop';\n" }), [START]);
});

test('rounds are read from constants, sums and settings files', async () => {
  const rounds = async (lang, code, more) => (await notes(lang, code, more)).filter((n) => n.startsWith('low'));
  assert.deepEqual(await rounds('js', js("  return crypto.pbkdf2Sync(password, salt, ROUNDS, 64, 'sha512');", 'const ROUNDS = 10 * 1000;')), ['low-hash-rounds (confirmed): Only 10,000 rounds of PBKDF2']);
  assert.deepEqual(await rounds('js', js("  return crypto.webcrypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1000 }, await keyOf(password), 256);").replace('=> {', '=> {').replace('exports.run = (', 'exports.run = async (')), ['low-hash-rounds (confirmed): Only 1,000 rounds of PBKDF2']);
  assert.deepEqual(await rounds('rb', "Devise.setup do |config|\n  config.stretches = 1\nend\n"), ['low-hash-rounds (confirmed): bcrypt with a cost of 1']);
  assert.deepEqual(await rounds('php', php("    $options = ['cost' => 6];\n    return password_hash($password, PASSWORD_BCRYPT, $options);")), ['low-hash-rounds (confirmed): bcrypt with a cost of 6']);
  assert.deepEqual(await rounds('php', '<?php\n', { 'config/hashing.php': "<?php\nreturn [\n    'driver' => 'bcrypt',\n    'bcrypt' => ['rounds' => env('BCRYPT_ROUNDS', 5)],\n];\n" }), ['low-hash-rounds (confirmed): bcrypt with a cost of 5']);
  assert.deepEqual(await rounds('go', go('  return pbkdf2.Key([]byte(password), salt, 4096, 32, sha256.New), nil')), ['low-hash-rounds (confirmed): Only 4,096 rounds of PBKDF2']);
  assert.deepEqual(await rounds('go', go('  return bcrypt.GenerateFromPassword([]byte(password), 8)')), ['low-hash-rounds (confirmed): bcrypt with a cost of 8']);
});

test('values that refer to each other do not go round in circles', async () => {
  const names = Array.from({ length: 40 }, (_, i) => `v${i}`);
  const code = `const crypto = require('crypto');\n${names.map((n) => names.map((other) => `${n} = ${other};`).join('\n')).join('\n')}\nexports.run = (data, key) => crypto.createCipheriv('aes-256-gcm', key, v0).update(data);\nexports.open = (data, key) => crypto.createDecipheriv(v1, key, v2).update(data);\nexports.hash = (password) => crypto.pbkdf2Sync(password, v3, v4, 64, 'sha512');\n`;
  const start = performance.now();
  await notes('js', code);
  assert.ok(performance.now() - start < 3000);
});

// Keys: language, code with the word KEY where the key stands, the key written out, and the key from a setting
const WRITTEN = [
  ['js', "const crypto = require('crypto');\nexports.hide = (t, iv) => crypto.createCipheriv('aes-256-gcm', KEY, iv).update(t);\n", "'our little shop 2024'", "Buffer.from(process.env.CRYPT, 'hex')"],
  ['js', "const crypto = require('crypto');\nconst raw = KEY;\nexports.hide = (t, iv) => crypto.createCipheriv('aes-256-gcm', raw, iv).update(t);\n", "Buffer.from('our little shop 2024')", 'loadKey()'],
  ['js', "const crypto = require('crypto');\nconst raw = crypto.createHash('sha256').update(KEY).digest();\nexports.hide = (t, iv) => crypto.createCipheriv('aes-256-gcm', raw, iv).update(t);\n", "'our little shop 2024'", 'process.env.CRYPT'],
  ['js', "import CryptoJS from 'crypto-js';\nexport const hide = (t) => CryptoJS.AES.encrypt(t, KEY).toString();\n", "'our little shop 2024'", 'process.env.CRYPT'],
  ['js', "import { SignJWT } from 'jose';\nconst raw = new TextEncoder().encode(KEY);\nexport const make = (u) => new SignJWT({ id: u.id }).setExpirationTime('1h').sign(raw);\n", "'our little shop 2024'", 'process.env.SIGN'],
  ['py', 'import os\nfrom Crypto.Cipher import AES\nRAW = KEY\n\ndef hide(t, iv):\n    return AES.new(RAW, AES.MODE_GCM, nonce=iv).encrypt(t)\n', "b'our little shop 2024'", "bytes.fromhex(os.environ['CRYPT'])"],
  ['py', 'from django.conf import settings\nfrom cryptography.fernet import Fernet\nbox = Fernet(KEY)\n', "b'our little shop 2024'", 'settings.CRYPT'],
  ['py', "import jwt, os\n\ndef make(u):\n    return jwt.encode({'id': u.id, 'exp': later()}, KEY, algorithm='HS256')\n", "'our little shop 2024'", "os.getenv('SIGN')"],
  ['py', "import hmac\n\ndef sign(t, key):\n    return hmac.new(KEY, t, 'sha256').hexdigest()\n", "b'our little shop 2024'", 'key'],
  ['php', "<?php\nconst RAW = KEY;\nfunction hide($t, $iv) {\n    return openssl_encrypt($t, 'aes-256-gcm', RAW, 0, $iv, $tag);\n}\n", "'our little shop 2024'", "getenv('CRYPT')"],
  ['php', "<?php\nuse Firebase\\JWT\\JWT;\nfunction make($u) {\n    return JWT::encode(['id' => $u->id, 'exp' => time() + 900], KEY, 'HS256');\n}\n", "'our little shop 2024'", "config('app.sign')"],
  ['php', "<?php\nfunction sign($t, $key) {\n    return hash_hmac('sha256', $t, KEY);\n}\n", "'our little shop 2024'", '$key'],
  ['java', 'import javax.crypto.spec.SecretKeySpec;\nclass Crypt {\n  private static final String RAW = KEY;\n  static SecretKeySpec key() {\n    return new SecretKeySpec(RAW.getBytes(), "AES");\n  }\n}\n', '"our little shop 2024"', 'System.getenv("CRYPT")'],
  ['java', 'import javax.crypto.spec.SecretKeySpec;\nclass Crypt {\n  static SecretKeySpec key(byte[] raw) {\n    return new SecretKeySpec(KEY, "AES");\n  }\n}\n', 'new byte[] { 12, 7, 99, 4 }', 'raw'],
  ['java', 'import com.auth0.jwt.algorithms.Algorithm;\nclass Crypt {\n  @Value("${jwt.sign}")\n  private String sign;\n  Algorithm a() { return Algorithm.HMAC256(KEY); }\n}\n', '"our little shop 2024"', 'sign'],
  ['java', 'import io.jsonwebtoken.Jwts;\nclass Crypt {\n  String make(User u, Key key) {\n    return Jwts.builder().setSubject(u.getId()).setExpiration(later()).signWith(SignatureAlgorithm.HS256, KEY).compact();\n  }\n}\n', '"our little shop 2024"', 'key'],
  ['kt', 'import javax.crypto.spec.SecretKeySpec\nclass Crypt(private val given: String) {\n  private val raw = KEY\n  fun key() = SecretKeySpec(raw.toByteArray(), "AES")\n}\n', '"our little shop 2024"', 'given'],
  ['cs', 'using System.Security.Cryptography;\nclass Crypt {\n  byte[] Hide(byte[] t) {\n    using var aes = Aes.Create();\n    aes.Key = Encoding.UTF8.GetBytes(KEY);\n    return aes.EncryptCbc(t, aes.IV);\n  }\n}\n', '"our little shop 2024"', '_config["Crypt"]'],
  ['cs', 'class Crypt {\n  object Key(WebApplicationBuilder builder) { return new SymmetricSecurityKey(Encoding.UTF8.GetBytes(KEY)); }\n}\n'.replace('object Key', 'object Sign'), '"our little shop 2024"', 'builder.Configuration["Jwt:Sign"]'],
  ['go', 'package a\n\nimport "crypto/aes"\n\nvar raw = []byte(KEY)\n\nfunc block() (cipher.Block, error) {\n  return aes.NewCipher(raw)\n}\n', '"our little shop 2024"', 'os.Getenv("CRYPT")'],
  ['go', 'package a\n\nimport "github.com/golang-jwt/jwt/v5"\n\nfunc read(text string) (*jwt.Token, error) {\n  return jwt.Parse(text, func(t *jwt.Token) (interface{}, error) {\n    return []byte(KEY), nil\n  })\n}\n', '"our little shop 2024"', 'os.Getenv("SIGN")'],
  ['rb', "require 'openssl'\ndef hide(t)\n  c = OpenSSL::Cipher.new('aes-256-gcm').encrypt\n  c.key = KEY\n  c.random_iv\n  c.update(t) + c.final\nend\n", "'our little shop 2024'", "ENV.fetch('CRYPT')"],
  ['rb', "require 'jwt'\ndef make(u)\n  JWT.encode({ id: u.id, exp: 1.hour.from_now.to_i }, KEY, 'HS256')\nend\n", "'our little shop 2024'", 'Rails.application.secret_key_base'],
  ['dart', "import 'package:encrypt/encrypt.dart';\nfinal key = Key.fromUtf8(KEY);\nfinal box = Encrypter(AES(key));\n", "'our little shop 2024'", "const String.fromEnvironment('CRYPT')"],
  ['swift', 'import CryptoKit\nfunc hide(_ t: Data, raw: Data) throws -> Data {\n  return try AES.GCM.seal(t, using: SymmetricKey(data: KEY)).combined!\n}\n', '"our little shop 2024".data(using: .utf8)!', 'raw'],
];

test('keys that are written in the code are found, and keys from a setting are not', async () => {
  const keys = async (lang, code) => (await look(lang, code)).filter((h) => h.rule === 'hardcoded-secret');
  for (const [lang, code, written, setting] of WRITTEN) {
    const flawed = code.replace('KEY', () => written);
    const found = await keys(lang, flawed);
    const line = flawed.slice(0, flawed.indexOf(written)).split('\n').length;
    assert.ok(found.length && found.every((h) => h.line === line), `missed in ${lang}, or in the wrong line (${found.map((h) => h.line)}):\n${flawed}`);
    if (/our/.test(written)) assert.ok(found.some((h) => h.secrets?.includes('our little shop 2024')), `the report would show the key:\n${flawed}`);
    const right = code.replace('KEY', () => setting);
    assert.deepEqual((await keys(lang, right)).map((h) => h.note), [], `false alarm in ${lang}:\n${right}`);
  }
});

test('a key in another file is reported where it is written', async () => {
  const hits = await look('js', "const crypto = require('crypto');\nconst { CRYPT_KEY } = require('./settings');\nexports.hide = (t, iv) => crypto.createCipheriv('aes-256-gcm', CRYPT_KEY, iv).update(t);\n", { 'settings.js': "\nmodule.exports = {\n  CRYPT_KEY: 'our little shop 2024',\n};\n" });
  assert.deepEqual(hits.filter((h) => /signing|hides data/.test(h.note ?? '')).map((h) => `${h.file}:${h.line}`), ['settings.js:3']);
});

test('fixed words that well-known protocols use as a key are not secrets', async () => {
  const code = (label) => `const crypto = require('crypto');\nexports.check = (d) => {\n  const k = crypto.createHmac('sha256', '${label}').update(process.env.BOT_TOKEN).digest();\n  return crypto.createHmac('sha256', k).update(d).digest('hex');\n};\n`;
  const found = async (label) => (await look('js', code(label))).filter((h) => h.rule === 'hardcoded-secret').map((h) => h.note);
  for (const label of ['WebAppData', 'Bitcoin seed']) assert.deepEqual(await found(label), [], label);
  assert.deepEqual(await found('our little shop'), ['The signing key is written out']);
});

// Language, file, a built-in key for a missing setting, and the same setting without one
const SPARE = [
  ['a.py', "import os\nKEY = os.environ.get('JWT_SECRET') or 'our little shop'\n", "import os\nKEY = os.environ.get('JWT_SECRET') or stop('JWT_SECRET is missing')\n"],
  ['a.php', "<?php\n$key = $_ENV['JWT_SECRET'] ?? 'our little shop';\n", "<?php\n$key = $_ENV['JWT_SECRET'] ?? null;\n$ends = $_ENV['JWT_EXPIRES'] ?? '15 minutes';\n"],
  ['a.php', "<?php\n$key = getenv('JWT_SECRET') ?: 'our little shop';\n", "<?php\n$key = getenv('JWT_SECRET') ?: stop();\n$name = getenv('SESSION_NAME') ?: 'shop';\n"],
  ['config/jwt.php', "<?php\nreturn [\n  'secret' => env('JWT_SECRET', 'our little shop'),\n];\n", "<?php\nreturn [\n  'secret' => env('JWT_SECRET'),\n  'driver' => env('SESSION_DRIVER', 'file'),\n  'life' => env('SESSION_LIFETIME', '120'),\n  'mail' => env('MAIL_ENCRYPTION', 'tls'),\n  'cookie' => env('SESSION_COOKIE', 'shop_session'),\n  'passwords' => env('AUTH_PASSWORD_BROKER', 'users'),\n  'table' => env('AUTH_PASSWORD_RESET_TOKEN_TABLE', 'password_reset_tokens'),\n  'same_site' => env('SESSION_SAME_SITE', 'lax'),\n];\n"],
  ['docker-compose.yml', 'services:\n  web:\n    image: web:1\n    environment:\n      JWT_SECRET: ${JWT_SECRET:-our-little-shop}\n', 'services:\n  web:\n    image: web:1\n    environment:\n      JWT_SECRET: ${JWT_SECRET:?JWT_SECRET is missing}\n      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-postgres}\n'],
];

test('a built-in key for a missing setting is found in Python, PHP and compose files', async () => {
  const spare = async (path, text) => {
    const project = makeProject({ [path]: text }, { pkg: null });
    const hits = [];
    for (const { check } of CODE_CHECKS) if (check.id !== 'package-problems' && check.applies(project)) hits.push(...await runCheck(check, project));
    return hits.filter((h) => h.rule === 'default-secret').map((h) => h.note);
  };
  for (const [path, flawed, right] of SPARE) {
    assert.deepEqual(await spare(path, flawed), ['Used when JWT_SECRET is missing'], flawed);
    assert.deepEqual(await spare(path, right), [], `false alarm:\n${right}`);
  }
});
