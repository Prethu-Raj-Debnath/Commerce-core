/**
 * Order confirmation email template (DEC-010).
 *
 * Pure: no I/O, no SDK, and no imports from another module. Notifications
 * receives everything it needs as input from Checkout, so this file owns the
 * data shape the caller must provide rather than importing Orders' types.
 */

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

/**
 * Escape every dynamic value that reaches the HTML. Customer- and
 * catalog-supplied strings are untrusted; the text body stays plain.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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
  const orderUrl = escapeHtml(data.orderUrl);

  const itemRowsHtml = data.items
    .map((item) => {
      const option = isPresent(item.optionLabel)
        ? `<div>${escapeHtml(item.optionLabel)}</div>`
        : "";
      return [
        "<tr>",
        `<td>${escapeHtml(item.productName)}${option}</td>`,
        `<td>${item.quantity}</td>`,
        `<td>${escapeHtml(data.formatMoney(item.unitPrice))}</td>`,
        `<td>${escapeHtml(data.formatMoney(item.lineTotal))}</td>`,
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

  const html = [
    "<!doctype html>",
    "<html>",
    "<body>",
    "<h1>Thank you for your order</h1>",
    `<p>Order ${escapeHtml(orderLabel)} has been confirmed.</p>`,
    `<p>Placed on ${escapeHtml(placedAt)}.</p>`,
    "<h2>Items</h2>",
    "<table>",
    "<thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Line total</th></tr></thead>",
    `<tbody>${itemRowsHtml}</tbody>`,
    "</table>",
    `<p>Subtotal: ${escapeHtml(data.formatMoney(data.subtotal))}</p>`,
    `<p>Shipping: ${escapeHtml(data.formatMoney(data.shippingTotal))}</p>`,
    `<p><strong>Total: ${escapeHtml(data.formatMoney(data.total))}</strong></p>`,
    "<h2>Shipping address</h2>",
    `<p>${addressLines.map(escapeHtml).join("<br>")}</p>`,
    `<p>This confirmation was sent to ${escapeHtml(data.email)}.</p>`,
    `<p><a href="${orderUrl}">View your order</a></p>`,
    `<p>Or open this link: ${orderUrl}</p>`,
    "</body>",
    "</html>",
  ].join("\n");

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
