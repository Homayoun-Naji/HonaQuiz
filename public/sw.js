// HonaQuiz Offline-First Service Worker
// Manages versioned app-shell, static asset, and explicitly downloaded package image caches.
// Never caches private/authenticated endpoints (/api/auth, /api/student, /api/admin, /profile, /admin).

const CACHE_VERSION = "v1";
const SHELL_CACHE = `honaquiz-shell-${CACHE_VERSION}`;
const STATIC_CACHE = `honaquiz-static-${CACHE_VERSION}`;
const IMAGE_CACHE = `honaquiz-images-${CACHE_VERSION}`;
const EXPECTED_CACHES = new Set([SHELL_CACHE, STATIC_CACHE, IMAGE_CACHE]);

const CORE_SHELL_URLS = [
  "/",
  "/subjects",
  "/konkur",
  "/offline",
  "/offline/quiz",
  "/manifest.webmanifest",
  "/icon.png",
  "/apple-icon.png",
  "/favicon.ico",
  "/logo.png",
];

function isExcludedPath(pathname) {
  return (
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/student") ||
    pathname.startsWith("/api/admin") ||
    pathname.startsWith("/api/reports") ||
    pathname.startsWith("/api/visit") ||
    pathname.startsWith("/api/questions") ||
    pathname.startsWith("/api/offline/packages") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/profile")
  );
}

function isQuizPath(pathname) {
  return /^\/quiz\/[a-zA-Z0-9_-]{2,128}(\/review)?\/?$/.test(pathname);
}

function isCoreAppRoute(pathname) {
  return (
    pathname === "/" ||
    pathname === "/offline" ||
    pathname === "/offline/quiz" ||
    pathname === "/konkur" ||
    pathname === "/subjects" ||
    /^\/subjects\/[a-z0-9-]+(\/\d+)?\/?$/.test(pathname)
  );
}

function isCoreIconOrManifest(pathname) {
  return (
    pathname === "/manifest.webmanifest" ||
    pathname === "/icon.png" ||
    pathname === "/apple-icon.png" ||
    pathname === "/favicon.ico" ||
    pathname === "/logo.png"
  );
}

function isNextRscRequest(request, url) {
  return (
    url.searchParams.has("_rsc") ||
    request.headers.get("RSC") === "1" ||
    request.headers.has("Next-Router-State-Tree") ||
    request.headers.has("Next-Router-Prefetch")
  );
}

function extractNextStaticAssetsFromHtml(html) {
  if (!html || typeof html !== "string") return [];
  const seen = new Set();
  const urls = [];
  const regex = /(?:src|href)=["'](\/_next\/static\/[^"'?#\s]+(?:\?[^"'\s]*)?)["']/g;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const cleanUrl = (match[1] || "").split("?")[0];
    if (cleanUrl && !seen.has(cleanUrl)) {
      seen.add(cleanUrl);
      urls.push(cleanUrl);
    }
  }
  return urls;
}

function extractCssReferencedStaticAssets(cssText, cssPathname) {
  if (!cssText || typeof cssText !== "string") return [];
  const seen = new Set();
  const urls = [];
  const regex = /url\(\s*['"]?([^'")]+)['"]?\s*\)/g;
  const baseUrl = `https://honaquiz.local${cssPathname.startsWith("/") ? cssPathname : `/${cssPathname}`}`;
  let match;
  while ((match = regex.exec(cssText)) !== null) {
    const rawRef = (match[1] || "").trim();
    if (!rawRef || rawRef.startsWith("data:") || rawRef.startsWith("blob:")) {
      continue;
    }
    try {
      const resolved = new URL(rawRef, baseUrl);
      if (
        resolved.origin === "https://honaquiz.local" &&
        resolved.pathname.startsWith("/_next/static/") &&
        !seen.has(resolved.pathname)
      ) {
        seen.add(resolved.pathname);
        urls.push(resolved.pathname);
      }
    } catch {
      // Ignore malformed CSS url() values
    }
  }
  return urls;
}

