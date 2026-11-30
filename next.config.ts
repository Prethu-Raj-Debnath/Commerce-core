import path from "node:path";
import type { NextConfig } from "next";

// Evaluated at `next build` time when Next.js compiles the redirect table;
// both variables must be available during the build step if host redirects are enabled.
const redirectFromHost = process.env.REDIRECT_FROM_HOST?.trim();
const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, "");

const nextConfig: NextConfig = {
  turbopack: {
    // Prevent a lockfile outside this repository from changing the workspace root.
    root: path.resolve(__dirname),
  },
  images: {
    // Product images are served from Cloudinary (DEC-009) — the store's own
    // cloud, but any res.cloudinary.com delivery URL is provider-issued.
    remotePatterns: [{ protocol: "https", hostname: "res.cloudinary.com" }],
  },
  async headers() {
    // Baseline browser security headers across every route (SEC-002).
    // `form-action` allows Stripe Checkout redirects; `frame-ancestors 'none'`
    // + `X-Frame-Options: DENY` block clickjacking on /admin and /account.
    const globalSecurityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
      {
        key: "Content-Security-Policy",
        value:
          "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://checkout.stripe.com; object-src 'none'",
      },
    ];

    // Pages that may carry bearer tokens in query parameters (guest order
    // access tokens, password reset tokens, email verification links) must
    // never leak through Referer, shared caches, or search indexes (DEC-053, SEC-002).
    const sensitiveTokenHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "no-store" },
      { key: "X-Robots-Tag", value: "noindex" },
    ];

    return [
      { source: "/:path*", headers: globalSecurityHeaders },
      { source: "/orders/:path*", headers: sensitiveTokenHeaders },
      { source: "/checkout/success", headers: sensitiveTokenHeaders },
      { source: "/reset-password", headers: sensitiveTokenHeaders },
      { source: "/verify-email", headers: sensitiveTokenHeaders },
    ];
  },
  async redirects() {
    if (!redirectFromHost || !appUrl) {
      return [];
    }

    return [
      {
        // API routes (including the Stripe webhook), Next assets, and
        // well-known files must stay reachable on the default host: a 307 on
        // a webhook POST breaks delivery, and redirecting assets breaks pages.
        source: "/:path((?!api/|_next/|\\.well-known/).*)",
        has: [{ type: "host", value: redirectFromHost }],
        destination: `${appUrl}/:path`,
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
