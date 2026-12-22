// Rules of Engagement enforcement. This module is the gate every active test passes through.
// It is intentionally strict and fail-closed: if scope is ambiguous, the target is rejected.
import net from 'node:net';
import dns from 'node:dns/promises';
import { config, HARD_CEILINGS } from './config.js';

export class RoeError extends Error {
  constructor(message, code = 'ROE_VIOLATION') {
    super(message);
    this.name = 'RoeError';
    this.code = code;
  }
}

// Private / loopback / link-local / reserved ranges. Probing these requires explicit opt-in,
// because they represent internal infrastructure (SSRF-style blast radius).
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10) return true;
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 0) return true;
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::1') return true; // loopback
    if (v.startsWith('fe80')) return true; // link-local
    if (v.startsWith('fc') || v.startsWith('fd')) return true; // unique-local
    if (v === '::' ) return true;
    return false;
  }
  return false;
}

// Normalize a user-supplied scope into a validated engagement contract.
// Throws RoeError on anything unsafe or ambiguous.
export function buildEngagement(input = {}) {
  const errors = [];

  // 1. Authorization must be explicitly asserted. No assertion => no active testing.
  const authorized = input.authorization?.confirmed === true;
  const authName = String(input.authorization?.authorizedBy || '').trim();
  if (!authorized) errors.push('authorization.confirmed must be true (you must assert you own or are permitted to test the target)');
  if (!authName) errors.push('authorization.authorizedBy is required (name of the person/entity granting permission)');

  // 2. Scope: at least one of a source directory or a target base URL.
  const sourceDir = input.scope?.sourceDir ? String(input.scope.sourceDir) : null;
  const targetUrlRaw = input.scope?.targetUrl ? String(input.scope.targetUrl).trim() : null;

  let targetUrl = null;
  let allowPrivateTargets = input.scope?.allowPrivateTargets === true;
  if (targetUrlRaw) {
    let u;
    try {
      u = new URL(targetUrlRaw);
    } catch {
      errors.push(`scope.targetUrl is not a valid URL: ${targetUrlRaw}`);
    }
    if (u) {
      if (!['http:', 'https:'].includes(u.protocol)) {
        errors.push('scope.targetUrl must be http(s)');
      }
      targetUrl = u;
    }
  }

  if (!sourceDir && !targetUrl) {
    errors.push('scope must include at least one of: scope.sourceDir (code review) or scope.targetUrl (dynamic testing)');
  }

  // 3. Host allowlist. Active probes may only touch the target host plus any explicitly listed extra hosts.
  const allowedHosts = new Set();
  if (targetUrl) allowedHosts.add(targetUrl.hostname.toLowerCase());
  for (const h of input.scope?.extraHosts || []) {
    allowedHosts.add(String(h).toLowerCase());
  }

  // 4. Rate limits: take per-job values but clamp to hard ceilings; never exceed configured defaults either.
  const reqIn = input.limits || {};
  const limits = {
    maxRequests: Math.min(
      Number.isFinite(reqIn.maxRequests) ? reqIn.maxRequests : config.roe.maxRequestsPerJob,
      config.roe.maxRequestsPerJob,
      HARD_CEILINGS.maxRequestsPerJob,
    ),
    requestsPerSecond: Math.min(
      Number.isFinite(reqIn.requestsPerSecond) ? reqIn.requestsPerSecond : config.roe.requestsPerSecond,
      config.roe.requestsPerSecond,
      HARD_CEILINGS.requestsPerSecond,
    ),
    maxConcurrency: Math.min(
      Number.isFinite(reqIn.maxConcurrency) ? reqIn.maxConcurrency : config.roe.maxConcurrency,
      config.roe.maxConcurrency,
      HARD_CEILINGS.maxConcurrency,
    ),
    requestTimeoutMs: config.roe.requestTimeoutMs,
  };

  if (errors.length) {
    throw new RoeError('Scope rejected:\n - ' + errors.join('\n - '), 'SCOPE_INVALID');
  }

  return {
    authorization: { confirmed: true, authorizedBy: authName, note: input.authorization?.note || '' },
    scope: {
      sourceDir,
      targetUrl: targetUrl ? targetUrl.toString() : null,
      targetOrigin: targetUrl ? targetUrl.origin : null,
      allowedHosts: [...allowedHosts],
      allowPrivateTargets,
      // No destructive HTTP methods, ever, unless the caller opts in AND it is non-production.
      allowDestructiveMethods: input.scope?.allowDestructiveMethods === true,
    },
    limits,
  };
}

// Runtime check for a single outbound URL against the engagement scope.
// Resolves DNS and refuses private targets unless opted in. Fail-closed.
export async function assertUrlInScope(engagement, rawUrl) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new RoeError(`Refusing malformed URL: ${rawUrl}`, 'URL_INVALID');
  }
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new RoeError(`Refusing non-http(s) scheme: ${u.protocol}`, 'SCHEME_BLOCKED');
  }
  const host = u.hostname.toLowerCase();
  if (!engagement.scope.allowedHosts.includes(host)) {
    throw new RoeError(`Host out of scope: ${host} (allowed: ${engagement.scope.allowedHosts.join(', ')})`, 'HOST_OUT_OF_SCOPE');
  }

  // Resolve to IPs and block private ranges unless explicitly authorized.
  if (!engagement.scope.allowPrivateTargets) {
    let addrs = [];
    if (net.isIP(host)) {
      addrs = [host];
    } else {
      try {
        const results = await dns.lookup(host, { all: true });
        addrs = results.map((r) => r.address);
      } catch {
        throw new RoeError(`Cannot resolve host ${host}`, 'DNS_FAIL');
      }
    }
    for (const ip of addrs) {
      if (isPrivateIp(ip)) {
        throw new RoeError(
          `Target ${host} resolves to private/internal address ${ip}. Set scope.allowPrivateTargets=true only for an internal target you are explicitly authorized to test.`,
          'PRIVATE_TARGET_BLOCKED',
        );
      }
    }
  }
  return u;
}

export { isPrivateIp };
