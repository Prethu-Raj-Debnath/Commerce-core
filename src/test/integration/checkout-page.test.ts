import { createElement } from "react";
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

import CheckoutCancelPage, {
  metadata as cancelMetadata,
} from "@/app/(storefront)/checkout/cancel/page";
import CheckoutPage, {
  metadata as checkoutMetadata,
} from "@/app/(storefront)/checkout/page";
import CartPage from "@/app/(storefront)/cart/page";
import { siteConfig } from "@/lib/config/site";
import { db } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { formatPrice } from "@/lib/utils";
import * as categoryService from "@/modules/catalog/services/category-service";
import * as optionService from "@/modules/catalog/services/option-service";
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

/** Server Components are async functions returning React elements. */
function renderPage(node: React.ReactNode): string {
  return renderToStaticMarkup(node);
}

/** redirect() rejects with a Next-managed digest; anything else must fail. */
async function expectRedirect(
  promise: Promise<unknown>,
  destination: string,
): Promise<void> {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).not.toBeNull();
  const digest = String((error as { digest?: string }).digest ?? "");
  expect(digest).toContain("NEXT_REDIRECT");
  expect(digest).toContain(destination);
}

let sequence = 0;

async function makeUser() {
  const [user] = await db
    .insert(users)
    .values({
      name: "Checkout Page User",
      email: `checkout-page-${++sequence}@example.com`,
    })
    .returning();
  return user;
}

async function makeVariant(
  options: {
    price?: number;
    stock?: number;
    withOption?: boolean;
    publish?: boolean;
  } = {},
) {
  const label = `checkout-page-${++sequence}`;
  const category = await categoryService.createCategory({
    name: `Checkout Page ${label}`,
    slug: `${label}-cat`,
  });
  const product = await productService.createProduct({
    name: `Checkout Page Product ${label}`,
    slug: label,
    categoryIds: [category.id],
    defaultVariant: { sku: `CHECKOUT-PAGE-${label}`, price: options.price ?? 500 },
  });

  const [variant] = await variantService.listVariants(product.id);

  if (options.withOption) {
    const option = await optionService.createOption(product.id, "Size");
    const value = await optionService.createOptionValue(option.id, "M");
    await variantService.updateVariant(variant.id, {
      optionValueIds: [value.id],
    });
  }

  if (options.publish !== false) {
    await productService.publishProduct(product.id);
  }
  if (options.stock !== undefined) {
    await inventoryService.setQuantity(variant.id, options.stock);
  }

  return { category, product, variant };
}

function createGuestCookie(): { token: string; tokenHash: string } {
  const { token, tokenHash } = generateGuestToken();
  cookieState.value = token;
  return { token, tokenHash };
}

function signIn(userId: string, email: string): void {
  getSession.mockResolvedValue({
    user: { id: userId, email, role: "customer" },
    session: {},
  });
}

async function addGuestItem(variantId: string, quantity = 1) {
  const guest = createGuestCookie();
  await cartService.addItem(
    { userId: null, guestTokenHash: guest.tokenHash },
    { variantId, quantity },
  );
  return guest;
}