async function cacheUrlsBestEffort(cacheName, urls) {
  try {
    const cache = await caches.open(cacheName);
    await Promise.all(
      urls.map(async (rawUrl) => {
        try {
          if (cacheName === STATIC_CACHE) {
            const existing = await cache.match(rawUrl);
            if (existing) return;
          }
          const res = await fetch(new Request(rawUrl, { cache: "reload" }));
          if (res && res.ok) {
            await cache.put(rawUrl, res);
          }
        } catch {
          // Ignore transient single-asset or quota errors during install; package downloads verify strictly
        }
      })
    );
  } catch {
    // Ignore CacheStorage open failure in restricted/private environments
  }
}

async function precacheShellHtmlDependencies() {
  try {
    const shellCache = await caches.open(SHELL_CACHE);
    const staticCache = await caches.open(STATIC_CACHE);
    const htmlRoutes = ["/offline", "/offline/quiz", "/"];
    const discoveredStatic = new Set();

    await Promise.all(
      htmlRoutes.map(async (route) => {
        try {
          const cachedHtml = await shellCache.match(route);
          if (!cachedHtml) return;
          const html = await cachedHtml.text();
          for (const assetUrl of extractNextStaticAssetsFromHtml(html)) {
            discoveredStatic.add(assetUrl);
          }
        } catch {
          // Ignore single route inspection errors
        }
      })
    );

    if (discoveredStatic.size > 0) {
      await cacheUrlsBestEffort(STATIC_CACHE, Array.from(discoveredStatic));
    }

    // Extract font/media URLs referenced by cached CSS bundles (works even on Vercel Serverless)
    const cachedStaticRequests = await staticCache.keys();
    const discoveredCssAssets = new Set();
    await Promise.all(
      cachedStaticRequests.map(async (req) => {
        try {
          const url = new URL(req.url);
          if (!url.pathname.endsWith(".css")) return;
          const res = await staticCache.match(req);
          if (!res) return;
          const cssText = await res.text();
          for (const assetUrl of extractCssReferencedStaticAssets(cssText, url.pathname)) {
            discoveredCssAssets.add(assetUrl);
          }
        } catch {
          // Ignore individual stylesheet parse errors
        }
      })
    );

    if (discoveredCssAssets.size > 0) {
      await cacheUrlsBestEffort(STATIC_CACHE, Array.from(discoveredCssAssets));
    }
  } catch {
    // Fallback asset discovery is strictly best-effort
  }
}

async function precacheAppShell() {
  await cacheUrlsBestEffort(SHELL_CACHE, CORE_SHELL_URLS);

  try {
    const manifestRes = await fetch("/api/offline/app-shell", { cache: "no-store" });
    if (manifestRes && manifestRes.ok) {
      const data = await manifestRes.json();
      if (Array.isArray(data.staticAssets) && data.staticAssets.length > 0) {
        await cacheUrlsBestEffort(STATIC_CACHE, data.staticAssets);
      }
      if (Array.isArray(data.coreRoutes) && data.coreRoutes.length > 0) {
        await cacheUrlsBestEffort(SHELL_CACHE, data.coreRoutes);
      }
    }
  } catch {
    // App shell manifest fetch is best-effort during SW install
  }

  await precacheShellHtmlDependencies();
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    precacheAppShell().then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("honaquiz-") && !EXPECTED_CACHES.has(key))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function handleStaticAsset(request, url) {
  try {
    const cache = await caches.open(STATIC_CACHE);
    const cached = await cache.match(url.pathname);
    if (cached) {
      return cached;
    }

    const networkRes = await fetch(request);
    if (networkRes && networkRes.ok && networkRes.type === "basic") {
      await cache.put(url.pathname, networkRes.clone()).catch(() => {});
    }
    return networkRes;
  } catch {
    return Response.error();
  }
}

