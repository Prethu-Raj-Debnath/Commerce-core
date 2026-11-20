/**
 * Authentication transactional email templates (email verification & password reset).
 *
 * Pure: no I/O, no SDK, shares the responsive Commerce-Core email layout.
 */
import {
  renderEmailButton,
  renderEmailLayout,
  renderFallbackLink,
} from "./layout";

export type RenderedAuthEmail = {
  subject: string;
  html: string;
  text: string;
};

export function renderVerifyEmail(url: string): RenderedAuthEmail {
  const subject = "Verify your email";

  const bodyHtml = [
    '<p style="margin:0 0 8px 0;font-size:15px;line-height:24px;color:#27272a;">Confirm your email address to finish setting up your Commerce-Core account.</p>',
    renderEmailButton("Verify your email", url),
    renderFallbackLink(url, "Or open this link:"),
  ].join("\n");

  const html = renderEmailLayout({
    preheader: "Confirm your email address to activate your Commerce-Core account.",
    badge: "Account security",
    heading: "Verify your email",
    lead: "Thanks for signing up. Click the button below to confirm this email address.",
    bodyHtml,
    footerNote: "If you did not create an account, you can safely ignore this email.",
  });

  const text = [
    "Verify your email",
    "",
    "Confirm your email address to finish setting up your Commerce-Core account.",
    "",
    `Verify your email: ${url}`,
    "",
    "If you did not create an account, you can ignore this email.",
  ].join("\n");

  return { subject, html, text };
}

export function renderResetPasswordEmail(url: string): RenderedAuthEmail {
  const subject = "Reset your password";

  const bodyHtml = [
    '<p style="margin:0 0 8px 0;font-size:15px;line-height:24px;color:#27272a;">We received a request to reset the password for your Commerce-Core account. Click the button below to choose a new password.</p>',
    renderEmailButton("Reset your password", url),
    renderFallbackLink(url, "Or open this link:"),
  ].join("\n");

  const html = renderEmailLayout({
    preheader: "Use this link to reset your Commerce-Core password.",
    badge: "Password reset",
    heading: "Reset your password",
    lead: "A password reset was requested for your account.",
    bodyHtml,
    footerNote:
      "If you did not request a password reset, you can safely ignore this email — your password will remain unchanged.",
  });

  const text = [
    "Reset your password",
    "",
    "We received a request to reset the password for your Commerce-Core account.",
    "",
    `Reset your password: ${url}`,
    "",
    "If you did not request a password reset, you can ignore this email.",
  ].join("\n");

  return { subject, html, text };
}
