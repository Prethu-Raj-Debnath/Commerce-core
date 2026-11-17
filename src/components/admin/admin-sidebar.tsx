"use client";

import {
  Boxes,
  FolderTree,
  Layers,
  LayoutDashboard,
  Menu,
  Package,
  PanelTop,
  ShoppingBag,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/products", label: "Products", icon: Package },
  { href: "/admin/categories", label: "Categories", icon: FolderTree },
  { href: "/admin/collections", label: "Collections", icon: Layers },
  { href: "/admin/homepage", label: "Homepage", icon: PanelTop },
  { href: "/admin/inventory", label: "Inventory", icon: Boxes },
  { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
  { href: "/admin/customers", label: "Customers", icon: Users },
];

const BRAND_CLASS = "font-semibold tracking-tight text-foreground";

const LINK_CLASS =
  "flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const ACTION_BUTTON_CLASS =
  "inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

function isActive(pathname: string, href: string): boolean {
  // Outside the app router (e.g. static tests) the pathname context is null.
  if (!pathname) {
    return false;
  }

  if (href === "/admin") {
    return pathname === href;
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

function SidebarContent({
  displayName,
  pathname,
  navLabel,
  onNavigate,
}: {
  displayName: string;
  pathname: string;
  navLabel: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      <nav
        aria-label={navLabel}
        className="flex-1 overflow-y-auto p-3"
      >
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);

            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  onClick={onNavigate}
                  className={cn(
                    LINK_CLASS,
                    active
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="space-y-2 border-t p-3">
        <p className="truncate px-3 text-sm text-muted-foreground">
          {displayName}
        </p>
        <Link
          href="/"
          onClick={onNavigate}
          className={cn(buttonVariants({ variant: "outline" }), "w-full")}
        >
          Storefront
        </Link>
      </div>
    </>
  );
}

/**
 * Admin shell navigation (DEC-040).
 *
 * Renders a fixed sidebar on desktop and a native dialog drawer below `lg`.
 * The nav list and account block are defined once and shared between both.
 */
export function AdminSidebar({ displayName }: { displayName: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const closeDialog = () => dialogRef.current?.close();

  function handleDialogClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) {
      closeDialog();
    }
  }

  return (
    <>
      <aside className="sticky top-0 hidden h-svh w-60 flex-col border-r bg-background lg:flex">
        <div className="flex h-14 items-center border-b px-4">
          <Link href="/admin" className={BRAND_CLASS}>
            Commerce-Core Admin
          </Link>
        </div>
        <SidebarContent
          displayName={displayName}
          pathname={pathname}
          navLabel="Admin navigation"
        />
      </aside>

      <div className="sticky top-0 z-40 flex h-14 items-center justify-between border-b bg-background px-4 lg:hidden">
        <Link href="/admin" className={BRAND_CLASS}>
          Commerce-Core Admin
        </Link>
        <button
          type="button"
          aria-label="Open admin menu"
          className={cn(
            buttonVariants({ variant: "outline", size: "icon" }),
            "size-10",
          )}
          onClick={() => dialogRef.current?.showModal()}
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
      </div>

      <dialog
        ref={dialogRef}
        aria-label="Admin menu"
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[85vw] border-r bg-background p-0 backdrop:bg-black/40"
        onClick={handleDialogClick}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <Link href="/admin" onClick={closeDialog} className={BRAND_CLASS}>
              Commerce-Core Admin
            </Link>
            <button
              type="button"
              aria-label="Close admin menu"
              className={ACTION_BUTTON_CLASS}
              onClick={closeDialog}
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
          <SidebarContent
            displayName={displayName}
            pathname={pathname}
            navLabel="Mobile admin navigation"
            onNavigate={closeDialog}
          />
        </div>
      </dialog>
    </>
  );
}
