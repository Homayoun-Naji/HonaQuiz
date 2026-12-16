import {
  ClientRequestTimeoutError,
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
} from "./client-api";
import {
  OFFLINE_CACHE_NAMES,
  OFFLINE_CORE_ICON_URLS,
  OFFLINE_CORE_SHELL_ROUTES,
  collectOrphanedImageUrls,
  extractCssReferencedAssetUrls,
  extractNextStaticAssetUrlsFromHtml,
  isOfflinePackageReady,
  validateOfflinePackagePayload,
} from "./offline-package-helpers";
import {
  OfflineStorageError,
  idbDeletePackage,
  idbGetAllPackages,
  idbGetPackage,
  idbPutPackage,
  isIndexedDbAvailable,
} from "./offline-db";
import type {
  DownloadProgressInfo,
  OfflineAppShellManifest,
  OfflineBrowserCapabilities,
  OfflineIntegrityReport,
  OfflinePackageMeta,
  OfflineStorageEstimate,
  StoredOfflinePackage,
} from "./offline-types";

export const OFFLINE_PACKAGES_UPDATED_EVENT = "honaquiz-offline-packages-updated";

function dispatchOfflinePackagesUpdated(detail?: unknown): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  try {
    window.dispatchEvent(
      new CustomEvent(OFFLINE_PACKAGES_UPDATED_EVENT, { detail })
    );
  } catch {
    // Ignore environments without CustomEvent
  }
}

export function detectOfflineBrowserCapabilities(): OfflineBrowserCapabilities {
  if (typeof window === "undefined") {
    return {
      serviceWorkerSupported: false,
      indexedDbSupported: false,
      cacheStorageSupported: false,
      storageEstimateSupported: false,
      isLikelyPrivateOrRestricted: false,
    };
  }

  const serviceWorkerSupported = "serviceWorker" in navigator;
  const indexedDbSupported = isIndexedDbAvailable();
  const cacheStorageSupported = typeof window.caches !== "undefined";
  const storageEstimateSupported =
    typeof navigator !== "undefined" &&
    typeof navigator.storage?.estimate === "function";

  return {
    serviceWorkerSupported,
    indexedDbSupported,
    cacheStorageSupported,
    storageEstimateSupported,
    isLikelyPrivateOrRestricted: !indexedDbSupported || !cacheStorageSupported,
  };
}

export async function getOfflineStorageEstimate(): Promise<OfflineStorageEstimate> {
  const allPackages = await idbGetAllPackages();
  const downloadedPackagesBytes = allPackages
    .filter((p) => isOfflinePackageReady(p))
    .reduce((sum, p) => sum + (Number.isFinite(p.byteSize) ? p.byteSize : 0), 0);

  if (
    typeof navigator === "undefined" ||
    typeof navigator.storage?.estimate !== "function"
  ) {
    return {
      supported: false,
      usageBytes: null,
      quotaBytes: null,
      downloadedPackagesBytes,
    };
  }

  try {
    const estimate = await navigator.storage.estimate();
    return {
      supported: true,
      usageBytes: typeof estimate.usage === "number" ? estimate.usage : null,
      quotaBytes: typeof estimate.quota === "number" ? estimate.quota : null,
      downloadedPackagesBytes,
    };
  } catch {
    return {
      supported: false,
      usageBytes: null,
      quotaBytes: null,
      downloadedPackagesBytes,
    };
  }
}

async function fetchAndCacheExactUrl(
  cache: Cache,
  url: string,
  signal?: AbortSignal
): Promise<number> {
  const existing = await cache.match(url);
  if (existing && existing.ok) {
    const len = Number(existing.headers.get("Content-Length") || 0);
    if (len > 0) return len;
    const buf = await existing.clone().arrayBuffer();
    return buf.byteLength;
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(url, { cache: "no-store", signal, timeoutMs: 20_000 });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    if (err instanceof ClientRequestTimeoutError) {
      throw new Error(`مهلت دریافت فایل (${url}) به پایان رسید. لطفاً اتصال اینترنت را بررسی کنید.`);
    }
    throw new Error(`خطا در دریافت فایل مورد نیاز (${url}). لطفاً اتصال اینترنت را بررسی کنید.`);
  }
  if (!res.ok) {
    throw new Error(`دریافت فایل مورد نیاز ناموفق بود (${url} - کد ${res.status}).`);
  }

  const buf = await res.clone().arrayBuffer();
  await cache.put(url, res);

  const verified = await cache.match(url);
  if (!verified || !verified.ok) {
    throw new Error(`ذخیره‌سازی فایل در حافظه موقت تایید نشد (${url}).`);
  }
  return buf.byteLength;
}

