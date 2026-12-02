import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import withSerwistInit from "@serwist/next";

// -------------------------------------------------------
// Service worker (Serwist; replaces the unmaintained next-pwa)
// Source: app/sw.ts  ->  built to public/sw.js (generated, not committed)
//
// The field workflow (list -> stop -> report) all lives on "/", so caching
// that page plus the app's code lets the app open with no signal at all.
// -------------------------------------------------------

// Changes every deploy so the pre-cached pages are refreshed with the new code.
const revision = (() => {
  try {
    return execSync("git rev-parse HEAD").toString().trim();
  } catch {
    return String(Date.now());
  }
})();

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  // never reload the page just because signal came back (would lose a half-filled report)
  reloadOnOnline: false,
  cacheOnNavigation: true,
  // (Listing entries here replaces Serwist's automatic scan of public/, so the
  // icons and the header font are listed explicitly.)
  additionalPrecacheEntries: [
    { url: "/", revision },
    { url: "/login", revision },
    { url: "/more", revision },
    { url: "/~offline", revision },
    { url: "/icon-192x192.png", revision },
    { url: "/icon-512x512.png", revision },
    { url: "/icon-maskable-512x512.png", revision },
    { url: "/apple-touch-icon.png", revision },
    { url: "/media/goudyHeap/goudyheap-webfont.woff2", revision },
  ],
});

const nextConfig: NextConfig = {
  env: {
    SERVER: "https://server.abps-erp.com/field",
    QUICKBOOKS: "https://server.abps-erp.com/quickbooks",
    OFFICE: "https://server.abps-erp.com/backflow",
    TOKEN_SERVER: "https://api.intuit.com/quickbooks/v4/payments/tokens",
    VISA_METHOD_REF: "9",
    CASH_METHOD_REF: "4",
    CHECK_METHOD_REF: "5",
    GOOGLE_API_KEY: "AIzaSyDDN477JYDDS-g_c3hLBxR3HEnqaGKSfFo",
    GET_FILES: "https://default23ee31ddf4fb4382aa7b4ac682d35a.71.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/ca19ecbc37f14337a0fa3628bc992315/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=2_ZhA2kqFd02wO3naJCRZ3X33g4494ihGTMrQX2YuXc", 
    GET_LINK: "https://default23ee31ddf4fb4382aa7b4ac682d35a.71.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/ac6eca14d9444001b88c052545e3ef13/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=NB-CWZzK3kZgAs68-8lQe780V3oWpL1NhK6wdiuiI7w"
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  experimental: {
    viewTransition: true,
  },
  reactStrictMode: true,
};

export default withSerwist(nextConfig);