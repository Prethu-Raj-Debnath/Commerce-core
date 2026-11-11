import { renderToStaticMarkup } from "react-dom/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, cookieState } = vi.hoisted(() => ({
  getSession: vi.fn(),
  cookieState: { value: null as string | null },
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  // "cart_token" mirrors GUEST_CART_COOKIE_NAME; the factory is hoisted above
  // module imports, so the constant cannot be referenced here.
  cookies: async () => ({
    get: (name: string) =>
      name === "cart_token" && cookieState.value !== null
        ? { name, value: cookieState.value }
        : undefined,
  }),
}));

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession } },
}));

import CartPage, { metadata } from "@/app/(storefront)/cart/page";
import { SiteHeader } from "@/components/storefront/site-header";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { carts, users } from "@/lib/db/schema";
import { formatPrice } from "@/lib/utils";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as productService from "@/modules/catalog/services/product-service";
import * as variantService from "@/modules/catalog/services/variant-service";
import { generateGuestToken } from "@/modules/cart/guest-token";
import * as cartService from "@/modules/cart/services/cart-service";
import * as inventoryService from "@/modules/inventory/service";
import { resetDatabase } from "@/test/db";

beforeEach(async () => {
  getSession.mockReset();
  getSession.mockResolvedValue(null);
  cookieState.value = null;
  await resetDatabase();
});

/**
 * Server Components are async functions returning React elements; the awaited
 * tree renders like any other element tree (same approach as the existing
 * storefront page tests).
 */
function renderPage(node: React.ReactNode): string {
  return renderToStaticMarkup(node);
}

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Cart Page User",
      email: `cart-page-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(options: { price?: number; stock?: number } = {}) {
  const label = `cart-page-${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Cart Page ${label}`,
    slug: `${label}-cat`,
  });
  const product = await productService.createProduct({
    name: `Cart Page Product ${label}`,
    slug: label,
    categoryIds: [category.id],
    defaultVariant: { sku: `CART-PAGE-${label}`, price: options.price ?? 500 },
  });
  await productService.publishProduct(product.id);

  const [variant] = await variantService.listVariants(product.id);
  if (options.stock !== undefined) {
    await inventoryService.setQuantity(variant.id, options.stock);
  }

  return { category, product, variant };
}

function useGuestCookie(): { token: string; tokenHash: string } {
  const { token, tokenHash } = generateGuestToken();
  cookieState.value = token;
  return { token, tokenHash };
}

function signIn(userId: string): void {
  getSession.mockResolvedValue({
    user: { id: userId, role: "customer" },
    session: {},
  });
}

describe("cart page", () => {
  it("renders the empty state and creates no cart for no cookie and no session", async () => {
    const html = renderPage(await CartPage());

    expect(html).toContain("Your cart is empty");
    expect(html).toContain('href="/products"');
    expect(await db.select().from(carts)).toHaveLength(0);
  });

  it("renders guest lines with formatted unit price, line total, and subtotal", async () => {
    const { product, variant } = await makeVariant({ price: 500 });
    const guest = useGuestCookie();
    await cartService.addItem(
      { userId: null, guestTokenHash: guest.tokenHash },
      { variantId: variant.id, quantity: 2 },
    );

    const html = renderPage(await CartPage());

    expect(html).toContain(product.name);
    expect(html).toContain(`href="/products/${product.slug}"`);
    expect(html).toContain(formatPrice(500));
    expect(html).toContain(formatPrice(1000));
    expect(html).toContain("Subtotal");
    expect(html).toContain("Shipping");
    expect(html).toContain(formatPrice(siteConfig.shipping.flatRateMinorUnits));
    expect(html).toContain("Estimated total");
    expect(html).toContain(
      formatPrice(1000 + siteConfig.shipping.flatRateMinorUnits),
    );
    expect(html).toContain('type="number"');
  });

  it("marks an unavailable line, removes its editor, and excludes it from the subtotal", async () => {
    const { product, variant } = await makeVariant({ price: 500 });
    const guest = useGuestCookie();
    await cartService.addItem(
      { userId: null, guestTokenHash: guest.tokenHash },
      { variantId: variant.id, quantity: 2 },
    );
    await productService.unpublishProduct(product.id);

    const html = renderPage(await CartPage());

    expect(html).toContain(product.name);
    expect(html).toContain("No longer available");
    expect(html).not.toContain('type="number"');
    expect(html).toContain("Remove");
    expect(html).toContain("Subtotal");
    expect(html).toContain(formatPrice(0));
  });

  it("shows a signed-in customer their own cart and never the guest's other cart", async () => {
    const user = await makeUser();
    const { product, variant } = await makeVariant();
    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: variant.id, quantity: 1 },
    );

    signIn(user.id);
    const signedInHtml = renderPage(await CartPage());
    expect(signedInHtml).toContain(product.name);

    getSession.mockResolvedValue(null);
    cookieState.value = generateGuestToken().token;
    const guestHtml = renderPage(await CartPage());
    expect(guestHtml).not.toContain(product.name);
    expect(guestHtml).toContain("Your cart is empty");
  });

  it("merges a stale guest cart into a signed-in session and deletes the guest cart", async () => {
    const user = await makeUser();
    const guestVariant = await makeVariant();
    const customerVariant = await makeVariant();
    const guest = useGuestCookie();

    await cartService.addItem(
      { userId: null, guestTokenHash: guest.tokenHash },
      { variantId: guestVariant.variant.id, quantity: 2 },
    );
    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: customerVariant.variant.id, quantity: 1 },
    );

    signIn(user.id);
    const html = renderPage(await CartPage());

    expect(html).toContain(guestVariant.product.name);
    expect(html).toContain(customerVariant.product.name);

    const cartRows = await db.select().from(carts);
    expect(cartRows).toHaveLength(1);
    expect(cartRows[0].user_id).toBe(user.id);
    expect(cartRows[0].token_hash).toBeNull();
  });

  it("marks the page noindex", () => {
    expect(metadata.title).toBe("Cart");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it("notes when a line quantity exceeds available stock", async () => {
    const { variant } = await makeVariant({ stock: 3 });
    const guest = useGuestCookie();
    await cartService.addItem(
      { userId: null, guestTokenHash: guest.tokenHash },
      { variantId: variant.id, quantity: 5 },
    );

    const html = renderPage(await CartPage());

    expect(html).toContain("Only 3 in stock");
  });
});

describe("storefront header cart link", () => {
  it("links to /cart", async () => {
    const html = renderPage(await SiteHeader());

    expect(html).toContain('href="/cart"');
    expect(html).toContain("Cart");
  });
});