let inFlightShellCachePromise: Promise<void> | null = null;
let appShellVerifiedInSession = false;

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const idx = nextIndex++;
        await worker(items[idx], idx);
      }
    })
  );
}

/**
 * Ensures the app shell routes (/offline, /offline/quiz, core navigation) and
 * all CSS, JS chunks, Vazirmatn fonts, and KaTeX fonts are cached and verified.
 */
export async function ensureOfflineAppShellCached(
  signal?: AbortSignal
): Promise<void> {
  const caps = detectOfflineBrowserCapabilities();
  if (!caps.cacheStorageSupported) {
    throw new OfflineStorageError(
      "UNSUPPORTED",
      "مرورگر شما از Cache Storage برای نگهداری فایل‌های آفلاین پشتیبانی نمی‌کند."
    );
  }

  const shellCache = await window.caches.open(OFFLINE_CACHE_NAMES.shell);
  if (appShellVerifiedInSession) {
    const [quizShellCheck, offlinePageCheck] = await Promise.all([
      shellCache.match("/offline/quiz"),
      shellCache.match("/offline"),
    ]);
    if (quizShellCheck?.ok && offlinePageCheck?.ok) {
      return;
    }
    appShellVerifiedInSession = false;
  }

  if (inFlightShellCachePromise) {
    return inFlightShellCachePromise;
  }

  inFlightShellCachePromise = (async () => {
    const staticCache = await window.caches.open(OFFLINE_CACHE_NAMES.staticAssets);

    // 1. Fetch build-derived app-shell asset manifest
    let manifestAssets: string[] = [...OFFLINE_CORE_ICON_URLS];
    let coreRoutes: string[] = [...OFFLINE_CORE_SHELL_ROUTES];

    const manifestRes = await fetchWithTimeout("/api/offline/app-shell", {
      cache: "no-store",
      signal,
      timeoutMs: 15_000,
    });
    if (manifestRes.ok) {
      const manifest = (await manifestRes.json()) as Partial<OfflineAppShellManifest>;
      if (Array.isArray(manifest.staticAssets)) {
        manifestAssets = Array.from(
          new Set([...OFFLINE_CORE_ICON_URLS, ...manifest.staticAssets])
        );
      }
      if (Array.isArray(manifest.coreRoutes)) {
        coreRoutes = Array.from(
          new Set([...OFFLINE_CORE_SHELL_ROUTES, ...manifest.coreRoutes])
        );
      }
    }

    // 2. Cache core HTML routes and discover runtime HTML asset graph (/offline/quiz & /offline)
    const discoveredStaticUrls = new Set<string>(manifestAssets);

    await runWithConcurrency(coreRoutes, 4, async (routeUrl) => {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const routeRes = await fetchWithTimeout(routeUrl, {
        cache: "no-store",
        signal,
        timeoutMs: 20_000,
      });
      if (!routeRes.ok) {
        if (routeUrl === "/offline/quiz" || routeUrl === "/offline") {
          throw new Error(`پوسته آفلاین برنامه در دسترس نیست (${routeUrl}).`);
        }
        return;
      }
      const html = await routeRes.clone().text();
      await shellCache.put(routeUrl, routeRes);

      for (const staticUrl of extractNextStaticAssetUrlsFromHtml(html)) {
        discoveredStaticUrls.add(staticUrl);
      }
    });

    // 3. Cache all static JS/CSS/font assets & collect CSS URLs for font discovery
    const cssUrlsToInspect: string[] = [];
    const staticList = Array.from(discoveredStaticUrls);
    await runWithConcurrency(staticList, 8, async (url) => {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const targetCache = url.startsWith("/_next/static/") ? staticCache : shellCache;
      await fetchAndCacheExactUrl(targetCache, url, signal);
      if (url.endsWith(".css")) {
        cssUrlsToInspect.push(url);
      }
    });

    // 4. Ensure every font referenced inside cached CSS files (KaTeX + Vazirmatn) is cached
    const fontUrlsToCache = new Set<string>();
    for (const cssUrl of cssUrlsToInspect) {
      const cachedCss = await staticCache.match(cssUrl);
      if (!cachedCss) continue;
      const cssText = await cachedCss.text();
      for (const fontUrl of extractCssReferencedAssetUrls(cssText, cssUrl)) {
        fontUrlsToCache.add(fontUrl);
      }
    }

    await runWithConcurrency(Array.from(fontUrlsToCache), 8, async (fontUrl) => {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      await fetchAndCacheExactUrl(staticCache, fontUrl, signal);
    });

    // 5. Verify critical offline quiz shell exists in cache
    const [quizShellCheck, offlinePageCheck] = await Promise.all([
      shellCache.match("/offline/quiz"),
      shellCache.match("/offline"),
    ]);
    if (!quizShellCheck || !offlinePageCheck) {
      throw new Error("پوسته اجرای آفلاین آزمون‌ها به‌درستی ذخیره نشد.");
    }

    appShellVerifiedInSession = true;
  })().finally(() => {
    inFlightShellCachePromise = null;
  });

  return inFlightShellCachePromise;
}

