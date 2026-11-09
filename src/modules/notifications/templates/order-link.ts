/**
 * Guest order-link email template (DEC-054).
 *
 * Pure: no I/O, no SDK, and no imports from another module. Notifications
 * receives everything it needs as input from the route handler, so this file
 * owns the data shape rather than importing Orders' types.
 */

export type OrderLinkData = {
  orderNumber: number;
  email: string;
  orderUrl: string;
};

export type RenderedOrderLink = {
  subject: string;
  html: string;
  text: string;
};

/** Escape every dynamic value that reaches the HTML. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderOrderLink(data: OrderLinkData): RenderedOrderLink {
  const orderLabel = `ORD-${data.orderNumber}`;
  const subject = `Your order ${orderLabel} link`;
  const orderUrl = escapeHtml(data.orderUrl);

  const html = [
    "<!doctype html>",
    "<html>",
    "<body>",
    "<h1>Your order link</h1>",
    `<p>You requested a new link to order ${escapeHtml(orderLabel)}.</p>`,
    `<p><a href="${orderUrl}">View your order</a></p>`,
    `<p>Or open this link: ${orderUrl}</p>`,
    "<p>If you did not request this, you can ignore this email.</p>",
    "</body>",
    "</html>",
  ].join("\n");

  const text = [
    "Your order link",
    "",
    `You requested a new link to order ${orderLabel}.`,
    "",
    `View your order: ${data.orderUrl}`,
    "",
    "If you did not request this, you can ignore this email.",
  ].join("\n");

  return { subject, html, text };
}
