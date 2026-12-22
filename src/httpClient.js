// Safe outbound HTTP client used by all dynamic (DAST) analyzers.
// Every request passes the ROE scope check and consumes rate-limiter budget.
// Returns a normalized response record with headers, status, timing, and a truncated body.
import { assertUrlInScope } from './roe.js';
import { log } from './logger.js';

const MAX_BODY_BYTES = 256 * 1024; // never buffer more than 256 KiB of a response

export class ProbeClient {
  constructor(engagement, limiter) {
    this.engagement = engagement;
    this.limiter = limiter;
    this.timeoutMs = engagement.limits.requestTimeoutMs;
  }

  get budgetRemaining() {
    return this.limiter.remaining;
  }

  // method/url/headers/body optional. redirect defaults to 'manual' so analyzers can inspect 3xx.
  async request(url, { method = 'GET', headers = {}, body = null, redirect = 'manual' } = {}) {
    const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
    if (!safeMethods.has(method) && !this.engagement.scope.allowDestructiveMethods) {
      return { skipped: true, reason: `method ${method} blocked by ROE (allowDestructiveMethods=false)`, url, method };
    }

    await assertUrlInScope(this.engagement, url); // throws RoeError if out of scope

    const granted = await this.limiter.acquire();
    if (!granted) {
      return { skipped: true, reason: 'per-job request budget exhausted', url, method };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const started = Date.now();
    try {
      const res = await fetch(url, {
        method,
        headers,
        body,
        redirect,
        signal: controller.signal,
      });
      const elapsedMs = Date.now() - started;

      // Read body with a hard byte cap.
      let text = '';
      let truncated = false;
      const reader = res.body?.getReader?.();
      if (reader) {
        const decoder = new TextDecoder();
        let total = 0;
        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_BODY_BYTES) {
            text += decoder.decode(value.slice(0, Math.max(0, MAX_BODY_BYTES - (total - value.byteLength))));
            truncated = true;
            await reader.cancel();
            break;
          }
          text += decoder.decode(value, { stream: true });
        }
      }

      const headersObj = {};
      for (const [k, v] of res.headers.entries()) headersObj[k.toLowerCase()] = v;

      return {
        skipped: false,
        url,
        method,
        status: res.status,
        statusText: res.statusText,
        headers: headersObj,
        body: text,
        bodyTruncated: truncated,
        elapsedMs,
      };
    } catch (err) {
      return {
        skipped: false,
        error: true,
        url,
        method,
        reason: err.name === 'AbortError' ? `timeout after ${this.timeoutMs}ms` : String(err.message || err),
      };
    } finally {
      clearTimeout(timer);
      this.limiter.release();
    }
  }
}
