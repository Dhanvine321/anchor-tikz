import type { NextConfig } from "next";

/**
 * Security headers (SPEC §8). The CSP is strict about *where* things load from:
 * - connect-src: only our origin plus the two AI providers the user can choose
 *   (browser-direct, bring-your-own-key) and Vercel's cookie-free analytics.
 * - no third-party scripts, frames, objects or form targets.
 * Trade-off: script-src allows 'unsafe-inline' because the site is statically
 * pre-rendered and Next.js / next-themes emit inline bootstrap scripts; a
 * nonce-based CSP would force every page to render dynamically. Labels are
 * rendered by KaTeX with trust:false and never as raw HTML, so user content
 * has no path to inline script.
 */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.anthropic.com https://api.openai.com https://vitals.vercel-insights.com https://va.vercel-scripts.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // App code only; tests are typechecked by `npm run typecheck`.
  typescript: { tsconfigPath: "tsconfig.next.json" },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    // Dev needs eval for React Refresh; apply the CSP to production builds only.
    if (process.env.NODE_ENV !== "production") return [];
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
