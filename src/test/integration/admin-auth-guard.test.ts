import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import AdminLayout from "@/app/(admin)/admin/layout";
import AdminDashboardPage from "@/app/(admin)/admin/page";
import { ForbiddenError, UnauthorizedError } from "@/lib/api/errors";
import { authorizeAdminPage, requireAdmin } from "@/lib/auth/server";
import { resetDatabase } from "@/test/db";

beforeEach(() => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
});

/** redirect() rejects with a Next-managed digest containing NEXT_REDIRECT. */
async function expectRedirect(
  promise: Promise<unknown>,
  destination: string,
): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toContain("NEXT_REDIRECT");
  expect(digest).toContain(destination);
}

function customerSession() {
  return {
    user: {
      id: "usr_customer_1",
      email: "customer@example.com",
      name: "Customer User",
      role: "customer",
    },
    session: {
      id: "sess_customer_1",
      userId: "usr_customer_1",
    },
  };
}

function adminSession() {
  return {
    user: {
      id: "usr_admin_1",
      email: "admin@example.com",
      name: "Admin User",
      role: "admin",
    },
    session: {
      id: "sess_admin_1",
      userId: "usr_admin_1",
    },
  };
}

describe("authorizeAdminPage helper (DEC-040)", () => {
  it("redirects an unauthenticated request to /sign-in with default callbackUrl", async () => {
    getSession.mockResolvedValue(null);

    await expectRedirect(
      authorizeAdminPage(),
      "/sign-in?callbackUrl=%2Fadmin",
    );
  });

  it("redirects an unauthenticated request with a custom callbackUrl", async () => {
    getSession.mockResolvedValue(null);

    await expectRedirect(
      authorizeAdminPage("/admin/products"),
      "/sign-in?callbackUrl=%2Fadmin%2Fproducts",
    );
  });

  it("returns authorized: false for authenticated non-admin users", async () => {
    const session = customerSession();
    getSession.mockResolvedValue(session);

    const result = await authorizeAdminPage("/admin");

    expect(result).toEqual({
      authorized: false,
      session,
    });
  });

  it("returns authorized: true for authenticated admin users", async () => {
    const session = adminSession();
    getSession.mockResolvedValue(session);

    const result = await authorizeAdminPage("/admin");

    expect(result).toEqual({
      authorized: true,
      session,
    });
  });
});

describe("requireAdmin helper (DEC-028)", () => {
  it("rejects with UnauthorizedError (status 401) when getSession resolves to null", async () => {
    getSession.mockResolvedValue(null);

    await expect(requireAdmin()).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(requireAdmin()).rejects.toMatchObject({ status: 401 });
  });

  it("rejects with ForbiddenError (status 403) when getSession resolves to customerSession()", async () => {
    getSession.mockResolvedValue(customerSession());

    await expect(requireAdmin()).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
  });

  it("resolves to the session when getSession resolves to adminSession()", async () => {
    const session = adminSession();
    getSession.mockResolvedValue(session);

    const result = await requireAdmin();
    expect(result).toEqual(session);
  });
});

describe("AdminLayout (DEC-040)", () => {
  it("redirects unauthenticated visitors to sign-in", async () => {
    getSession.mockResolvedValue(null);

    await expectRedirect(
      AdminLayout({ children: React.createElement("div", null, "Child Content") }),
      "/sign-in?callbackUrl=%2Fadmin",
    );
  });

  it("renders 403 Forbidden without navigation or children for non-admins", async () => {
    getSession.mockResolvedValue(customerSession());

    const html = renderToStaticMarkup(
      await AdminLayout({
        children: React.createElement("div", null, "Secret Admin Data"),
      }),
    );

    expect(html).toContain("403 — Access Denied");
    expect(html).toContain("Return to Storefront");
    expect(html).not.toContain("Secret Admin Data");
    expect(html).not.toContain("Commerce-Core Admin");
  });

  it("renders the admin navigation shell and children for admins", async () => {
    getSession.mockResolvedValue(adminSession());

    const html = renderToStaticMarkup(
      await AdminLayout({
        children: React.createElement("div", null, "Protected Content"),
      }),
    );

    expect(html).toContain("Commerce-Core Admin");
    expect(html).toContain("Dashboard");
    expect(html).toContain("Products");
    expect(html).toContain("Categories");
    expect(html).toContain("Inventory");
    expect(html).toContain("Orders");
    expect(html).toContain("Customers");
    expect(html).toContain("Protected Content");
    expect(html).not.toContain("403 — Access Denied");
  });
});

describe("AdminDashboardPage (DEC-040)", () => {
  it("redirects unauthenticated visitors to sign-in", async () => {
    getSession.mockResolvedValue(null);

    await expectRedirect(
      AdminDashboardPage(),
      "/sign-in?callbackUrl=%2Fadmin",
    );
  });

  it("renders 403 Forbidden view for non-admins", async () => {
    getSession.mockResolvedValue(customerSession());

    const html = renderToStaticMarkup(await AdminDashboardPage());

    expect(html).toContain("403 — Access Denied");
    expect(html).not.toContain(
      "Overview of your store. Sales figures cover paid, shipped and delivered orders.",
    );
    expect(html).not.toContain("Recent Orders");
  });

  it("renders the dashboard for admins", async () => {
    await resetDatabase();
    getSession.mockResolvedValue(adminSession());

    const html = renderToStaticMarkup(await AdminDashboardPage());

    expect(html).toContain("Dashboard");
    expect(html).toContain(
      "Overview of your store. Sales figures cover paid, shipped and delivered orders.",
    );
    expect(html).not.toContain("403 — Access Denied");
  });
});
