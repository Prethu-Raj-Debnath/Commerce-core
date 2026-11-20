import path from "node:path";
import type { NextConfig } from "next";

const redirectFromHost = process.env.REDIRECT_FROM_HOST;
const appUrl = process.env.APP_URL?.replace(/\/+$/, "");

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
    // Order pages may be reached through a guest access-token link; never leak
    // that URL through Referer, browser/proxy caches, or search indexes
    // (DEC-053). The metadata files also set referrer/noindex, but headers are
    // the enforcement point and cover every response under the paths.
    const sensitiveOrderHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "no-store" },
      { key: "X-Robots-Tag", value: "noindex" },
    ];

    return [
      { source: "/orders/:path*", headers: sensitiveOrderHeaders },
      { source: "/checkout/success", headers: sensitiveOrderHeaders },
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
