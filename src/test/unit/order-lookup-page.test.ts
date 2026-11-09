import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import OrderLookupPage, {
  metadata,
} from "@/app/(storefront)/orders/lookup/page";
import { ORDER_LOOKUP_GENERIC_MESSAGE } from "@/modules/orders/lookup";

describe("order lookup page", () => {
  it("renders the order-number and email form", () => {
    const html = renderToStaticMarkup(OrderLookupPage());

    expect(html).toContain("Find your order");
    expect(html).toContain('id="order-lookup-number"');
    expect(html).toContain('id="order-lookup-email"');
    expect(html).toContain("Order number</label>");
    expect(html).toContain("Email</label>");
    expect(html).toContain("Email me the link");
    // No result is shown before a submit.
    expect(html).not.toContain(ORDER_LOOKUP_GENERIC_MESSAGE);
  });

  it("marks the page noindex and no-referrer", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.referrer).toBe("no-referrer");
  });
});
