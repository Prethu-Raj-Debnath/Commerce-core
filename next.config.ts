import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // Prevent a lockfile outside this repository from changing the workspace root.
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
