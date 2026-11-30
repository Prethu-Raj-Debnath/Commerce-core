/**
 * Production configuration check (DEC-055).
 *
 * Pure and value-agnostic: every message names the variable and the problem,
 * never the configured value, so failures are safe to log.
 */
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

function isPresent(value: string | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function findEnvProblems(
  env: Record<string, string | undefined>,
): string[] {
  const problems: string[] = [];

  for (const name of REQUIRED_VARIABLES) {
    if (!isPresent(env[name])) {
      problems.push(`${name} is not set.`);
    }
  }

  const appUrlName = isPresent(env.APP_URL)
    ? "APP_URL"
    : "NEXT_PUBLIC_APP_URL";
  const appUrlValue = isPresent(env.APP_URL)
    ? env.APP_URL
    : env.NEXT_PUBLIC_APP_URL;

  if (!isPresent(appUrlValue)) {
    problems.push("APP_URL or NEXT_PUBLIC_APP_URL must be set.");
  }

  if (
    isPresent(env.BETTER_AUTH_SECRET) &&
    env.BETTER_AUTH_SECRET.length < 32
  ) {
    problems.push("BETTER_AUTH_SECRET must be at least 32 characters.");
  }

  let appUrl: URL | null = null;
  if (isPresent(appUrlValue)) {
    appUrl = parseUrl(appUrlValue);
    if (appUrl === null) {
      problems.push(`${appUrlName} must be a valid URL.`);
    } else if (appUrl.protocol !== "https:") {
      problems.push(`${appUrlName} must use https.`);
    }
  }

  let authUrl: URL | null = null;
  if (isPresent(env.BETTER_AUTH_URL)) {
    authUrl = parseUrl(env.BETTER_AUTH_URL);
    if (authUrl === null) {
      problems.push("BETTER_AUTH_URL must be a valid URL.");
    } else if (authUrl.protocol !== "https:") {
      problems.push("BETTER_AUTH_URL must use https.");
    }
  }

  if (appUrl !== null && authUrl !== null && appUrl.origin !== authUrl.origin) {
    problems.push(
      `${appUrlName} and BETTER_AUTH_URL must share the same origin.`,
    );
  }

  if (
    isPresent(env.STRIPE_WEBHOOK_SECRET) &&
    !env.STRIPE_WEBHOOK_SECRET.startsWith("whsec_")
  ) {
    problems.push('STRIPE_WEBHOOK_SECRET must start with "whsec_".');
  }

  if (
    isPresent(env.STRIPE_SECRET_KEY) &&
    !env.STRIPE_SECRET_KEY.startsWith("sk_")
  ) {
    problems.push('STRIPE_SECRET_KEY must start with "sk_".');
  }

  const hasUpstashUrl = isPresent(env.UPSTASH_REDIS_REST_URL);
  const hasUpstashToken = isPresent(env.UPSTASH_REDIS_REST_TOKEN);
  if (hasUpstashUrl !== hasUpstashToken) {
    problems.push(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must both be set when configuring Upstash.",
    );
  } else if (hasUpstashUrl) {
    const upstashUrl = parseUrl(env.UPSTASH_REDIS_REST_URL!.trim());
    if (upstashUrl === null || upstashUrl.protocol !== "https:") {
      problems.push("UPSTASH_REDIS_REST_URL must be a valid https URL.");
    }
  }

  return problems;
}
