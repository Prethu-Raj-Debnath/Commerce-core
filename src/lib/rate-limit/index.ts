/**
 * Application rate-limiting layer (SEC-001, DEC-056).
 *
 * Isolates `@upstash/ratelimit` and `@upstash/redis` in a single module
 * (following DEC-002 / DEC-010 provider isolation):
 * - Production / configured environments: atomic sliding-window enforcement in
 *   Upstash Redis over stateless HTTPS REST, with an in-process `ephemeralCache`
 *   that blocks repeat flooders at 0ms without burning Redis commands.
 * - Local dev / preview without Upstash credentials: deterministic in-memory
 *   sliding-window fallback so `pnpm dev` works with $0 setup.
 * - Automated tests (`NODE_ENV === "test"`): bypassed unless explicitly enabled
 *   by `options.forceEnable` so concurrency integration suites never trip 429s.
 * - Resilience: transient Upstash network failures log a redacted error name and
 *   fail open so a Redis outage never blocks a paying customer's checkout.
 */
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { TooManyRequestsError } from "@/lib/api/errors";

export type RateLimitTier =
  | "checkout"
  | "cartWrite"
  | "orderLookup"
  | "authWrite";

type TierConfig = {
  limit: number;
  windowSeconds: number;
};

export const RATE_LIMIT_TIERS: Record<RateLimitTier, TierConfig> = {
  checkout: { limit: 5, windowSeconds: 60 },
  cartWrite: { limit: 30, windowSeconds: 60 },
  orderLookup: { limit: 5, windowSeconds: 15 * 60 },
  authWrite: { limit: 10, windowSeconds: 60 },
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

export type RateLimitCheckOptions = {
  forceEnable?: boolean;
  forceInMemory?: boolean;
  nowMs?: number;
};

const upstashLimiters = new Map<string, Ratelimit>();
const inMemoryBuckets = new Map<string, number[]>();
const MAX_IN_MEMORY_KEYS = 5_000;

/**
 * Extracts the client IP from trusted platform headers.
 * Prefers `x-real-ip` (injected by Vercel's edge proxy and stripped from client
 * spoofing) before falling back to the first hop of `x-forwarded-for`.
 */
export function getClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstHop = forwardedFor.split(",")[0]?.trim();
    if (firstHop) {
      return firstHop;
    }
  }

  return "127.0.0.1";
}

function getUpstashLimiter(
  tier: RateLimitTier,
  url: string,
  token: string,
): Ratelimit {
  const cacheKey = `${tier}:${url}`;
  const existing = upstashLimiters.get(cacheKey);
  if (existing) {
    return existing;
  }

  const config = RATE_LIMIT_TIERS[tier];
  const redis = new Redis({ url, token });
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(config.limit, `${config.windowSeconds} s`),
    prefix: `commerce-core:rl:${tier}`,
    ephemeralCache: new Map(),
  });

  upstashLimiters.set(cacheKey, limiter);
  return limiter;
}

function checkInMemorySlidingWindow(
  tier: RateLimitTier,
  identifier: string,
  nowMs: number,
): RateLimitResult {
  const { limit, windowSeconds } = RATE_LIMIT_TIERS[tier];
  const windowMs = windowSeconds * 1000;
  const cutoff = nowMs - windowMs;
  const bucketKey = `${tier}:${identifier}`;

  if (inMemoryBuckets.size > MAX_IN_MEMORY_KEYS) {
    for (const [key, timestamps] of inMemoryBuckets) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        inMemoryBuckets.delete(key);
      } else {
        inMemoryBuckets.set(key, active);
      }
    }
  }

  const activeTimestamps = (inMemoryBuckets.get(bucketKey) ?? []).filter(
    (ts) => ts > cutoff,
  );

  if (activeTimestamps.length >= limit) {
    inMemoryBuckets.set(bucketKey, activeTimestamps);
    const oldestInWindow = activeTimestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldestInWindow + windowMs - nowMs) / 1000),
    );
    return { allowed: false, retryAfterSeconds };
  }

  activeTimestamps.push(nowMs);
  inMemoryBuckets.set(bucketKey, activeTimestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetInMemoryRateLimitStore(): void {
  inMemoryBuckets.clear();
  upstashLimiters.clear();
}

export async function checkRateLimit(
  tier: RateLimitTier,
  identifier: string,
  options: RateLimitCheckOptions = {},
): Promise<RateLimitResult> {
  if (
    process.env.NODE_ENV === "test" &&
    !options.forceEnable &&
    process.env.RATE_LIMIT_FORCE_ENABLE !== "1"
  ) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const nowMs = options.nowMs ?? Date.now();
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!options.forceInMemory && upstashUrl && upstashToken) {
    try {
      const limiter = getUpstashLimiter(tier, upstashUrl, upstashToken);
      const result = await limiter.limit(identifier);
      if (!result.success) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((result.reset - nowMs) / 1000),
        );
        return { allowed: false, retryAfterSeconds };
      }
      return { allowed: true, retryAfterSeconds: 0 };
    } catch (error) {
      console.error("Rate limiter provider error; failing open.", {
        tier,
        name: error instanceof Error ? error.name : typeof error,
      });
      return { allowed: true, retryAfterSeconds: 0 };
    }
  }

  return checkInMemorySlidingWindow(tier, identifier, nowMs);
}

export async function enforceRateLimit(
  request: Request,
  tier: RateLimitTier,
): Promise<void> {
  const ip = getClientIp(request);
  const result = await checkRateLimit(tier, ip);
  if (!result.allowed) {
    throw new TooManyRequestsError(result.retryAfterSeconds);
  }
}
