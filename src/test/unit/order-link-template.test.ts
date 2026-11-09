import { describe, expect, it } from "vitest";

import { renderOrderLink } from "@/modules/notifications/templates/order-link";

describe("renderOrderLink", () => {
  it("renders the order number and link in the subject, HTML, and text", () => {
    const rendered = renderOrderLink({
      orderNumber: 1002,
      email: "buyer@example.com",
      orderUrl: "https://shop.example/orders/1002?token=secret",
    });

    expect(rendered.subject).toBe("Your order ORD-1002 link");
    expect(rendered.html).toContain("ORD-1002");
    expect(rendered.html).toContain(
      "https://shop.example/orders/1002?token=secret",
    );
    expect(rendered.text).toContain("ORD-1002");
    expect(rendered.text).toContain(
      "https://shop.example/orders/1002?token=secret",
    );
  });

  it("escapes HTML in the link", () => {
    const rendered = renderOrderLink({
      orderNumber: 1002,
      email: "buyer@example.com",
      orderUrl: 'https://shop.example/orders/1002?x="<script>',
    });

    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).toContain("&quot;");
  });
});
