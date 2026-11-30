import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { limitMock } = vi.hoisted(() => ({ limitMock: vi.fn() }));

vi.mock("@upstash/redis", () => ({
  Redis: class RedisMock {},
}));

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class RatelimitMock {
    static slidingWindow() {
      return {};
    }
    limit = limitMock;
  },
}));

import { TooManyRequestsError } from "@/lib/api/errors";
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/responses";
import { findEnvProblems } from "@/lib/config/env-check";
import {
  checkRateLimit,
  getClientIp,
  resetInMemoryRateLimitStore,
} from "@/lib/rate-limit";
import { isValidCloudinaryImageUrl } from "@/modules/catalog/services/image-service";

describe("rate-limit module (SEC-001, DEC-056)", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
    limitMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("bypasses rate limiting by default when NODE_ENV is test", async () => {
    for (let i = 0; i < 20; i += 1) {
      const result = await checkRateLimit("checkout", "203.0.113.10");
      expect(result.allowed).toBe(true);
    }
    expect(limitMock).not.toHaveBeenCalled();
  });

  it("enforces sliding-window quotas in memory when Upstash credentials are unset", async () => {
    const baseMs = 1_700_000_000_000;

    for (let i = 0; i < 5; i += 1) {
      const res = await checkRateLimit("checkout", "203.0.113.11", {
        forceEnable: true,
        forceInMemory: true,
        nowMs: baseMs + i * 1000,
      });
      expect(res.allowed).toBe(true);
    }

    const blocked = await checkRateLimit("checkout", "203.0.113.11", {
      forceEnable: true,
      forceInMemory: true,
      nowMs: baseMs + 5_000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(55);

    // After the 60s window slides past the first request, one slot reopens
    const reopened = await checkRateLimit("checkout", "203.0.113.11", {
      forceEnable: true,
      forceInMemory: true,
      nowMs: baseMs + 60_001,
    });
    expect(reopened.allowed).toBe(true);
  });

  it("delegates to Upstash when configured and fails open on transient provider errors", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "secret-token");

    limitMock.mockResolvedValueOnce({
      success: false,
      reset: 1_700_000_012_000,
    });

    const rejected = await checkRateLimit("checkout", "203.0.113.12", {
      forceEnable: true,
      nowMs: 1_700_000_000_000,
    });
    expect(rejected).toEqual({ allowed: false, retryAfterSeconds: 12 });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    limitMock.mockRejectedValueOnce(new Error("Upstash secret-token timeout"));

    const failOpen = await checkRateLimit("checkout", "203.0.113.12", {
      forceEnable: true,
      nowMs: 1_700_000_000_000,
    });
    expect(failOpen).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("secret-token");
  });

  it("extracts client IP preferring x-real-ip over x-forwarded-for", () => {
    const req1 = new Request("http://test/api/checkout", {
      headers: {
        "x-real-ip": "198.51.100.7",
        "x-forwarded-for": "203.0.113.1, 198.51.100.7",
      },
    });
    expect(getClientIp(req1)).toBe("198.51.100.7");

    const req2 = new Request("http://test/api/checkout", {
      headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
    });
    expect(getClientIp(req2)).toBe("203.0.113.9");
  });
});

describe("handle() 429 Retry-After and Origin CSRF guard (SEC-001, SEC-007)", () => {
  it("maps TooManyRequestsError to 429 with Retry-After header", async () => {
    const route = handle(async () => {
      throw new TooManyRequestsError(42);
    });

    const res = await route(new Request("http://test/api/checkout"), undefined);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect((await res.json()).error.code).toBe("RATE_LIMITED");
  });

  it("rejects cross-origin state-changing requests with 403 while allowing same-origin and webhooks", async () => {
    const route = handle(async () => json({ ok: true }));

    const crossOrigin = await route(
      new Request("http://test/api/admin/products", {
        method: "POST",
        headers: { origin: "https://evil.attacker.example" },
      }),
      undefined,
    );
    expect(crossOrigin.status).toBe(403);
    expect((await crossOrigin.json()).error.code).toBe("FORBIDDEN");

    const sameOrigin = await route(
      new Request("http://test/api/admin/products", {
        method: "POST",
        headers: { origin: "http://test" },
      }),
      undefined,
    );
    expect(sameOrigin.status).toBe(200);

    const stripeWebhook = await route(
      new Request("http://test/api/webhooks/stripe", {
        method: "POST",
        headers: { origin: "https://hooks.stripe.com" },
      }),
      undefined,
    );
    expect(stripeWebhook.status).toBe(200);
  });
});

describe("Cloudinary direct image URL validation & Upstash env pair check (SEC-003)", () => {
  it("accepts only https URLs under this store's Cloudinary cloudName without traversal", () => {
    expect(
      isValidCloudinaryImageUrl(
        "https://res.cloudinary.com/demo-cloud/image/upload/v1/commerce-core/products/p1/a.jpg",
        "demo-cloud",
      ),
    ).toBe(true);

    expect(
      isValidCloudinaryImageUrl(
        "http://res.cloudinary.com/demo-cloud/image/upload/a.jpg",
        "demo-cloud",
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryImageUrl(
        "https://evil.example.com/demo-cloud/image/upload/a.jpg",
        "demo-cloud",
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryImageUrl(
        "https://res.cloudinary.com/other-cloud/image/upload/a.jpg",
        "demo-cloud",
      ),
    ).toBe(false);
    expect(
      isValidCloudinaryImageUrl(
        "https://res.cloudinary.com/demo-cloud/../other-cloud/a.jpg",
        "demo-cloud",
      ),
    ).toBe(false);
  });

  it("flags half-configured Upstash env vars in findEnvProblems", () => {
    const problems = findEnvProblems({
      NEON_DATABASE_URL: "postgresql://u:p@h/db",
      BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
      BETTER_AUTH_URL: "https://shop.example.com",
      APP_URL: "https://shop.example.com",
      GOOGLE_CLIENT_ID: "g-id",
      GOOGLE_CLIENT_SECRET: "g-sec",
      RESEND_API_KEY: "re_123",
      EMAIL_FROM: "store@example.com",
      CLOUDINARY_CLOUD_NAME: "cloud",
      CLOUDINARY_API_KEY: "key",
      CLOUDINARY_API_SECRET: "sec",
      STRIPE_SECRET_KEY: "sk_test_123",
      STRIPE_WEBHOOK_SECRET: "whsec_123",
      UPSTASH_REDIS_REST_URL: "https://instance.upstash.io",
    });

    expect(problems).toContain(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must both be set when configuring Upstash.",
    );
  });
});
