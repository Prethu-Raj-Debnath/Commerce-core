import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, listUserAccounts } = vi.hoisted(() => ({
  getSession: vi.fn(),
  listUserAccounts: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

// SignOutButton and ChangePasswordForm call `useRouter`/client auth, which
// have no context under react-dom/server; provide fakes so rendering works.
vi.mock("next/navigation", async (importActual) => {
  const actual = await importActual<typeof import("next/navigation")>();
  return {
    ...actual,
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  };
});

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession, listUserAccounts } },
}));

import AccountPage, { metadata } from "@/app/(storefront)/account/page";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  listUserAccounts.mockReset();
  getSession.mockResolvedValue(null);
  await resetDatabase();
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

const credentialAccount = {
  providerId: "credential",
  id: "account-1",
  userId: "user-1",
  accountId: "account-1",
  createdAt: new Date(),
  updatedAt: new Date(),
  scopes: [],
};
const googleAccount = {
  ...credentialAccount,
  providerId: "google",
  id: "account-2",
};
const sessionUser = {
  id: "user-1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  role: "customer" as const,
};

describe("/account", () => {
  it("redirects unsigned visitors to sign-in with callback back to /account", async () => {
    await expectRedirect(
      AccountPage(),
      "/sign-in?callbackUrl=%2Faccount",
    );
  });

  it("credential user: shows read-only name and email, orders link, sign-out, and the password form; never id, role, or account id", async () => {
    getSession.mockResolvedValue({ user: sessionUser });
    listUserAccounts.mockResolvedValue([credentialAccount]);

    const html = renderToStaticMarkup(await AccountPage());

    expect(html).toContain("Your account");
    expect(html).toContain(sessionUser.name);
    expect(html).toContain(sessionUser.email);
    expect(html).toContain('href="/orders"');
    expect(html).toContain("View your orders");
    expect(html).toContain("Sign out");
    expect(html).toContain("Change password");

    expect(html).not.toContain(sessionUser.id);
    expect(html).not.toContain(sessionUser.role);
    expect(html).not.toContain(credentialAccount.id);
  });

  it("Google-only user: shows name and email, the Google-managed note, and no password form; never id, role, or account id", async () => {
    getSession.mockResolvedValue({ user: sessionUser });
    listUserAccounts.mockResolvedValue([googleAccount]);

    const html = renderToStaticMarkup(await AccountPage());

    expect(html).toContain("Your account");
    expect(html).toContain(sessionUser.name);
    expect(html).toContain(sessionUser.email);
    expect(html).toContain("Google");
    expect(html).toContain("Sign out");

    expect(html).not.toContain("Change password");
    expect(html).not.toContain(sessionUser.id);
    expect(html).not.toContain(sessionUser.role);
    expect(html).not.toContain(googleAccount.id);
  });

  it("metadata: title and noindex", () => {
    expect(metadata.title).toBe("Your account");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