async function handleCoreIconOrManifest(request, url) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const networkRes = await fetch(request);
    if (networkRes && networkRes.ok) {
      await cache.put(url.pathname, networkRes.clone());
    }
    return networkRes;
  } catch {
    const cached = await cache.match(url.pathname);
    if (cached) return cached;
    return Response.error();
  }
}

async function handleNextImageRequest(request, url) {
  const imageCache = await caches.open(IMAGE_CACHE);
  const rawSource = url.searchParams.get("url");

  try {
    const networkRes = await fetch(request);
    return networkRes;
  } catch {
    const exactMatch = await imageCache.match(request);
    if (exactMatch) return exactMatch;

    if (rawSource && rawSource.startsWith("/")) {
      const canonicalMatch = await imageCache.match(rawSource);
      if (canonicalMatch) return canonicalMatch;
    }

    const shellCache = await caches.open(SHELL_CACHE);
    if (rawSource && rawSource.startsWith("/")) {
      const shellMatch = await shellCache.match(rawSource);
      if (shellMatch) return shellMatch;
    }

    return Response.error();
  }
}

async function handleDownloadedImageAsset(request, url) {
  try {
    const imageCache = await caches.open(IMAGE_CACHE);
    const cached = await imageCache.match(url.pathname);
    if (cached) {
      return cached;
    }
    return await fetch(request);
  } catch {
    return Response.error();
  }
}

async function handleNavigationRequest(request, url) {
  const pathname = url.pathname;
  const shellCache = await caches.open(SHELL_CACHE);

  // Excluded routes (/admin, /profile) are never cached; offline falls back to /offline
  if (isExcludedPath(pathname)) {
    try {
      return await fetch(request);
    } catch {
      const offlineFallback = await shellCache.match("/offline");
      return offlineFallback || Response.error();
    }
  }

  // Quiz routes (/quiz/[packageId], /quiz/[packageId]/review):
  // Online hits network directly (never silently caching arbitrary un-downloaded packages).
  // Offline serves the dedicated /offline/quiz shell which loads explicitly downloaded packages from IndexedDB.
  if (isQuizPath(pathname)) {
    try {
      return await fetch(request);
    } catch {
      const quizShell = await shellCache.match("/offline/quiz");
      if (quizShell) return quizShell;
      const offlineFallback = await shellCache.match("/offline");
      return offlineFallback || Response.error();
    }
  }

  // Core app shell & browse routes: network-first with cached fallback
  try {
    const networkRes = await fetch(request);
    if (networkRes && networkRes.ok && isCoreAppRoute(pathname)) {
      await shellCache.put(pathname, networkRes.clone());
    }
    return networkRes;
  } catch {
    if (isCoreAppRoute(pathname)) {
      const cachedPage = await shellCache.match(pathname);
      if (cachedPage) return cachedPage;
    }
    const offlineFallback = await shellCache.match("/offline");
    return offlineFallback || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache private/auth/sync/report/admin APIs
  if (isExcludedPath(url.pathname) && request.mode !== "navigate") {
    return;
  }

  if (url.pathname === "/api/offline/app-shell") {
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(handleStaticAsset(request, url));
    return;
  }

  if (url.pathname === "/_next/image") {
    event.respondWith(handleNextImageRequest(request, url));
    return;
  }

  if (
    url.pathname.startsWith("/images/questions/") ||
    url.pathname.startsWith("/api/question-images/")
  ) {
    event.respondWith(handleDownloadedImageAsset(request, url));
    return;
  }

  if (isCoreIconOrManifest(url.pathname)) {
    event.respondWith(handleCoreIconOrManifest(request, url));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(request, url));
    return;
  }

  // Let Next.js RSC requests fail cleanly when offline so Next.js falls back to document navigation
  if (isNextRscRequest(request, url)) {
    return;
  }
});
