"use client";

import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { WifiOff } from "lucide-react";
import {
  OFFLINE_OUTBOX_UPDATED_EVENT,
  flushOfflineOutbox,
  listOfflineOutboxItems,
  removeOfflineOutboxItem,
  retryOfflineOutboxItem,
} from "@/lib/offline-outbox";
import {
  OFFLINE_PACKAGES_UPDATED_EVENT,
  detectOfflineBrowserCapabilities,
  downloadPackageForOffline,
  listStoredOfflinePackages,
  removeOfflinePackage,
  type DownloadPackageOutcome,
} from "@/lib/offline-package-manager";
import { isOfflinePackageReady } from "@/lib/offline-package-helpers";
import type {
  DownloadProgressInfo,
  OfflineBrowserCapabilities,
  OfflineOutboxItem,
  StoredOfflinePackage,
} from "@/lib/offline-types";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PwaContextValue {
  isOnline: boolean;
  swReady: boolean;
  swError: string | null;
  canInstall: boolean;
  isInstalled: boolean;
  capabilities: OfflineBrowserCapabilities;
  downloadedPackages: Record<string, StoredOfflinePackage>;
  activeDownloads: Record<string, DownloadProgressInfo>;
  downloadErrors: Record<string, string>;
  outboxItems: OfflineOutboxItem[];
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
  startPackageDownload: (packageId: string) => Promise<DownloadPackageOutcome>;
  cancelPackageDownload: (packageId: string) => void;
  removeDownloadedPackage: (packageId: string) => Promise<{ ok: boolean; error?: string }>;
  refreshOfflinePackages: () => Promise<void>;
  flushOutboxNow: () => Promise<void>;
  retryOutboxItem: (id: string) => Promise<void>;
  dismissOutboxItem: (id: string) => Promise<void>;
}

const DEFAULT_CAPABILITIES: OfflineBrowserCapabilities = {
  serviceWorkerSupported: false,
  indexedDbSupported: false,
  cacheStorageSupported: false,
  storageEstimateSupported: false,
  isLikelyPrivateOrRestricted: false,
};

