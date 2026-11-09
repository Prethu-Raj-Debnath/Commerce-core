import { describe, expect, it } from "vitest";

import nextConfig from "../../../next.config";

const SENSITIVE_ORDER_HEADERS = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
  { key: "X-Robots-Tag", value: "noindex" },
];

describe("next.config headers", () => {
  it("applies no-referrer, no-store, and noindex to orders and checkout success", async () => {
    expect(nextConfig.headers).toBeTypeOf("function");

    const rules = await nextConfig.headers?.();

    expect(rules).toEqual([
      { source: "/orders/:path*", headers: SENSITIVE_ORDER_HEADERS },
      { source: "/checkout/success", headers: SENSITIVE_ORDER_HEADERS },
    ]);
  });
});