export async function listStoredOfflinePackages(): Promise<StoredOfflinePackage[]> {
  return idbGetAllPackages();
}

export async function getStoredOfflinePackage(
  packageId: string
): Promise<StoredOfflinePackage | null> {
  return idbGetPackage(packageId);
}

export interface DownloadPackageOptions {
  signal?: AbortSignal;
  onProgress?: (progress: DownloadProgressInfo) => void;
}

export type DownloadPackageOutcome =
  | { ok: true; record: StoredOfflinePackage }
  | { ok: false; cancelled?: boolean; error: string };

export async function downloadPackageForOffline(
  packageId: string,
  options?: DownloadPackageOptions
): Promise<DownloadPackageOutcome> {
  const signal = options?.signal;
  const reportProgress = (
    phase: DownloadProgressInfo["phase"],
    completedAssets: number,
    totalAssets: number
  ) => {
    const safeTotal = Math.max(1, totalAssets);
    const percent = Math.min(100, Math.round((completedAssets / safeTotal) * 100));
    options?.onProgress?.({
      packageId,
      phase,
      completedAssets,
      totalAssets: safeTotal,
      percent,
    });
  };

  const caps = detectOfflineBrowserCapabilities();
  if (!caps.indexedDbSupported || !caps.cacheStorageSupported) {
    return {
      ok: false,
      error:
        "مرورگر شما از قابلیت‌های ذخیره‌سازی آفلاین (IndexedDB / Cache Storage) پشتیبانی نمی‌کند.",
    };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      ok: false,
      error: "برای دانلود بسته باید به اینترنت متصل باشید.",
    };
  }

  const existingValidRecord = await idbGetPackage(packageId);
  const hasExistingValid = isOfflinePackageReady(existingValidRecord);
  const newlyCachedImageUrls: string[] = [];

  try {
    reportProgress("shell", 0, 3);
    await ensureOfflineAppShellCached(signal);

    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    reportProgress("package", 1, 3);
    const pkgRes = await fetchWithTimeout(`/api/offline/packages/${encodeURIComponent(packageId)}`, {
      cache: "no-store",
      signal,
      timeoutMs: 25_000,
    });

    if (!pkgRes.ok) {
      const parsedErr = await parseApiErrorResponse(
        pkgRes,
        "دریافت اطلاعات بسته از سرور ناموفق بود."
      );
      return {
        ok: false,
        error: parsedErr.message,
      };
    }

    const rawPayload = (await pkgRes.json()) as unknown;
    const validated = validateOfflinePackagePayload(rawPayload, packageId);
    if (!validated.ok) {
      return { ok: false, error: validated.error };
    }

    const payload = validated.payload;
    const totalSteps = 2 + payload.requiredImageUrls.length + 1;

    // Check browser quota before writing images + package data
    if (typeof navigator.storage?.estimate === "function") {
      try {
        const est = await navigator.storage.estimate();
        if (
          typeof est.quota === "number" &&
          typeof est.usage === "number" &&
          est.quota - est.usage < payload.estimatedBytes
        ) {
          return {
            ok: false,
            error:
              "فضای ذخیره‌سازی باقی‌مانده مرورگر برای این بسته کافی نیست. لطفاً چند بسته قبلی را حذف کنید.",
          };
        }
      } catch {
        // Proceed if estimate() is restricted
      }
    }

    const imageCache = await window.caches.open(OFFLINE_CACHE_NAMES.images);
    let totalImageBytes = 0;
    let completedImages = 0;

    await runWithConcurrency(payload.requiredImageUrls, 4, async (imgUrl) => {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const alreadyCached = Boolean(await imageCache.match(imgUrl));
      const bytes = await fetchAndCacheExactUrl(imageCache, imgUrl, signal);
      if (!alreadyCached) {
        newlyCachedImageUrls.push(imgUrl);
      }
      totalImageBytes += bytes;
      completedImages += 1;
      reportProgress("images", 2 + completedImages, totalSteps);
    });

    reportProgress("verifying", totalSteps - 1, totalSteps);

    // Final strict verification of all required images before marking package ready
    for (const imgUrl of payload.requiredImageUrls) {
      const check = await imageCache.match(imgUrl);
      if (!check || !check.ok) {
        throw new Error(`تصویر مورد نیاز بسته تایید نشد: ${imgUrl}`);
      }
    }

    const shellCache = await window.caches.open(OFFLINE_CACHE_NAMES.shell);
    const quizShell = await shellCache.match("/offline/quiz");
    if (!quizShell || !quizShell.ok) {
      throw new Error("فایل‌های اجرایی آفلاین آزمون در حافظه یافت نشد.");
    }

    const jsonByteSize = new TextEncoder().encode(
      JSON.stringify(payload.questions)
    ).byteLength;
    const nowIso = new Date().toISOString();

    const storedRecord: StoredOfflinePackage = {
      packageId: payload.packageId,
      version: payload.version,
      updatedAt: payload.updatedAt,
      packageTitle: payload.packageTitle,
      categoryTitle: payload.categoryTitle,
      backHref: payload.backHref,
      kind: payload.kind,
      questionCount: payload.questionCount,
      estimatedBytes: payload.estimatedBytes,
      requiredImageUrls: payload.requiredImageUrls,
      status: "ready",
      questions: payload.questions,
      shellAssetsCached: true,
      assetsVerified: true,
      downloadedAt: nowIso,
      verifiedAt: nowIso,
      byteSize: jsonByteSize + totalImageBytes,
    };

    await idbPutPackage(storedRecord);

    // If this was an update, garbage-collect any old images no longer used by any ready package
    if (hasExistingValid && existingValidRecord) {
      const allPackages = await idbGetAllPackages();
      const removedOldUrls = existingValidRecord.requiredImageUrls.filter(
        (u) => !payload.requiredImageUrls.includes(u)
      );
      const orphaned = collectOrphanedImageUrls({
        candidateUrls: removedOldUrls,
        remainingPackages: allPackages,
        excludingPackageId: packageId,
      });
      await Promise.all(orphaned.map((url) => imageCache.delete(url)));
    }

    reportProgress("verifying", totalSteps, totalSteps);
    dispatchOfflinePackagesUpdated({ packageId, action: "downloaded" });

    return { ok: true, record: storedRecord };
  } catch (err) {
    // Roll back any newly added images that aren't needed by other ready packages
    try {
      if (newlyCachedImageUrls.length > 0 && typeof window.caches !== "undefined") {
        const allPackages = await idbGetAllPackages();
        const orphaned = collectOrphanedImageUrls({
          candidateUrls: newlyCachedImageUrls,
          remainingPackages: allPackages,
          excludingPackageId: packageId,
        });
        const imageCache = await window.caches.open(OFFLINE_CACHE_NAMES.images);
        await Promise.all(orphaned.map((url) => imageCache.delete(url)));
      }
    } catch {
      // Best-effort cleanup
    }

    // Never leave an incomplete non-ready package marked as ready
    if (!hasExistingValid) {
      await idbDeletePackage(packageId).catch(() => undefined);
    }

    dispatchOfflinePackagesUpdated({ packageId, action: "failed" });

    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        ok: false,
        cancelled: true,
        error: "دانلود بسته لغو شد و نسخه ناقصی ذخیره نشد.",
      };
    }

    if (err instanceof OfflineStorageError) {
      return { ok: false, error: err.message };
    }

    if (err instanceof ClientRequestTimeoutError) {
      return { ok: false, error: err.message };
    }

    const described = describeClientFetchException(
      err,
      "ارتباط با سرور هنگام دانلود بسته قطع شد. دانلود کامل نشد و نسخه ناقصی ذخیره نگردید."
    );
    const message =
      err instanceof Error && err.message && /[\u0600-\u06FF]/.test(err.message)
        ? err.message
        : described.message;
    return { ok: false, error: message };
  }
}

