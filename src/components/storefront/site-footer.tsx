import Link from "next/link";

import { siteConfig } from "@/lib/config/site";

const LINK_CLASS =
  "block py-1 text-sm text-muted-foreground hover:text-foreground";

export function SiteFooter() {
  const year = new Date().getFullYear();
  const hasContact =
    siteConfig.supportEmail.length > 0 || siteConfig.social.length > 0;

  return (
    <footer className="mt-auto border-t bg-muted/40">
      <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-lg font-semibold">{siteConfig.name}</p>
            <p className="max-w-xs text-sm text-muted-foreground">
              {siteConfig.description}
            </p>
          </div>

          <div>
            <h2 className="text-sm font-semibold">Shop</h2>
            <ul>
              <li>
                <Link href="/products" className={LINK_CLASS}>
                  Shop all
                </Link>
              </li>
              <li>
                <Link href="/collections" className={LINK_CLASS}>
                  Collections
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-sm font-semibold">Account</h2>
            <ul>
              <li>
                <Link href="/cart" className={LINK_CLASS}>
                  Cart
                </Link>
              </li>
              <li>
                <Link href="/orders" className={LINK_CLASS}>
                  Orders
                </Link>
              </li>
              <li>
                <Link href="/account" className={LINK_CLASS}>
                  Account
                </Link>
              </li>
              <li>
                <Link href="/orders/lookup" className={LINK_CLASS}>
                  Track an order
                </Link>
              </li>
            </ul>
          </div>

          {hasContact ? (
            <div>
              <h2 className="text-sm font-semibold">Get in touch</h2>
              <ul>
                {siteConfig.supportEmail ? (
                  <li>
                    <a
                      href={`mailto:${siteConfig.supportEmail}`}
                      className={LINK_CLASS}
                    >
                      {siteConfig.supportEmail}
                    </a>
                  </li>
                ) : null}
                {siteConfig.social.map((social) => (
                  <li key={social.href}>
                    <a
                      href={social.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={LINK_CLASS}
                    >
                      {social.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t pt-6 text-sm text-muted-foreground sm:flex-row sm:justify-between">
          <p>
            © {year} {siteConfig.name}
          </p>
          <p>Prices in {siteConfig.currency.code}</p>
        </div>
      </div>
    </footer>
  );
}
