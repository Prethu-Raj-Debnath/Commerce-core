import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

import { siteConfig } from "@/lib/config/site"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const priceFormatter = new Intl.NumberFormat(siteConfig.currency.locale, {
  style: "currency",
  currency: siteConfig.currency.code,
})

const compactPriceFormatter = new Intl.NumberFormat(siteConfig.currency.locale, {
  style: "currency",
  currency: siteConfig.currency.code,
  notation: "compact",
  maximumFractionDigits: 1,
  trailingZeroDisplay: "stripIfInteger",
})

/**
 * Format a price held in integer minor units (`1999` → "$19.99", DEC-020) for
 * display, using the single site-wide currency configuration.
 */
export function formatPrice(minorUnits: number): string {
  return priceFormatter.format(minorUnits / 100)
}

/**
 * Compact currency label for axis ticks (`500000` → "$5K"), sharing the same
 * site-wide currency configuration as `formatPrice`.
 */
export function formatCompactPrice(minorUnits: number): string {
  return compactPriceFormatter.format(minorUnits / 100)
}

/**
 * Reduce an untrusted post-login destination to a same-origin path.
 *
 * Resolving through the URL parser (rather than string prefix checks) is what
 * makes this robust: the parser strips embedded tabs/newlines/CR and normalises
 * backslashes, so inputs like "/\t/evil.com" (which a browser would otherwise
 * read as protocol-relative "//evil.com") cannot escape. Anything that isn't a
 * same-origin path — external absolute URLs, "//host", "javascript:", etc. —
 * falls back to "/".
 */
export function safeRedirectTarget(value: string | null | undefined): string {
  if (!value) {
    return "/"
  }
  try {
    const base = "http://localhost"
    const url = new URL(value, base)
    if (url.origin !== base) {
      return "/"
    }
    return url.pathname + url.search + url.hash
  } catch {
    return "/"
  }
}

/**
 * Attach a validated `callbackUrl` to a same-origin auth-page path.
 *
 * When the raw value is absent, the plain path is returned so the destination
 * keeps its default behavior. When present, `safeRedirectTarget` reduces it to
 * a same-origin path before it is encoded, so an external or malformed value
 * can never be carried across the hand-off.
 */
export function withSafeCallbackUrl(
  path: string,
  rawCallbackUrl: string | null | undefined,
): string {
  if (!rawCallbackUrl) {
    return path
  }
  const params = new URLSearchParams({
    callbackUrl: safeRedirectTarget(rawCallbackUrl),
  })
  return `${path}?${params.toString()}`
}
