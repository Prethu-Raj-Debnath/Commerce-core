import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { AccountNav } from "./account-nav";
import { MobileAccountNav } from "./mobile-account-nav";
import { MobileMenu } from "./mobile-menu";
import { SearchForm } from "@/components/storefront/search-form";
import { siteConfig } from "@/lib/config/site";
import { getCartItemCountForPage } from "@/modules/cart/cart-page-session";
import { listCategories } from "@/modules/catalog/services/category-service";
import { listPublishedCollections } from "@/modules/catalog/services/collection-service";

const ACTION_LINK_CLASS =
  "inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

const NAV_LINK_CLASS =
  "inline-block py-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50 rounded-md";

/**
 * A decorative badge must never fail a page render, so a count failure
 * degrades to "no badge". Next.js signals dynamic rendering (and redirects)
 * with thrown errors, so those are rethrown before the fallback applies.
 */
async function readCartCount(): Promise<number> {
  try {
    return await getCartItemCountForPage();
  } catch (error) {
    unstable_rethrow(error);
    return 0;
  }
}

/**
 * Shared storefront header with category navigation backed by real category
 * data (`category-service.listCategories()` — the module's existing read, in
 * its established name order). Top-level categories (no parent) are shown;
 * the full tree lands with category browsing. Categories have no visibility
 * flags in the schema, so all of them are public. An empty catalog simply
 * renders "Shop all" — data failures are deliberately NOT caught here so real
 * errors surface instead of a quietly degraded nav.
 *
 * The cart badge reads a read-only count (never creates or merges a cart), so
 * it stays correct after `router.refresh()` following an add-to-cart.
 */
export async function SiteHeader() {
  const [categories, publishedCollections, cartCount] = await Promise.all([
    listCategories(),
    listPublishedCollections(),
    readCartCount(),
  ]);
  const topLevel = categories.filter((category) => category.parent_id === null);
  const hasCollections = publishedCollections.length > 0;
  const cartLabel = `Cart, ${cartCount} ${cartCount === 1 ? "item" : "items"}`;
  const navLinks = [
    { href: "/products", label: "Shop all" },
    ...topLevel.map((category) => ({
      href: `/categories/${category.slug}`,
      label: category.name,
    })),
    ...(hasCollections
      ? [{ href: "/collections", label: "Collections" }]
      : []),
  ];

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow-md"
      >
        Skip to content
      </a>
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <div className="flex items-center gap-4 py-3">
          <MobileMenu links={navLinks}>{await MobileAccountNav()}</MobileMenu>
          <Link
            href="/"
            className="text-lg font-semibold whitespace-nowrap tracking-tight"
          >
            {siteConfig.name}
          </Link>
          <div className="hidden flex-1 justify-center md:flex">
            <div className="w-full max-w-md">
              <SearchForm />
            </div>
          </div>
          <div className="ml-auto flex items-center gap-1 md:gap-3">
            <Link
              href="/cart"
              aria-label={cartLabel}
              className={ACTION_LINK_CLASS}
            >
              <span className="relative inline-flex">
                <ShoppingBag aria-hidden="true" className="size-5" />
                {cartCount > 0 && (
                  <span className="absolute -top-2 -right-2 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-xs leading-none font-medium text-primary-foreground">
                    {cartCount > 99 ? "99+" : cartCount}
                  </span>
                )}
              </span>
            </Link>
            {await AccountNav()}
          </div>
        </div>
        <div className="pb-3 md:hidden">
          <SearchForm />
        </div>
      </div>
      <nav
        aria-label="Storefront navigation"
        className="hidden border-t md:block"
      >
        <ul className="mx-auto flex max-w-6xl items-center gap-6 overflow-x-auto -my-1 py-1 px-4 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden">
          {navLinks.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className={NAV_LINK_CLASS}>
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
