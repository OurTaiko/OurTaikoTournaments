import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  // One self-contained Node.js server for the Docker image; see scripts/assemble-standalone.mjs.
  output: "standalone",
  poweredByHeader: false,
  experimental: { cpus: 2 },
};
export default nextConfig;
