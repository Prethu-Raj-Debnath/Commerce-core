import Link from "next/link";

import type { Session } from "@/lib/auth/server";

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/products", label: "Products" },
  { href: "/admin/categories", label: "Categories" },
  { href: "/admin/collections", label: "Collections" },
  { href: "/admin/homepage", label: "Homepage" },
  { href: "/admin/inventory", label: "Inventory" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/customers", label: "Customers" },
];

/**
 * Shared admin shell header and navigation bar (DEC-040).
 *
 * Provides persistent navigation across all Phase D management views,
 * displays the current administrator identity, and links back to the storefront.
 */
export function AdminNav({ session }: { session: Session }) {
  const displayName = session.user.name || session.user.email;

  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/admin"
            className="font-semibold tracking-tight text-foreground"
          >
            Commerce-Core Admin
          </Link>
          <nav aria-label="Admin navigation" className="hidden md:flex">
            <ul className="flex items-center gap-4 text-sm font-medium">
              {NAV_ITEMS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <span className="hidden text-muted-foreground sm:inline">
            {displayName}
          </span>
          <Link
            href="/"
            className="rounded border px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            Storefront
          </Link>
        </div>
      </div>
      <div className="border-t px-4 py-2 md:hidden">
        <nav aria-label="Mobile admin navigation">
          <ul className="flex flex-wrap gap-3 text-xs font-medium">
            {NAV_ITEMS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