export async function verifyOfflinePackageIntegrity(
  packageId: string
): Promise<OfflineIntegrityReport> {
  const record = await idbGetPackage(packageId);
  if (!isOfflinePackageReady(record)) {
    return {
      packageId,
      ok: false,
      missingAssets: [],
      reason: "این بسته به‌صورت کامل در حافظه آفلاین ذخیره نشده است.",
    };
  }

  if (typeof window === "undefined" || typeof window.caches === "undefined") {
    return {
      packageId,
      ok: false,
      missingAssets: [],
      reason: "Cache Storage در این مرورگر در دسترس نیست.",
    };
  }

  const missingAssets: string[] = [];
  const shellCache = await window.caches.open(OFFLINE_CACHE_NAMES.shell);
  const quizShell = await shellCache.match("/offline/quiz");
  if (!quizShell || !quizShell.ok) {
    missingAssets.push("/offline/quiz");
  }

  const imageCache = await window.caches.open(OFFLINE_CACHE_NAMES.images);
  for (const imgUrl of record.requiredImageUrls) {
    const match = await imageCache.match(imgUrl);
    if (!match || !match.ok) {
      missingAssets.push(imgUrl);
    }
  }

  if (missingAssets.length > 0) {
    return {
      packageId,
      ok: false,
      missingAssets,
      reason:
        "برخی فایل‌ها یا تصاویر این بسته از حافظه مرورگر پاک شده‌اند. لطفاً بسته را دوباره دانلود کنید.",
    };
  }

  return { packageId, ok: true, missingAssets: [] };
}

