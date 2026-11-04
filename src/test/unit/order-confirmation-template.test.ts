import { describe, expect, it } from "vitest";

import { formatPrice } from "@/lib/utils";
import {
  renderOrderConfirmation,
  type OrderConfirmationData,
} from "@/modules/notifications/templates/order-confirmation";

function confirmationData(
  overrides: Partial<OrderConfirmationData> = {},
): OrderConfirmationData {
  return {
    orderNumber: 1001,
    email: "buyer@example.com",
    createdAt: new Date("2026-02-03T10:20:00.000Z"),
    items: [
      {
        productName: "Analytical Engine",
        optionLabel: "Size: M",
        quantity: 2,
        unitPrice: 2500,
        lineTotal: 5000,
      },
      {
        productName: "Punch Cards",
        optionLabel: null,
        quantity: 1,
        unitPrice: 500,
        lineTotal: 500,
      },
    ],
    subtotal: 5500,
    shippingTotal: 500,
    total: 6000,
    shipping: {
      name: "Ada Lovelace",
      line1: "1 Analytical Way",
      line2: null,
      city: "London",
      region: null,
      postalCode: "SW1A 1AA",
      country: "GB",
    },
    orderUrl: "https://shop.example/orders/1001",
    formatMoney: formatPrice,
    ...overrides,
  };
}

describe("renderOrderConfirmation — content", () => {
  it("uses exactly the order-number subject with no customer text", () => {
    const rendered = renderOrderConfirmation(confirmationData());

    expect(rendered.subject).toBe("Order ORD-1001 confirmed");
  });

  it("includes the order, items, totals, address, and link in both bodies", () => {
    const rendered = renderOrderConfirmation(confirmationData());

    for (const body of [rendered.html, rendered.text]) {
      expect(body).toContain("ORD-1001");
      expect(body).toContain("Analytical Engine");
      expect(body).toContain("Size: M");
      expect(body).toContain("Punch Cards");
      expect(body).toContain(formatPrice(2500));
      expect(body).toContain(formatPrice(5000));
      expect(body).toContain(formatPrice(5500));
      expect(body).toContain(formatPrice(500));
      expect(body).toContain(formatPrice(6000));
      expect(body).toContain("Ada Lovelace");
      expect(body).toContain("1 Analytical Way");
      expect(body).toContain("London");
      expect(body).toContain("SW1A 1AA");
      expect(body).toContain("GB");
      expect(body).toContain("https://shop.example/orders/1001");
    }

    expect(rendered.html).toContain('href="https://shop.example/orders/1001"');
    expect(rendered.text).toContain(
      "View your order: https://shop.example/orders/1001",
    );
    expect(rendered.text).toContain("Quantity: 2");
    expect(rendered.text).toContain("Unit price: $25.00");
    expect(rendered.text).toContain("Line total: $50.00");
  });

  it("omits an empty line2 and region instead of leaving blank lines", () => {
    const rendered = renderOrderConfirmation(confirmationData());

    expect(rendered.html).not.toContain("null");
    expect(rendered.text).not.toContain("null");
    expect(rendered.html).not.toMatch(/<br>\s*<br>/);

    const addressBlock = rendered.text
      .split("Shipping address:\n")[1]
      .split("\n\n")[0];
    expect(addressBlock.split("\n")).toEqual([
      "Ada Lovelace",
      "1 Analytical Way",
      "London",
      "SW1A 1AA",
      "GB",
    ]);
  });

  it("renders line2 and region when provided", () => {
    const rendered = renderOrderConfirmation(
      confirmationData({
        shipping: {
          name: "Ada Lovelace",
          line1: "1 Analytical Way",
          line2: "Flat 2",
          city: "London",
          region: "Greater London",
          postalCode: "SW1A 1AA",
          country: "GB",
        },
      }),
    );

    expect(rendered.html).toContain("Flat 2");
    expect(rendered.html).toContain("Greater London");
    expect(rendered.text).toContain("Flat 2");
    expect(rendered.text).toContain("Greater London");
  });
});

describe("renderOrderConfirmation — escaping", () => {
  it("escapes customer and catalog text in HTML but leaves text plain", () => {
    const xss = "<script>alert(1)</script>";
    const rendered = renderOrderConfirmation(
      confirmationData({
        items: [
          {
            productName: `${xss} Tee`,
            optionLabel: `Colour ${xss}`,
            quantity: 1,
            unitPrice: 1000,
            lineTotal: 1000,
          },
        ],
        subtotal: 1000,
        shippingTotal: 0,
        total: 1000,
        shipping: {
          name: xss,
          line1: xss,
          line2: null,
          city: "London",
          region: null,
          postalCode: "SW1A 1AA",
          country: "GB",
        },
      }),
    );

    expect(rendered.html).not.toContain(xss);
    expect(rendered.html).toContain(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    expect(rendered.text).toContain(`${xss} Tee`);
    expect(rendered.text).toContain(`Colour ${xss}`);
    expect(rendered.text).toContain(xss);
  });

  it("cannot break out of the href with a quote or ampersand in the link", () => {
    const orderUrl =
      'https://shop.example/orders/1001?token="><script>alert(2)</script>&a';
    const rendered = renderOrderConfirmation(
      confirmationData({ orderUrl }),
    );

    expect(rendered.html).not.toContain(
      'href="https://shop.example/orders/1001?token="',
    );
    expect(rendered.html).not.toContain(
      '<script>alert(2)</script>',
    );
    expect(rendered.html).toContain(
      "href=\"https://shop.example/orders/1001?token=&quot;&gt;&lt;script&gt;alert(2)&lt;/script&gt;&amp;a\"",
    );
  });

  it("loads no remote images, stylesheets, CSS urls, or extra http links", () => {
    const rendered = renderOrderConfirmation(confirmationData());
    const withoutOrderUrl = rendered.html
      .split("https://shop.example/orders/1001")
      .join("");

    expect(rendered.html).not.toContain("<img");
    expect(rendered.html).not.toContain("<link");
    expect(rendered.html).not.toContain("url(");
    expect(withoutOrderUrl).not.toContain("http");
    expect(rendered.text).not.toContain("<img");
    expect(rendered.text).not.toContain("<link");
    expect(rendered.text).not.toContain("url(");
  });
});
