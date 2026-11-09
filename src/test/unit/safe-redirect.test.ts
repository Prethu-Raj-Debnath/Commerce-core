import { describe, expect, it } from "vitest";

import { safeRedirectTarget, withSafeCallbackUrl } from "@/lib/utils";

const APP_ORIGIN = "http://localhost:3000";

function escapes(result: string): boolean {
  try {
    return new URL(result, APP_ORIGIN).origin !== APP_ORIGIN;
  } catch {
    return true;
  }
}

describe("safeRedirectTarget", () => {
  it("preserves same-origin paths", () => {
    expect(safeRedirectTarget("/admin")).toBe("/admin");
    expect(safeRedirectTarget("/admin?x=1")).toBe("/admin?x=1");
    expect(safeRedirectTarget("/admin#frag")).toBe("/admin#frag");
  });

  it("falls back to / for missing or empty values", () => {
    expect(safeRedirectTarget(null)).toBe("/");
    expect(safeRedirectTarget(undefined)).toBe("/");
    expect(safeRedirectTarget("")).toBe("/");
  });

  it("rejects external absolute URLs and non-http schemes", () => {
    expect(safeRedirectTarget("https://evil.com")).toBe("/");
    expect(safeRedirectTarget("https://evil.com/path")).toBe("/");
    expect(safeRedirectTarget("javascript:alert(1)")).toBe("/");
    expect(safeRedirectTarget("data:text/html,x")).toBe("/");
    expect(safeRedirectTarget("mailto:x@evil.com")).toBe("/");
  });

  it("rejects protocol-relative and backslash variants", () => {
    expect(safeRedirectTarget("//evil.com")).toBe("/");
    expect(safeRedirectTarget("///evil.com")).toBe("/");
    expect(safeRedirectTarget("/\\evil.com")).toBe("/");
  });

  it("rejects tab/newline/CR values that normalise to protocol-relative", () => {
    expect(safeRedirectTarget("/\t/evil.com")).toBe("/");
    expect(safeRedirectTarget("/\n/evil.com")).toBe("/");
    expect(safeRedirectTarget("/\r/evil.com")).toBe("/");
  });

  it("never returns a value that resolves off-origin", () => {
    const hostile = [
      "/admin",
      "/admin?x=1",
      "https://evil.com",
      "https://evil.com#/admin",
      "//evil.com",
      "///evil.com",
      "////evil.com",
      "/\\evil.com",
      "/\\\\evil.com",
      "\\/evil.com",
      "\\evil.com",
      "/\t/evil.com",
      "/\n/evil.com",
      "/\r/evil.com",
      "/%2F%2Fevil.com",
      "/%09/evil.com",
      "%2F%2Fevil.com",
      "/ /evil.com",
      "  //evil.com",
      "\t//evil.com",
      "javascript:alert(1)",
      "data:text/html,<script>",
      "/../evil",
      "mailto:x@evil.com",
    ];

    for (const input of hostile) {
      expect(escapes(safeRedirectTarget(input)), JSON.stringify(input)).toBe(
        false,
      );
    }
  });
});

describe("withSafeCallbackUrl", () => {
  it("returns the plain path when no callback is present", () => {
    expect(withSafeCallbackUrl("/sign-up", null)).toBe("/sign-up");
    expect(withSafeCallbackUrl("/sign-in", undefined)).toBe("/sign-in");
    expect(withSafeCallbackUrl("/verify-email", "")).toBe("/verify-email");
  });

  it("carries a validated same-origin path encoded as callbackUrl", () => {
    expect(withSafeCallbackUrl("/sign-up", "/account")).toBe(
      "/sign-up?callbackUrl=%2Faccount",
    );
    expect(withSafeCallbackUrl("/sign-in", "/products?page=2")).toBe(
      "/sign-in?callbackUrl=%2Fproducts%3Fpage%3D2",
    );
  });

  it("reduces hostile values to / before carrying them", () => {
    expect(withSafeCallbackUrl("/sign-in", "https://evil.com")).toBe(
      "/sign-in?callbackUrl=%2F",
    );
    expect(withSafeCallbackUrl("/sign-in", "//evil.com")).toBe(
      "/sign-in?callbackUrl=%2F",
    );
  });
});
