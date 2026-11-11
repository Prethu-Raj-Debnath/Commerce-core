import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, getCartItemCountForPage } = vi.hoisted(() => ({
  getSession: vi.fn(),
  getCartItemCountForPage: vi.fn(),
}));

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

vi.mock("@/modules/cart/cart-page-session", () => ({
  getCartItemCountForPage,
}));

import { SiteHeader } from "@/components/storefront/site-header";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  getCartItemCountForPage.mockReset();
  getCartItemCountForPage.mockResolvedValue(0);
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

describe("SiteHeader — cart badge", () => {
  it("labels the cart with the singular item count", async () => {
    getCartItemCountForPage.mockResolvedValue(1);

    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain('aria-label="Cart, 1 item"');
    expect(html).toContain(">1</span>");
  });

  it("labels the cart with the plural item count and caps the badge at 99+", async () => {
    getCartItemCountForPage.mockResolvedValue(3);
    const three = renderToStaticMarkup(await SiteHeader());
    expect(three).toContain('aria-label="Cart, 3 items"');
    expect(three).toContain(">3</span>");

    getCartItemCountForPage.mockResolvedValue(120);
    const many = renderToStaticMarkup(await SiteHeader());
    expect(many).toContain('aria-label="Cart, 120 items"');
    expect(many).toContain(">99+</span>");
  });

  it("omits the badge when the cart is empty", async () => {
    getCartItemCountForPage.mockResolvedValue(0);

    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain('aria-label="Cart, 0 items"');
    expect(html).not.toContain(">0</span>");
  });

  it("degrades the badge to zero when the count cannot be read", async () => {
    getCartItemCountForPage.mockRejectedValue(new Error("database unavailable"));

    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain('aria-label="Cart, 0 items"');
  });
});