const PwaContext = createContext<PwaContextValue | null>(null);

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) {
    return {
      isOnline: true,
      swReady: false,
      swError: null,
      canInstall: false,
      isInstalled: false,
      capabilities: DEFAULT_CAPABILITIES,
      downloadedPackages: {},
      activeDownloads: {},
      downloadErrors: {},
      outboxItems: [],
      promptInstall: async () => "unavailable",
      startPackageDownload: async () => ({
        ok: false,
        error: "مدیریت آفلاین در دسترس نیست.",
      }),
      cancelPackageDownload: () => {},
      removeDownloadedPackage: async () => ({
        ok: false,
        error: "مدیریت آفلاین در دسترس نیست.",
      }),
      refreshOfflinePackages: async () => {},
      flushOutboxNow: async () => {},
      retryOutboxItem: async () => {},
      dismissOutboxItem: async () => {},
    };
  }
  return ctx;
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [swReady, setSwReady] = useState(false);
  const [swError, setSwError] = useState<string | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [installEvent, setInstallEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [capabilities, setCapabilities] =
    useState<OfflineBrowserCapabilities>(DEFAULT_CAPABILITIES);
  const [downloadedPackages, setDownloadedPackages] = useState<
    Record<string, StoredOfflinePackage>
  >({});
  const [activeDownloads, setActiveDownloads] = useState<
    Record<string, DownloadProgressInfo>
  >({});
  const [downloadErrors, setDownloadErrors] = useState<Record<string, string>>(
    {}
  );
  const [outboxItems, setOutboxItems] = useState<OfflineOutboxItem[]>([]);

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const inFlightDownloadsRef = useRef<Map<string, Promise<DownloadPackageOutcome>>>(
    new Map()
  );
  const retryTimerRef = useRef<number | null>(null);
  const scheduleOutboxRetryRef = useRef<(nextRetryAt: number | null) => void>(
    () => {}
  );

  const refreshOfflinePackages = useCallback(async () => {
    const all = await listStoredOfflinePackages();
    const readyMap: Record<string, StoredOfflinePackage> = {};
    for (const pkg of all) {
      if (isOfflinePackageReady(pkg)) {
        readyMap[pkg.packageId] = pkg;
      }
    }
    setDownloadedPackages(readyMap);
  }, []);

  const refreshOutbox = useCallback(async () => {
    const items = await listOfflineOutboxItems();
    setOutboxItems(items);
  }, []);

  const scheduleOutboxRetry = useCallback(
    (nextRetryAt: number | null) => {
      if (typeof window === "undefined") return;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (!nextRetryAt) return;
      const delayMs = Math.max(1000, nextRetryAt - Date.now());
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        void flushOfflineOutbox().then((res) => {
          void refreshOutbox();
          if (res.remainingCount > 0 && res.nextRetryAt) {
            scheduleOutboxRetryRef.current(res.nextRetryAt);
          }
        });
      }, delayMs);
    },
    [refreshOutbox]
  );

  useEffect(() => {
    scheduleOutboxRetryRef.current = scheduleOutboxRetry;
  }, [scheduleOutboxRetry]);

  const flushOutboxNow = useCallback(async () => {
    const res = await flushOfflineOutbox({ force: true });
    await refreshOutbox();
    if (res.remainingCount > 0 && res.nextRetryAt) {
      scheduleOutboxRetry(res.nextRetryAt);
    }
  }, [refreshOutbox, scheduleOutboxRetry]);

  const retryOutboxItem = useCallback(
    async (id: string) => {
      const res = await retryOfflineOutboxItem(id);
      await refreshOutbox();
      if (res.remainingCount > 0 && res.nextRetryAt) {
        scheduleOutboxRetry(res.nextRetryAt);
      }
    },
    [refreshOutbox, scheduleOutboxRetry]
  );

  const dismissOutboxItem = useCallback(
    async (id: string) => {
      await removeOfflineOutboxItem(id);
      await refreshOutbox();
    },
    [refreshOutbox]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const initTimer = window.setTimeout(() => {
      setCapabilities(detectOfflineBrowserCapabilities());
      setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);

      const standaloneMatch =
        window.matchMedia?.("(display-mode: standalone)").matches ||
        Boolean((navigator as { standalone?: boolean }).standalone);
      setIsInstalled(standaloneMatch);
    }, 0);

    void Promise.resolve().then(() => refreshOfflinePackages());
    void Promise.resolve().then(() => refreshOutbox());

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((registration) => {
          setSwReady(true);
          setSwError(null);
          if (registration.waiting) {
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
          }
        })
        .catch(() => {
          setSwReady(false);
          setSwError("ثبت سرویس‌ورکر آفلاین در این مرورگر انجام نشد.");
        });
    }

    function handleOnline() {
      setIsOnline(true);
      void flushOfflineOutbox({ force: true }).then((res) => {
        void refreshOutbox();
        if (res.remainingCount > 0 && res.nextRetryAt) {
          scheduleOutboxRetry(res.nextRetryAt);
        }
      });
    }

    function handleOffline() {
      setIsOnline(false);
    }

    function handleBeforeInstallPrompt(e: Event) {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    }

    function handleAppInstalled() {
      setIsInstalled(true);
      setInstallEvent(null);
    }

    function handlePackagesUpdated() {
      void refreshOfflinePackages();
    }

    function handleOutboxUpdated() {
      void refreshOutbox();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void flushOfflineOutbox().then((res) => {
          void refreshOutbox();
          if (res.remainingCount > 0 && res.nextRetryAt) {
            scheduleOutboxRetry(res.nextRetryAt);
          }
        });
      }
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener(OFFLINE_PACKAGES_UPDATED_EVENT, handlePackagesUpdated);
    window.addEventListener(OFFLINE_OUTBOX_UPDATED_EVENT, handleOutboxUpdated);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    if (navigator.onLine) {
      void flushOfflineOutbox().then((res) => {
        void refreshOutbox();
        if (res.remainingCount > 0 && res.nextRetryAt) {
          scheduleOutboxRetry(res.nextRetryAt);
        }
      });
    }

    return () => {
      window.clearTimeout(initTimer);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener(
        OFFLINE_PACKAGES_UPDATED_EVENT,
        handlePackagesUpdated
      );
      window.removeEventListener(
        OFFLINE_OUTBOX_UPDATED_EVENT,
        handleOutboxUpdated
      );
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [refreshOfflinePackages, refreshOutbox, scheduleOutboxRetry]);

  const promptInstall = useCallback(async () => {
    if (!installEvent) return "unavailable" as const;
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") {
        setInstallEvent(null);
      }
      return choice.outcome;
    } catch {
      return "unavailable" as const;
    }
  }, [installEvent]);

  const startPackageDownload = useCallback(
    async (packageId: string): Promise<DownloadPackageOutcome> => {
      const existing = inFlightDownloadsRef.current.get(packageId);
      if (existing) return existing;

      const controller = new AbortController();
      abortControllersRef.current.set(packageId, controller);

      setDownloadErrors((prev) => {
        const next = { ...prev };
        delete next[packageId];
        return next;
      });
      setActiveDownloads((prev) => ({
        ...prev,
        [packageId]: {
          packageId,
          phase: "shell",
          completedAssets: 0,
          totalAssets: 3,
          percent: 0,
        },
      }));

      const promise = downloadPackageForOffline(packageId, {
        signal: controller.signal,
        onProgress: (progress) => {
          setActiveDownloads((prev) => ({
            ...prev,
            [packageId]: progress,
          }));
        },
      })
        .then(async (outcome) => {
          await refreshOfflinePackages();
          if (!outcome.ok && !outcome.cancelled) {
            setDownloadErrors((prev) => ({
              ...prev,
              [packageId]: outcome.error,
            }));
          }
          return outcome;
        })
        .finally(() => {
          abortControllersRef.current.delete(packageId);
          inFlightDownloadsRef.current.delete(packageId);
          setActiveDownloads((prev) => {
            const next = { ...prev };
            delete next[packageId];
            return next;
          });
        });

      inFlightDownloadsRef.current.set(packageId, promise);
      return promise;
    },
    [refreshOfflinePackages]
  );

  const cancelPackageDownload = useCallback((packageId: string) => {
    const controller = abortControllersRef.current.get(packageId);
    if (controller) {
      controller.abort();
    }
  }, []);

  const removeDownloadedPackage = useCallback(
    async (packageId: string): Promise<{ ok: boolean; error?: string }> => {
      cancelPackageDownload(packageId);
      try {
        await removeOfflinePackage(packageId);
        setDownloadErrors((prev) => {
          const next = { ...prev };
          delete next[packageId];
          return next;
        });
        await refreshOfflinePackages();
        return { ok: true };
      } catch (err) {
        const message =
          err instanceof Error && /[\u0600-\u06FF]/.test(err.message)
            ? err.message
            : "حذف بسته از حافظه آفلاین مرورگر ناموفق بود.";
        setDownloadErrors((prev) => ({ ...prev, [packageId]: message }));
        return { ok: false, error: message };
      }
    },
    [cancelPackageDownload, refreshOfflinePackages]
  );

  const value = useMemo<PwaContextValue>(
    () => ({
      isOnline,
      swReady,
      swError,
      canInstall: Boolean(installEvent) && !isInstalled,
      isInstalled,
      capabilities,
      downloadedPackages,
      activeDownloads,
      downloadErrors,
      outboxItems,
      promptInstall,
      startPackageDownload,
      cancelPackageDownload,
      removeDownloadedPackage,
      refreshOfflinePackages,
      flushOutboxNow,
      retryOutboxItem,
      dismissOutboxItem,
    }),
    [
      activeDownloads,
      cancelPackageDownload,
      capabilities,
      dismissOutboxItem,
      downloadErrors,
      downloadedPackages,
      flushOutboxNow,
      installEvent,
      isInstalled,
      isOnline,
      outboxItems,
      promptInstall,
      refreshOfflinePackages,
      removeDownloadedPackage,
      retryOutboxItem,
      startPackageDownload,
      swError,
      swReady,
    ]
  );

  return (
    <PwaContext.Provider value={value}>
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="bg-amber-50 border-b border-amber-200 text-amber-950 px-4 py-2 text-xs"
        >
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-medium">
              <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
              <span>
                شما در حالت آفلاین هستید؛ بسته‌های دانلودشده بدون اینترنت اجرا می‌شوند.
              </span>
            </span>
            <Link
              href="/offline"
              className="font-bold text-[#1E40AF] hover:underline shrink-0"
            >
              مدیریت بسته‌های آفلاین
            </Link>
          </div>
        </div>
      )}
      {children}
    </PwaContext.Provider>
  );
}
