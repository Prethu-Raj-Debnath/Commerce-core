import { describe, expect, it } from "vitest";

import nextConfig from "../../../next.config";

const GLOBAL_SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value:
      "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://checkout.stripe.com; object-src 'none'",
  },
];

const SENSITIVE_TOKEN_HEADERS = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
  { key: "X-Robots-Tag", value: "noindex" },
];

describe("next.config headers", () => {
  it("applies global security headers and token-protection headers on sensitive routes (DEC-053, SEC-002)", async () => {
    expect(nextConfig.headers).toBeTypeOf("function");

    const rules = await nextConfig.headers?.();

    expect(rules).toEqual([
      { source: "/:path*", headers: GLOBAL_SECURITY_HEADERS },
      { source: "/orders/:path*", headers: SENSITIVE_TOKEN_HEADERS },
      { source: "/checkout/success", headers: SENSITIVE_TOKEN_HEADERS },
      { source: "/reset-password", headers: SENSITIVE_TOKEN_HEADERS },
      { source: "/verify-email", headers: SENSITIVE_TOKEN_HEADERS },
    ]);
  });
});
