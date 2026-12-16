import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: WorkerGlobalScope & typeof globalThis;

// -------------------------------------------------------
// Service worker
//
// - Pre-caches the app's code and pages ("/", "/login", "/more", "/~offline"),
//   so the app opens with no signal. The whole field workflow lives on "/".
// - Never caches API / payment / Power Automate traffic: that data is stored
//   by the app itself in IndexedDB, and responses with a login token must not
//   end up in the browser cache.
// - Updates don't take over mid-stop: a new version waits until the tester
//   taps "Update" (components/UpdatePrompt.tsx sends SKIP_WAITING).
// -------------------------------------------------------

const neverCache = ({ url, request, sameOrigin }: { url: URL; request: Request; sameOrigin: boolean }) =>
  !sameOrigin &&
  (request.headers.has("Authorization") ||
    // paytrace.com: card fields and Protect.js are always fetched fresh
    /(^|\.)abps-erp\.com$|(^|\.)intuit\.com$|(^|\.)paytrace\.com$|(^|\.)powerplatform\.com$|^routes\.googleapis\.com$/.test(url.hostname));

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    { matcher: neverCache, handler: new NetworkOnly() },
    ...defaultCache,
  ],
  // a page that isn't cached shows a friendly offline page instead of the wrong screen
  fallbacks: {
    entries: [
      {
        url: "/~offline",
        matcher: ({ request }) => request.destination === "document",
      },
    ],
  },
});

// Remove caches left by the previous next-pwa / Workbox service worker.
const OLD_CACHES = ["next-static-cache", "pages-cache", "next-data-cache", "start-url"];
self.addEventListener("activate", (event: any) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => OLD_CACHES.includes(name) || name.startsWith("workbox-"))
          .map((name) => caches.delete(name))
      )
    )
  );
});

serwist.addEventListeners();
