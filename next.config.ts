import type { NextConfig } from "next";

/**
 * Static security headers. The Content-Security-Policy needs a per-request
 * nonce, so it is set in `src/proxy.ts` instead.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  // HSTS only in production: it must never pin localhost to https.
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  // End-to-end runs build into their own folder so they can run next to `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // End-to-end runs use their own tsconfig, so the dev server there never edits tsconfig.json.
  typescript: { tsconfigPath: process.env.NEXT_TSCONFIG || "tsconfig.json" },
  poweredByHeader: false,
  // Dev only: forwarding browser console output made the dev server rebuild and reload in a loop on Windows.
  logging: { browserToTerminal: false },
  reactStrictMode: true,
  serverExternalPackages: ["@node-rs/argon2", "pino", "mongoose", "nodemailer", "sharp", "msw"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
