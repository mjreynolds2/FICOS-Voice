export type RateLimitScope = {
  agencyId?: string;
  callerId?: string;
  endpoint?: string;
  provider?: string;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterMs: number;
};

export class LocalRateLimiter {
  private readonly windows = new Map<
    string,
    { count: number; startedAt: number }
  >();
  constructor(
    private readonly options: {
      limit: number;
      windowMs: number;
      now?: () => number;
    },
  ) {}

  check(scope: RateLimitScope): RateLimitResult {
    const now = this.options.now?.() ?? Date.now();
    const key = JSON.stringify({
      agencyId: scope.agencyId ?? "*",
      callerId: scope.callerId ?? "*",
      endpoint: scope.endpoint ?? "*",
      provider: scope.provider ?? "*",
    });
    let window = this.windows.get(key);
    if (!window || now - window.startedAt >= this.options.windowMs) {
      window = { count: 0, startedAt: now };
      this.windows.set(key, window);
    }
    const allowed = window.count < this.options.limit;
    if (allowed) window.count += 1;
    const reset = window.startedAt + this.options.windowMs;
    return {
      allowed,
      limit: this.options.limit,
      remaining: Math.max(0, this.options.limit - window.count),
      resetAt: new Date(reset),
      retryAfterMs: allowed ? 0 : Math.max(0, reset - now),
    };
  }

  clear(): void {
    this.windows.clear();
  }
}
