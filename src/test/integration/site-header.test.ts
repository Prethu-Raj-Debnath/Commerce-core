import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

// SignOutButton calls `useRouter`, which has no router context under
// react-dom/server; provide a fake so rendering the signed-in header works.
vi.mock("next/navigation", async (importActual) => {
  const actual = await importActual<typeof import("next/navigation")>();
  return {
    ...actual,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  };
});

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import { SiteHeader } from "@/components/storefront/site-header";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
});

function sessionFor(overrides: {
  id: string;
  name: string;
  email: string;
  role: "customer" | "admin";
}) {
  return { user: overrides };
}

describe("SiteHeader — account navigation", () => {
  it("signed out: shows Sign in and Sign up and no Account, Orders, Admin, or Sign out", async () => {
    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain('href="/sign-in"');
    expect(html).toContain("Sign in");
    expect(html).toContain('href="/sign-up"');
    expect(html).toContain("Sign up");
    expect(html).not.toContain("Account");
    expect(html).not.toContain("Orders");
    expect(html).not.toContain('href="/admin"');
    expect(html).not.toContain("Sign out");
  });

  it("signed in: shows Account, Orders, and Sign out and no Sign in; never renders name, email, or id", async () => {
    getSession.mockResolvedValue(
      sessionFor({
        id: "user-1",
        name: "Ada Customer",
        email: "ada-customer@example.com",
        role: "customer",
      }),
    );

    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain('href="/account"');
    expect(html).toContain("Account");
    expect(html).toContain('href="/orders"');
    expect(html).toContain("Orders");
    expect(html).toContain("Sign out");
    expect(html).not.toContain("Sign in");
    expect(html).not.toContain("Sign up");
    expect(html).not.toContain('href="/admin"');
    expect(html).not.toContain("user-1");
    expect(html).not.toContain("Ada Customer");
    expect(html).not.toContain("ada-customer@example.com");
  });

  it("admin role: also shows an Admin link; customers never see it", async () => {
    getSession.mockResolvedValue(
      sessionFor({
        id: "user-2",
        name: "Admin User",
        email: "admin@example.com",
        role: "admin",
      }),
    );

    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain("Account");
    expect(html).toContain("Orders");
    expect(html).toContain('href="/admin"');
    expect(html).toContain("Admin");
    expect(html).toContain("Sign out");
    expect(html).not.toContain("Sign in");
    expect(html).not.toContain("user-2");
    expect(html).not.toContain("Admin User");
    expect(html).not.toContain("admin@example.com");
  });

  it("rethrows Next dynamic-rendering errors instead of treating them as signed out", async () => {
    const dynamicUsageError = Object.assign(
      new Error("Dynamic server usage: required headers"),
      { digest: "DYNAMIC_SERVER_USAGE" },
    );
    getSession.mockRejectedValue(dynamicUsageError);

    await expect(SiteHeader()).rejects.toBe(dynamicUsageError);
  });
});
