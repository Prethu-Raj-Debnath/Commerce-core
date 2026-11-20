/**
 * Shared responsive HTML email layout for Commerce-Core transactional emails.
 *
 * Self-contained by design:
 * - Zero remote images, stylesheets, CSS `url(...)`, or extra `http` URLs
 *   (privacy-safe, instant render in every mail client, and honors the
 *   template invariants in `order-confirmation-template.test.ts`).
 * - Table-based 600px fluid shell with inline styles + a small `@media` rule
 *   for mobile padding, plus `word-break: break-all` on fallback URLs so long
 *   tokenized links never cause horizontal overflow on 320–390px screens.
 */

export const EMAIL_BRAND_NAME = "Commerce-Core";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type EmailLayoutOptions = {
  /** Short hidden preview line shown in inbox lists. */
  preheader: string;
  /** Optional small eyebrow/badge text above the heading (e.g. "ORDER CONFIRMED"). */
  badge?: string;
  /** Main card heading (plain text — escaped by the layout). */
  heading: string;
  /** Optional intro paragraph beneath the heading (plain text — escaped). */
  lead?: string;
  /** Pre-escaped inner HTML content placed inside the main card. */
  bodyHtml: string;
  /** Optional muted footer note below the card (plain text — escaped). */
  footerNote?: string;
};

export function renderEmailButton(label: string, href: string): string {
  const safeHref = escapeHtml(href);
  const safeLabel = escapeHtml(label);

  return [
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 16px 0;">',
    "<tr>",
    '<td align="center" bgcolor="#18181b" style="border-radius:8px;">',
    `<a href="${safeHref}" style="display:inline-block;padding:13px 26px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;line-height:20px;color:#ffffff;text-decoration:none;border-radius:8px;">${safeLabel}</a>`,
    "</td>",
    "</tr>",
    "</table>",
  ].join("");
}

export function renderFallbackLink(url: string, prefix = "Or copy and paste this link into your browser:"): string {
  const safeUrl = escapeHtml(url);
  return [
    `<p style="margin:0;font-size:12px;line-height:18px;color:#71717a;">${escapeHtml(prefix)}<br>`,
    `<a href="${safeUrl}" style="color:#52525b;text-decoration:underline;word-break:break-all;overflow-wrap:anywhere;">${safeUrl}</a>`,
    "</p>",
  ].join("");
}

export function renderEmailLayout(options: EmailLayoutOptions): string {
  const safePreheader = escapeHtml(options.preheader);
  const safeHeading = escapeHtml(options.heading);
  const badgeHtml = options.badge
    ? `<p style="margin:0 0 12px 0;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#f4f4f5;color:#18181b;font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;">${escapeHtml(options.badge)}</span></p>`
    : "";
  const leadHtml = options.lead
    ? `<p style="margin:0 0 24px 0;font-size:15px;line-height:24px;color:#52525b;">${escapeHtml(options.lead)}</p>`
    : "";
  const footerNoteHtml = options.footerNote
    ? `<p style="margin:0 0 8px 0;font-size:12px;line-height:18px;color:#71717a;">${escapeHtml(options.footerNote)}</p>`
    : "";

  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="x-apple-disable-message-reformatting">',
    `<title>${safeHeading}</title>`,
    "<style>",
    "body{margin:0;padding:0;background-color:#f6f5f2;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}",
    "table{border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;}",
    "@media only screen and (max-width:600px){",
    "  .email-outer{padding:16px 12px !important;}",
    "  .email-card{padding:24px 20px !important;border-radius:12px !important;}",
    "  .email-h1{font-size:22px !important;line-height:28px !important;}",
    "}",
    "</style>",
    "</head>",
    '<body style="margin:0;padding:0;background-color:#f6f5f2;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">',
    // Hidden preheader text for inbox previews
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${safePreheader}</div>`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:#f6f5f2;">',
    "<tr>",
    '<td align="center" class="email-outer" style="padding:36px 16px;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:580px;">',
    // Brand header
    "<tr>",
    '<td align="left" style="padding:0 4px 18px 4px;">',
    `<span style="font-size:15px;font-weight:700;letter-spacing:-0.01em;color:#18181b;">${EMAIL_BRAND_NAME}</span>`,
    "</td>",
    "</tr>",
    // Main card
    "<tr>",
    '<td class="email-card" style="background-color:#ffffff;border:1px solid #e4e4e7;border-radius:14px;padding:36px 32px;">',
    badgeHtml,
    `<h1 class="email-h1" style="margin:0 0 10px 0;font-size:24px;line-height:32px;font-weight:700;letter-spacing:-0.02em;color:#18181b;">${safeHeading}</h1>`,
    leadHtml,
    options.bodyHtml,
    "</td>",
    "</tr>",
    // Footer
    "<tr>",
    '<td align="left" style="padding:20px 4px 0 4px;">',
    footerNoteHtml,
    `<p style="margin:0;font-size:12px;line-height:18px;color:#a1a1aa;">${EMAIL_BRAND_NAME}</p>`,
    "</td>",
    "</tr>",
    "</table>",
    "</td>",
    "</tr>",
    "</table>",
    "</body>",
    "</html>",
  ].join("\n");
}
