import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Shared on the plant network by IP (http://<this PC's IP>:3000): without this, `next dev`
  // blocks its own scripts for any host other than localhost and the page never comes alive.
  allowedDevOrigins: ["*.*.*.*"],
  // The plant uses Argos through `next dev` on the network, so Next's corner badge reached every
  // user. Hidden; compile and runtime errors still show (docs: devIndicators). A production build
  // never draws it.
  devIndicators: false,
  // Atlas's login lives at /login and shares this IP:port at times; browsers that remember it
  // land on Argos's 404. Temporary (307) so the browser doesn't cache it if Atlas comes back.
  redirects() {
    return [{ source: "/login", destination: "/entrar", permanent: false }];
  },
};

export default nextConfig;
