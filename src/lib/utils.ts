import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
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
