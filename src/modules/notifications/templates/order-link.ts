/**
 * Guest order-link email template (DEC-054).
 *
 * Pure: no I/O, no SDK, and no imports from another module. Notifications
 * receives everything it needs as input from the route handler, so this file
 * owns the data shape rather than importing Orders' types.
 */
import {
  escapeHtml,
  renderEmailButton,
  renderEmailLayout,
  renderFallbackLink,
} from "./layout";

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

export function renderOrderLink(data: OrderLinkData): RenderedOrderLink {
  const orderLabel = `ORD-${data.orderNumber}`;
  const subject = `Your order ${orderLabel} link`;

  const bodyHtml = [
    `<p style="margin:0 0 8px 0;font-size:15px;line-height:24px;color:#27272a;">Use the button below to view the status and details of order <strong>${escapeHtml(orderLabel)}</strong>.</p>`,
    renderEmailButton("View your order", data.orderUrl),
    renderFallbackLink(data.orderUrl, "Or open this link:"),
  ].join("\n");

  const html = renderEmailLayout({
    preheader: `Here is your requested access link for order ${orderLabel}.`,
    badge: "Order access",
    heading: "Your order link",
    lead: `You requested a new link to order ${orderLabel}.`,
    bodyHtml,
    footerNote: "If you did not request this, you can safely ignore this email.",
  });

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