describe("checkout page", () => {
  it("redirects an empty cart to /cart", async () => {
    await expectRedirect(CheckoutPage(), "/cart");
  });

  it("renders the order summary and the checkout form", async () => {
    const { product, variant } = await makeVariant({
      price: 700,
      stock: 10,
      withOption: true,
    });
    await addGuestItem(variant.id, 2);

    const html = renderPage(await CheckoutPage());

    expect(html).toContain(product.name);
    expect(html).toContain("Size: M");
    expect(html).toContain("Quantity: 2");
    expect(html).toContain(formatPrice(1400));
    expect(html).toContain(formatPrice(siteConfig.shipping.flatRateMinorUnits));
    expect(html).toContain(formatPrice(1900));
    expect(html).toContain("Subtotal");
    expect(html).toContain("Shipping");
    expect(html).toContain("Total");
    expect(html).toContain("The final amount is confirmed at payment.");

    expect(html).toContain('type="email"');
    expect(html).toContain('autoComplete="email"');
    expect(html).toContain('autoComplete="name"');
    expect(html).toContain('autoComplete="address-line1"');
    expect(html).toContain('autoComplete="address-line2"');
    expect(html).toContain('autoComplete="address-level2"');
    expect(html).toContain('autoComplete="address-level1"');
    expect(html).toContain('autoComplete="postal-code"');
    expect(html).toContain('autoComplete="country"');
    expect(html).toContain('maxLength="2"');
    expect(html).toContain("Two-letter country code, e.g. US");
    expect(html).toContain("Email</label>");
    expect(html).toContain("Full name</label>");
    expect(html).toContain("Address line 1</label>");
    expect(html).toContain("Address line 2 (optional)</label>");
    expect(html).toContain("City</label>");
    expect(html).toContain("State / region (optional)</label>");
    expect(html).toContain("Postal code</label>");
    expect(html).toContain("Country</label>");
    expect(html).toContain("Continue to payment");
  });

  it("renders the unavailable message and no form when a line is unavailable", async () => {
    const { product, variant } = await makeVariant({ price: 500 });
    await addGuestItem(variant.id, 1);
    await productService.unpublishProduct(product.id);

    const html = renderPage(await CheckoutPage());

    expect(html).toContain(
      "Some items in your cart are no longer available. Remove them to continue.",
    );
    expect(html).toContain('href="/cart"');
    expect(html).not.toContain('type="email"');
    expect(html).not.toContain("Continue to payment");
  });

  it("prefills a signed-in user's email and leaves a guest's empty", async () => {
    const user = await makeUser();
    const customerVariant = await makeVariant();
    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: customerVariant.variant.id, quantity: 1 },
    );

    signIn(user.id, user.email);
    const signedInHtml = renderPage(await CheckoutPage());

    expect(signedInHtml).toContain(`value="${user.email}"`);

    getSession.mockResolvedValue(null);
    const guestVariant = await makeVariant();
    await addGuestItem(guestVariant.variant.id, 1);

    const guestHtml = renderPage(await CheckoutPage());

    expect(guestHtml).toContain('type="email"');
    expect(guestHtml).toContain('value=""');
    expect(guestHtml).not.toContain(user.email);
  });

  it("shows guests the confirm-email field and the sign-in note", async () => {
    const { variant } = await makeVariant({ stock: 10 });
    await addGuestItem(variant.id, 1);

    const html = renderPage(await CheckoutPage());

    expect(html).toContain('id="checkout-confirm-email"');
    expect(html).toContain("Confirm email</label>");
    expect(html).toContain("We use this address to send your order link.");
    expect(html).toContain("Have an account?");
    expect(html).toContain('href="/sign-in?callbackUrl=%2Fcheckout"');
    expect(html).toContain("Sign in</a>");
  });

  it("hides the guest confirmation and sign-in note from signed-in users", async () => {
    const user = await makeUser();
    const { variant } = await makeVariant({ stock: 10 });
    await cartService.addItem(
      { userId: user.id, guestTokenHash: null },
      { variantId: variant.id, quantity: 1 },
    );

    signIn(user.id, user.email);
    const html = renderPage(await CheckoutPage());

    expect(html).not.toContain('id="checkout-confirm-email"');
    expect(html).not.toContain("Confirm email");
    expect(html).not.toContain("Have an account?");
    expect(html).not.toContain('href="/sign-in?callbackUrl=%2Fcheckout"');
  });

  it("marks both checkout pages noindex", () => {
    expect(checkoutMetadata.title).toBe("Checkout");
    expect(checkoutMetadata.robots).toEqual({ index: false, follow: false });
    expect(cancelMetadata.title).toBe("Payment cancelled");
    expect(cancelMetadata.robots).toEqual({ index: false, follow: false });
  });
});

describe("checkout cancel page", () => {
  it("explains the cancellation and links to the cart and products without reading data", () => {
    getSession.mockClear();

    const html = renderPage(createElement(CheckoutCancelPage));

    expect(html).toContain("Payment cancelled");
    expect(html).toContain("was cancelled");
    expect(html).toContain("still saved");
    expect(html).toContain("not charged");
    expect(html).toContain('href="/cart"');
    expect(html).toContain('href="/products"');
    // No session read (and therefore no auth/database access) happens here.
    expect(getSession).not.toHaveBeenCalled();
  });
});

describe("cart page checkout entry point", () => {
  it("shows the checkout link when every line is purchasable", async () => {
    const { variant } = await makeVariant({ price: 500 });
    await addGuestItem(variant.id, 1);

    const html = renderPage(await CartPage());

    expect(html).toContain("Proceed to checkout");
    expect(html).toContain('href="/checkout"');
    expect(html).not.toContain("Remove unavailable items to continue.");
  });

  it("shows the remove-unavailable message instead when a line is unavailable", async () => {
    const { product, variant } = await makeVariant({ price: 500 });
    await addGuestItem(variant.id, 1);
    await productService.unpublishProduct(product.id);

    const html = renderPage(await CartPage());

    expect(html).toContain("Remove unavailable items to continue.");
    expect(html).not.toContain("Proceed to checkout");
    expect(html).not.toContain('href="/checkout"');
  });
});
