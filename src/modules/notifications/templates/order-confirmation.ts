/**
 * Order confirmation email template (DEC-010).
 *
 * Pure: no I/O, no SDK, and no imports from another module. Notifications
 * receives everything it needs as input from Checkout, so this file owns the
 * data shape the caller must provide rather than importing Orders' types.
 */
import {
  escapeHtml,
  renderEmailButton,
  renderEmailLayout,
  renderFallbackLink,
} from "./layout";

export type OrderConfirmationItem = {
  productName: string;
  optionLabel: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export type OrderConfirmationShipping = {
  name: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string;
  country: string;
};

export type OrderConfirmationData = {
  orderNumber: number;
  email: string;
  createdAt: Date;
  items: OrderConfirmationItem[];
  subtotal: number;
  shippingTotal: number;
  total: number;
  shipping: OrderConfirmationShipping;
  orderUrl: string;
  formatMoney: (minor: number) => string;
};

export type RenderedOrderConfirmation = {
  subject: string;
  html: string;
  text: string;
};

/** Deterministic UTC formatting — never locale-dependent. */
function formatPlacedAt(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function isPresent(value: string | null): value is string {
  return value !== null && value.trim() !== "";
}

/** Address lines with empty optional fields omitted, in display order. */
function shippingLines(shipping: OrderConfirmationShipping): string[] {
  const lines = [shipping.name, shipping.line1];
  if (isPresent(shipping.line2)) {
    lines.push(shipping.line2);
  }
  lines.push(shipping.city);
  if (isPresent(shipping.region)) {
    lines.push(shipping.region);
  }
  lines.push(shipping.postalCode, shipping.country);
  return lines;
}

export function renderOrderConfirmation(
  data: OrderConfirmationData,
): RenderedOrderConfirmation {
  const orderLabel = `ORD-${data.orderNumber}`;
  const subject = `Order ${orderLabel} confirmed`;
  const placedAt = formatPlacedAt(data.createdAt);
  const addressLines = shippingLines(data.shipping);

  const itemRowsHtml = data.items
    .map((item, index) => {
      const optionHtml = isPresent(item.optionLabel)
        ? `<div style="margin-top:2px;font-size:13px;line-height:18px;color:#71717a;">${escapeHtml(item.optionLabel)}</div>`
        : "";
      const borderTop = index === 0 ? "" : "border-top:1px solid #f4f4f5;";
      return [
        "<tr>",
        `<td valign="top" style="padding:14px 12px 14px 0;${borderTop}">`,
        `<div style="font-size:14px;line-height:20px;font-weight:600;color:#18181b;">${escapeHtml(item.productName)}</div>`,
        optionHtml,
        `<div style="margin-top:4px;font-size:12px;line-height:18px;color:#71717a;">Qty ${item.quantity} &times; ${escapeHtml(data.formatMoney(item.unitPrice))}</div>`,
        "</td>",
        `<td valign="top" align="right" style="padding:14px 0;white-space:nowrap;font-size:14px;line-height:20px;font-weight:600;color:#18181b;font-variant-numeric:tabular-nums;${borderTop}">${escapeHtml(data.formatMoney(item.lineTotal))}</td>`,
        "</tr>",
      ].join("");
    })
    .join("");

  const itemLinesText = data.items
    .map((item) => {
      const option = isPresent(item.optionLabel)
        ? ` (${item.optionLabel})`
        : "";
      return [
        `- ${item.productName}${option}`,
        `  Quantity: ${item.quantity}`,
        `  Unit price: ${data.formatMoney(item.unitPrice)}`,
        `  Line total: ${data.formatMoney(item.lineTotal)}`,
      ].join("\n");
    })
    .join("\n");

  const bodyHtml = [
    // Order metadata strip
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:#fafafa;border:1px solid #e4e4e7;border-radius:10px;margin-bottom:24px;">',
    "<tr>",
    '<td style="padding:14px 16px;">',
    `<div style="font-size:12px;line-height:16px;color:#71717a;text-transform:uppercase;letter-spacing:0.05em;">Order number</div>`,
    `<div style="margin-top:2px;font-size:15px;line-height:22px;font-weight:700;color:#18181b;">${escapeHtml(orderLabel)}</div>`,
    `<div style="margin-top:4px;font-size:12px;line-height:18px;color:#71717a;">Placed on ${escapeHtml(placedAt)}</div>`,
    "</td>",
    "</tr>",
    "</table>",

    // Items section
    '<h2 style="margin:0 0 8px 0;font-size:13px;line-height:18px;font-weight:600;letter-spacing:0.05em;text-transform:uppercase;color:#71717a;">Items</h2>',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-top:1px solid #e4e4e7;border-bottom:1px solid #e4e4e7;">',
    `<tbody>${itemRowsHtml}</tbody>`,
    "</table>",

    // Totals
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin-top:16px;margin-bottom:24px;">',
    "<tr>",
    '<td style="padding:4px 0;font-size:14px;line-height:20px;color:#52525b;">Subtotal</td>',
    `<td align="right" style="padding:4px 0;font-size:14px;line-height:20px;color:#18181b;font-variant-numeric:tabular-nums;">${escapeHtml(data.formatMoney(data.subtotal))}</td>`,
    "</tr>",
    "<tr>",
    '<td style="padding:4px 0;font-size:14px;line-height:20px;color:#52525b;">Shipping</td>',
    `<td align="right" style="padding:4px 0;font-size:14px;line-height:20px;color:#18181b;font-variant-numeric:tabular-nums;">${escapeHtml(data.formatMoney(data.shippingTotal))}</td>`,
    "</tr>",
    "<tr>",
    '<td style="padding:12px 0 0 0;border-top:1px solid #e4e4e7;font-size:15px;line-height:22px;font-weight:700;color:#18181b;">Total</td>',
    `<td align="right" style="padding:12px 0 0 0;border-top:1px solid #e4e4e7;font-size:16px;line-height:22px;font-weight:700;color:#18181b;font-variant-numeric:tabular-nums;">${escapeHtml(data.formatMoney(data.total))}</td>`,
    "</tr>",
    "</table>",

    // Shipping address
    '<h2 style="margin:0 0 8px 0;font-size:13px;line-height:18px;font-weight:600;letter-spacing:0.05em;text-transform:uppercase;color:#71717a;">Shipping address</h2>',
    `<p style="margin:0 0 24px 0;padding:14px 16px;background-color:#fafafa;border:1px solid #e4e4e7;border-radius:10px;font-size:14px;line-height:22px;color:#27272a;">${addressLines.map(escapeHtml).join("<br>")}</p>`,

    // CTA + fallback link
    renderEmailButton("View your order", data.orderUrl),
    renderFallbackLink(data.orderUrl, "Or open this link:"),
  ].join("\n");

  const html = renderEmailLayout({
    preheader: `Order ${orderLabel} confirmed — total ${data.formatMoney(data.total)}.`,
    badge: "Order confirmed",
    heading: "Thank you for your order",
    lead: `We received your payment and your order ${orderLabel} is confirmed.`,
    bodyHtml,
    footerNote: `This confirmation was sent to ${data.email}.`,
  });

  const text = [
    "Thank you for your order.",
    "",
    `Order ${orderLabel} has been confirmed.`,
    `Placed on ${placedAt}.`,
    "",
    "Items:",
    itemLinesText,
    "",
    `Subtotal: ${data.formatMoney(data.subtotal)}`,
    `Shipping: ${data.formatMoney(data.shippingTotal)}`,
    `Total: ${data.formatMoney(data.total)}`,
    "",
    "Shipping address:",
    addressLines.join("\n"),
    "",
    `This confirmation was sent to ${data.email}.`,
    "",
    `View your order: ${data.orderUrl}`,
  ].join("\n");

  return { subject, html, text };
}
