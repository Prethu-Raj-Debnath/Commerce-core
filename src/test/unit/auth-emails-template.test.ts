import { describe, expect, it } from "vitest";

import {
  renderResetPasswordEmail,
  renderVerifyEmail,
} from "@/modules/notifications/templates/auth-emails";

describe("auth email templates", () => {
  it("renders verify email with escaped link, mobile viewport, and no remote assets", () => {
    const url = 'https://shop.example/verify?t=abc&next="><script>';
    const rendered = renderVerifyEmail(url);

    expect(rendered.subject).toBe("Verify your email");
    expect(rendered.html).toContain('name="viewport"');
    expect(rendered.html).toContain("word-break:break-all");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).not.toContain("<img");
    expect(rendered.html).not.toContain("<link");
    expect(rendered.text).toContain(url);
  });

  it("renders reset password email with escaped link, mobile viewport, and no remote assets", () => {
    const url = 'https://shop.example/reset?t=xyz&x="><script>';
    const rendered = renderResetPasswordEmail(url);

    expect(rendered.subject).toBe("Reset your password");
    expect(rendered.html).toContain('name="viewport"');
    expect(rendered.html).toContain("word-break:break-all");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).not.toContain("<img");
    expect(rendered.html).not.toContain("<link");
    expect(rendered.text).toContain(url);
  });
});
