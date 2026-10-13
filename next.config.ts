import path from "node:path";
import type { NextConfig } from "next";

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
};

export default nextConfig;
