"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { siteConfig } from "@/lib/config/site";

type MobileMenuProps = {
  links: { href: string; label: string }[];
  children: React.ReactNode;
};

const ACTION_BUTTON_CLASS =
  "inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Mobile navigation drawer. The menu button opens a native modal dialog, so
 * focus trapping, Escape, and the backdrop come from the platform. The drawer
 * closes when a link or submit button is used, when the backdrop is clicked,
 * or when the route changes.
 */
export function MobileMenu({ links, children }: MobileMenuProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    dialogRef.current?.close();
  }, [pathname]);

  function handleClick(event: React.MouseEvent<HTMLDialogElement>) {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    if (
      target === event.currentTarget ||
      target.closest("a") ||
      target.closest('button[type="submit"]')
    ) {
      dialogRef.current?.close();
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label="Open menu"
        className={`${ACTION_BUTTON_CLASS} md:hidden`}
        onClick={() => dialogRef.current?.showModal()}
      >
        <Menu aria-hidden="true" className="size-5" />
      </button>
      <dialog
        ref={dialogRef}
        aria-label="Menu"
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-80 max-w-[85vw] border-r bg-background p-0 backdrop:bg-black/40"
        onClick={handleClick}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <span className="text-lg font-semibold tracking-tight">
              {siteConfig.name}
            </span>
            <button
              type="button"
              aria-label="Close menu"
              className={ACTION_BUTTON_CLASS}
              onClick={() => dialogRef.current?.close()}
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          </div>
          <nav
            aria-label="Mobile navigation"
            className="flex-1 overflow-y-auto px-4 py-2"
          >
            <p className="px-2.5 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Shop
            </p>
            <ul>
              {links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="block border-b py-3 text-base font-medium"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          {children ? (
            <div className="mt-auto space-y-2 border-t p-4">{children}</div>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
