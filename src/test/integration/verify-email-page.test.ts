import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import VerifyEmailPage from "@/app/(auth)/verify-email/page";

function render(callbackUrl?: string | string[]) {
  return VerifyEmailPage({
    searchParams: Promise.resolve({ callbackUrl }),
  }).then(renderToStaticMarkup);
}

describe("VerifyEmailPage", () => {
  it("continues to the validated callback target", async () => {
    const html = await render("/account");

    expect(html).toContain('href="/account"');
    expect(html).toContain("Continue");
  });

  it("continues to the validated target with query parameters", async () => {
    const html = await render("/orders?page=2");

    expect(html).toContain('href="/orders?page=2"');
    expect(html).toContain("Continue");
  });

  it("reduces a hostile callback to /", async () => {
    const html = await render("https://evil.com");

    expect(html).toContain('href="/"');
    expect(html).toContain("Continue");
  });

  it("keeps the default /sign-in behavior when the callback is absent", async () => {
    const html = await render();

    expect(html).toContain('href="/sign-in"');
    expect(html).toContain("Go to sign in");
    expect(html).not.toContain("Continue");
  });

  it("keeps the default when the callback is an empty or array value", async () => {
    expect(await render("")).toContain('href="/sign-in"');
    expect(await render(["/account", "/orders"])).toContain('href="/sign-in"');
  });
});
