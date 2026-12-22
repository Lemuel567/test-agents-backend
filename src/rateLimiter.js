// Token-bucket rate limiter + concurrency gate + hard request budget.
// This is the mechanism that keeps active probing polite and bounded (Rule of Engagement #4: no DoS).
export class RateLimiter {
  constructor({ requestsPerSecond, maxConcurrency, maxRequests }) {
    this.rate = Math.max(0.1, requestsPerSecond);
    this.capacity = Math.max(1, Math.ceil(requestsPerSecond));
    this.tokens = this.capacity;
    this.last = Date.now();
    this.maxConcurrency = Math.max(1, maxConcurrency);
    this.active = 0;
    this.budget = Math.max(0, maxRequests);
    this.used = 0;
    this._queue = [];
  }

  get remaining() {
    return Math.max(0, this.budget - this.used);
  }

  _refill() {
    const now = Date.now();
    const elapsed = (now - this.last) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.rate);
    this.last = now;
  }

  // Acquire permission to make one request. Resolves to true if granted, false if budget exhausted.
  async acquire() {
    if (this.used >= this.budget) return false;
    // Wait for a concurrency slot and a token.
    // eslint-disable-next-line no-constant-condition
    while (true) {
      this._refill();
      if (this.active < this.maxConcurrency && this.tokens >= 1) {
        this.tokens -= 1;
        this.active += 1;
        this.used += 1;
        return true;
      }
      if (this.used >= this.budget) return false;
      // Sleep until the next token is likely available.
      const waitMs = Math.max(10, Math.ceil((1 / this.rate) * 1000));
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }

  release() {
    this.active = Math.max(0, this.active - 1);
  }
}