export async function removeOfflinePackage(packageId: string): Promise<void> {
  const existing = await idbGetPackage(packageId);
  await idbDeletePackage(packageId);

  if (existing && typeof window !== "undefined" && typeof window.caches !== "undefined") {
    try {
      const remaining = await idbGetAllPackages();
      const orphaned = collectOrphanedImageUrls({
        candidateUrls: existing.requiredImageUrls,
        remainingPackages: remaining,
        excludingPackageId: packageId,
      });
      const imageCache = await window.caches.open(OFFLINE_CACHE_NAMES.images);
      await Promise.all(orphaned.map((url) => imageCache.delete(url)));
    } catch {
      // Best-effort image cache cleanup
    }
  }

  dispatchOfflinePackagesUpdated({ packageId, action: "removed" });
}

export interface CheckPackageUpdatesResult {
  updates: Record<string, boolean>;
  checkedCount: number;
  failedCount: number;
  error?: string;
}

export async function checkAvailablePackageUpdatesWithStatus(
  packageIds: readonly string[]
): Promise<CheckPackageUpdatesResult> {
  if (packageIds.length === 0) {
    return { updates: {}, checkedCount: 0, failedCount: 0 };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      updates: {},
      checkedCount: 0,
      failedCount: packageIds.length,
      error: "برای بررسی به‌روزرسانی بسته‌ها باید به اینترنت متصل باشید.",
    };
  }

  const stored = await idbGetAllPackages();
  const byId = new Map(stored.map((p) => [p.packageId, p]));
  const updates: Record<string, boolean> = {};
  let checkedCount = 0;
  let failedCount = 0;

  await Promise.all(
    packageIds.map(async (packageId) => {
      const localPkg = byId.get(packageId);
      if (!isOfflinePackageReady(localPkg)) return;
      try {
        const res = await fetchWithTimeout(
          `/api/offline/packages/${encodeURIComponent(packageId)}?metaOnly=1`,
          { cache: "no-store", timeoutMs: 12_000 }
        );
        if (!res.ok) {
          failedCount += 1;
          return;
        }
        const remote = (await res.json().catch(() => null)) as Partial<OfflinePackageMeta> | null;
        if (!remote || typeof remote.version !== "string") {
          failedCount += 1;
          return;
        }
        checkedCount += 1;
        if (remote.version !== localPkg.version) {
          updates[packageId] = true;
        }
      } catch {
        failedCount += 1;
      }
    })
  );

  const error =
    failedCount > 0 && checkedCount === 0
      ? "بررسی به‌روزرسانی بسته‌ها ناموفق بود. لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید."
      : failedCount > 0
        ? `بررسی به‌روزرسانی برای ${failedCount} بسته ناموفق بود.`
        : undefined;

  return { updates, checkedCount, failedCount, ...(error ? { error } : {}) };
}

export async function checkAvailablePackageUpdates(
  packageIds: readonly string[]
): Promise<Record<string, boolean>> {
  const res = await checkAvailablePackageUpdatesWithStatus(packageIds);
  return res.updates;
}
