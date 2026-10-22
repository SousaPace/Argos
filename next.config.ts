import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Shared on the plant network by IP (http://<this PC's IP>:3000): without this, `next dev`
  // blocks its own scripts for any host other than localhost and the page never comes alive.
  allowedDevOrigins: ["*.*.*.*"],
};

export default nextConfig;
