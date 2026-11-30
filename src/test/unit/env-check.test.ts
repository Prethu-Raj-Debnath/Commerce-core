import { afterEach, describe, expect, it, vi } from "vitest";

import { register } from "@/instrumentation";
import { findEnvProblems } from "@/lib/config/env-check";
import { resolveSiteUrl } from "@/lib/config/site";

const REQUIRED_VARIABLES = [
  "NEON_DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
] as const;

function validEnv(): Record<string, string> {
  return {
    NEON_DATABASE_URL:
      "postgresql://distinctive-db-user:distinctive-db-pass@distinctive-db-host/distinctive-db",
    BETTER_AUTH_SECRET: "distinctive-auth-secret-0123456789abcdef",
    BETTER_AUTH_URL: "https://shop.distinctive-origin.test",
    GOOGLE_CLIENT_ID: "distinctive-google-client-id",
    GOOGLE_CLIENT_SECRET: "distinctive-google-client-secret",
    RESEND_API_KEY: "distinctive-resend-api-key",
    EMAIL_FROM: "distinctive-sender@distinctive-mail.test",
    CLOUDINARY_CLOUD_NAME: "distinctive-cloudinary-cloud",
    CLOUDINARY_API_KEY: "distinctive-cloudinary-key",
    CLOUDINARY_API_SECRET: "distinctive-cloudinary-secret",
    STRIPE_SECRET_KEY: "sk_distinctive_stripe_secret_key",
    STRIPE_WEBHOOK_SECRET: "whsec_distinctive_webhook_secret",
    APP_URL: "https://shop.distinctive-origin.test",
  };
}

function expectNoValuesLeaked(problems: string[]): void {
  expect(problems.length).toBeGreaterThan(0);
  for (const problem of problems) {
    expect(problem).not.toMatch(/distinctive/i);
  }
}

describe("findEnvProblems", () => {
  it("returns no problems for a complete, valid environment", () => {
    expect(findEnvProblems(validEnv())).toEqual([]);
  });

  it("reports each required variable that is missing, by name", () => {
    for (const name of REQUIRED_VARIABLES) {
      const env = validEnv();
      delete env[name];

      const problems = findEnvProblems(env);

      expect(problems, name).toContain(`${name} is not set.`);
      expectNoValuesLeaked(problems);
    }
  });

  it("requires APP_URL or NEXT_PUBLIC_APP_URL", () => {
    const env = validEnv();
    delete env.APP_URL;

    expect(findEnvProblems(env)).toContain(
      "APP_URL or NEXT_PUBLIC_APP_URL must be set.",
    );
  });

  it("accepts NEXT_PUBLIC_APP_URL as a fallback for the app URL", () => {
    const env = validEnv();
    delete env.APP_URL;
    env.NEXT_PUBLIC_APP_URL = "https://shop.distinctive-origin.test";

    expect(findEnvProblems(env)).toEqual([]);
  });

  it("rejects a BETTER_AUTH_SECRET shorter than 32 characters", () => {
    const env = validEnv();
    env.BETTER_AUTH_SECRET = "distinctive-short-secret";

    const problems = findEnvProblems(env);

    expect(problems).toContain(
      "BETTER_AUTH_SECRET must be at least 32 characters.",
    );
    expectNoValuesLeaked(problems);
  });

  it("rejects a non-https app URL", () => {
    const env = validEnv();
    env.APP_URL = "http://shop.distinctive-origin.test";

    const problems = findEnvProblems(env);

    expect(problems).toContain("APP_URL must use https.");
    expectNoValuesLeaked(problems);
  });

  it("rejects app URLs with mismatched origins", () => {
    const env = validEnv();
    env.BETTER_AUTH_URL = "https://auth.distinctive-origin.test";

    const problems = findEnvProblems(env);

    expect(problems).toContain(
      "APP_URL and BETTER_AUTH_URL must share the same origin.",
    );
    expectNoValuesLeaked(problems);
  });

  it("rejects Stripe secrets without their expected prefixes", () => {
    const env = validEnv();
    env.STRIPE_WEBHOOK_SECRET = "distinctive-not-a-webhook-secret";
    env.STRIPE_SECRET_KEY = "pk_distinctive_not-a-secret-key";

    const problems = findEnvProblems(env);

    expect(problems).toContain(
      'STRIPE_WEBHOOK_SECRET must start with "whsec_".',
    );
    expect(problems).toContain('STRIPE_SECRET_KEY must start with "sk_".');
    expectNoValuesLeaked(problems);
  });

  it("never includes a configured value in a problem message", () => {
    const env = validEnv();
    env.BETTER_AUTH_SECRET = "distinctive-short-secret";
    env.APP_URL = "http://shop.distinctive-origin.test";
    env.BETTER_AUTH_URL = "https://auth.distinctive-origin.test";
    env.STRIPE_WEBHOOK_SECRET = "distinctive-not-a-webhook-secret";
    env.STRIPE_SECRET_KEY = "pk_distinctive_not-a-secret-key";

    const problems = findEnvProblems(env);

    expectNoValuesLeaked(problems);
    for (const value of Object.values(env)) {
      for (const problem of problems) {
        expect(problem).not.toContain(value);
      }
    }
  });
});

describe("resolveSiteUrl (BUG-001)", () => {
  it("falls back to NEXT_PUBLIC_APP_URL when APP_URL is empty or whitespace", () => {
    expect(
      resolveSiteUrl({
        APP_URL: "",
        NEXT_PUBLIC_APP_URL: "https://shop.distinctive-origin.test/",
      }),
    ).toBe("https://shop.distinctive-origin.test");

    expect(
      resolveSiteUrl({
        APP_URL: "   ",
        NEXT_PUBLIC_APP_URL: "https://shop.distinctive-origin.test///",
      }),
    ).toBe("https://shop.distinctive-origin.test");
  });

  it("falls back to localhost when both APP_URL and NEXT_PUBLIC_APP_URL are empty", () => {
    expect(resolveSiteUrl({ APP_URL: "", NEXT_PUBLIC_APP_URL: "  " })).toBe(
      "http://localhost:3000",
    );
  });
});

describe("instrumentation register() (OPS-001)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not throw on Vercel preview deployments even with incomplete prod vars", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("STRIPE_SECRET_KEY", "");

    await expect(register()).resolves.toBeUndefined();
  });

  it("throws fast on Vercel production runtime when required vars are invalid", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("STRIPE_SECRET_KEY", "pk_wrong_prefix");

    await expect(register()).rejects.toThrow(/Invalid production configuration/);
  });
});
