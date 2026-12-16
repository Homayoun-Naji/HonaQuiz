"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import {
  SessionProvider,
  signIn,
  signOut,
  useSession,
} from "next-auth/react";
import type { StudentProfile, StudentSessionUser } from "@/types/student";
import {
  NAME_UPDATED_EVENT,
  PROGRESS_UPDATED_EVENT,
  RESULTS_OWNER_KEY,
  clearUserScopedStorageOnSignOut,
  getResultsOwner,
  isForeignAuthenticatedStorage,
  prepareStorageForAuthenticatedUser,
  readPendingSyncState,
  setStoredFirstName,
} from "@/lib/storage";
import { syncAccountProgress } from "@/lib/student-sync-client";
import { clearOfflineOutboxForUser } from "@/lib/offline-outbox";
import { computeOutboxBackoffMs } from "@/lib/offline-package-helpers";
import { StudentProfileModal } from "@/components/StudentProfileModal";
import { ConfirmModal } from "@/components/ui/ConfirmModal";

const MAX_SYNC_AUTO_RETRIES = 5;

export type CloudSyncState = "idle" | "syncing" | "synced" | "error";

interface StudentAccountContextValue {
  user: StudentSessionUser | null;
  effectiveStorageOwnerId: string | null;
  status: "loading" | "authenticated" | "unauthenticated";
  authStorageReady: boolean;
  syncState: CloudSyncState;
  lastSyncedAt: string | null;
  syncError: string | null;
  syncNeedsReauth: boolean;
  authActionError: string | null;
  clearAuthActionError: () => void;
  openProfileModal: () => void;
  syncNow: () => Promise<void>;
  signInWithGoogle: (callbackUrl?: string) => Promise<void>;
  signOutStudent: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const StudentAccountContext = createContext<StudentAccountContextValue | null>(null);

export function useStudentAccount(): StudentAccountContextValue {
  const ctx = useContext(StudentAccountContext);
  if (!ctx) {
    return {
      user: null,
      effectiveStorageOwnerId: null,
      status: "unauthenticated",
      authStorageReady: true,
      syncState: "idle",
      lastSyncedAt: null,
      syncError: null,
      syncNeedsReauth: false,
      authActionError: null,
      clearAuthActionError: () => {},
      openProfileModal: () => {},
      syncNow: async () => {},
      signInWithGoogle: async () => {},
      signOutStudent: async () => {},
      refreshSession: async () => {},
    };
  }
  return ctx;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function StudentSyncController({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdminRoute = pathname?.startsWith("/admin") ?? false;
  const { data: session, status, update } = useSession();

  const user: StudentSessionUser | null =
    status === "authenticated" && session?.user?.id ? session.user : null;

  const [authStorageReady, setAuthStorageReady] = useState(false);
  const [offlinePreservedOwnerId, setOfflinePreservedOwnerId] = useState<string | null>(null);
  const [reconcileNonce, setReconcileNonce] = useState(0);
  const [syncState, setSyncState] = useState<CloudSyncState>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNeedsReauth, setSyncNeedsReauth] = useState(false);
  const [authActionError, setAuthActionError] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [pendingSignOutConfirm, setPendingSignOutConfirm] = useState<{
    open: boolean;
    pendingCount: number;
    reason: string;
  }>({ open: false, pendingCount: 0, reason: "" });
  const [signOutConfirmLoading, setSignOutConfirmLoading] = useState(false);

  const lastSyncedUserIdRef = useRef<string | null>(null);
  const previousUserIdRef = useRef<string | null>(null);
  const syncRetryCountRef = useRef<number>(0);
  const syncRetryTimerRef = useRef<number | null>(null);
  const runSyncRef = useRef<(userId: string) => Promise<void>>(async () => {});

  const clearSyncRetryTimer = useCallback(() => {
    if (typeof window !== "undefined" && syncRetryTimerRef.current !== null) {
      window.clearTimeout(syncRetryTimerRef.current);
      syncRetryTimerRef.current = null;
    }
  }, []);

  const clearAuthActionError = useCallback(() => {
    setAuthActionError(null);
  }, []);

  const runSync = useCallback(
    async (userId: string) => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return;
      }
      clearSyncRetryTimer();
      setSyncState("syncing");
      setSyncError(null);
      const outcome = await syncAccountProgress(userId);
      if (outcome.ok) {
        syncRetryCountRef.current = 0;
        setSyncState("synced");
        setLastSyncedAt(outcome.syncedAt);
        setSyncError(null);
        setSyncNeedsReauth(false);
      } else {
        setSyncState("error");
        setSyncError(outcome.error);
        const needsReauth = outcome.status === 401;
        setSyncNeedsReauth(needsReauth);

        const canRetry =
          outcome.retryable !== false &&
          !needsReauth &&
          syncRetryCountRef.current < MAX_SYNC_AUTO_RETRIES;

        if (canRetry && typeof window !== "undefined" && navigator.onLine) {
          const delayMs = computeOutboxBackoffMs(syncRetryCountRef.current);
          syncRetryCountRef.current += 1;
          syncRetryTimerRef.current = window.setTimeout(() => {
            syncRetryTimerRef.current = null;
            void runSyncRef.current(userId);
          }, delayMs);
        } else if (!canRetry && syncRetryCountRef.current >= MAX_SYNC_AUTO_RETRIES) {
          setSyncError(
            `${outcome.error} تلاش خودکار متوقف شد؛ می‌توانید به‌صورت دستی دوباره تلاش کنید.`
          );
        }
      }
    },
    [clearSyncRetryTimer]
  );

  useEffect(() => {
    runSyncRef.current = runSync;
  }, [runSync]);

  const syncNow = useCallback(async () => {
    if (!user?.id || !user.profileCompleted) return;
    syncRetryCountRef.current = 0;
    await runSync(user.id);
  }, [runSync, user]);

  // Reconcile localStorage/sessionStorage ownership synchronously before child effects hydrate quiz state
  useIsomorphicLayoutEffect(() => {
    let active = true;
    const reconcile = () => {
      if (!active) return;
      if (status === "loading") {
        setAuthStorageReady(false);
        return;
      }

      if (status === "authenticated" && user?.id) {
        setOfflinePreservedOwnerId(null);
        const prevUserId = previousUserIdRef.current;
        if (prevUserId && prevUserId !== user.id) {
          clearUserScopedStorageOnSignOut(prevUserId, { forceClearExamStorage: true });
          void clearOfflineOutboxForUser(prevUserId);
        }
        prepareStorageForAuthenticatedUser(user.id, user.profileCompleted);
        previousUserIdRef.current = user.id;
        setAuthStorageReady(true);
        return;
      }

      // status === "unauthenticated"
      // Offline session check failures must NOT wipe an authenticated student's local progress or queue.
      const isBrowserOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      const currentOwner = getResultsOwner();
      if (isBrowserOffline && currentOwner !== "guest") {
        setOfflinePreservedOwnerId(currentOwner);
        setAuthStorageReady(true);
        return;
      }

      setOfflinePreservedOwnerId(null);
      const hadAuthUser = Boolean(previousUserIdRef.current);
      const hadForeignStorage = isForeignAuthenticatedStorage(null);
      if (hadAuthUser || hadForeignStorage) {
        clearUserScopedStorageOnSignOut(previousUserIdRef.current ?? undefined, {
          forceClearExamStorage: hadAuthUser || hadForeignStorage,
        });
        void clearOfflineOutboxForUser(previousUserIdRef.current ?? undefined);
      }
      previousUserIdRef.current = null;
      setAuthStorageReady(true);
    };

    void Promise.resolve().then(reconcile);
    return () => {
      active = false;
    };
  }, [status, user?.id, user?.profileCompleted, reconcileNonce]);

  // Trigger profile modal, name sync, and cloud sync ONLY after profileCompleted === true
  useEffect(() => {
    if (status === "loading" || !authStorageReady) return;

    const timer = window.setTimeout(() => {
      if (status === "authenticated" && user?.id) {
        if (user.profileCompleted && user.profile?.firstName) {
          setStoredFirstName(user.profile.firstName);
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent(NAME_UPDATED_EVENT, { detail: user.profile.firstName })
            );
          }
        }

        if (user.profileCompleted) {
          setProfileModalOpen(false);
          if (lastSyncedUserIdRef.current !== user.id) {
            lastSyncedUserIdRef.current = user.id;
            void runSync(user.id);
          }
        } else {
          lastSyncedUserIdRef.current = null;
          if (!isAdminRoute && pathname !== "/profile") {
            setProfileModalOpen(true);
          }
        }
        return;
      }

      if (status === "unauthenticated") {
        clearSyncRetryTimer();
        lastSyncedUserIdRef.current = null;
        setSyncState("idle");
        setSyncError(null);
        setProfileModalOpen(false);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [
    authStorageReady,
    clearSyncRetryTimer,
    isAdminRoute,
    pathname,
    runSync,
    status,
    user?.id,
    user?.profile?.firstName,
    user?.profileCompleted,
  ]);

  // Revalidate NextAuth session upon reconnecting so offline-preserved sessions flush pending sync
  // or clear stale owner storage if the server session expired while offline.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    async function handleBackOnline() {
      try {
        const nextSession = await update();
        if (cancelled) return;
        if (!nextSession?.user?.id && navigator.onLine !== false) {
          setOfflinePreservedOwnerId(null);
          setReconcileNonce((prev) => prev + 1);
        }
      } catch {
        // Ignore transient session refresh errors during reconnect
      }
    }
    window.addEventListener("online", handleBackOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", handleBackOnline);
      clearSyncRetryTimer();
    };
  }, [clearSyncRetryTimer, update]);

  // Multi-tab sign-out / account-switch detection via storage events on RESULTS_OWNER_KEY
  useEffect(() => {
    if (typeof window === "undefined") return;

    function handleOwnerStorageChange(e: StorageEvent) {
      if (e.key !== RESULTS_OWNER_KEY && e.key !== null) return;
      const prevUserId = previousUserIdRef.current;
      const newOwner = getResultsOwner();

      if (prevUserId && newOwner !== prevUserId) {
        clearUserScopedStorageOnSignOut(prevUserId, { forceClearExamStorage: true });
        void clearOfflineOutboxForUser(prevUserId);
        previousUserIdRef.current = null;
        lastSyncedUserIdRef.current = null;
        setSyncState("idle");
        setProfileModalOpen(false);
        void update();
      }
    }

    window.addEventListener("storage", handleOwnerStorageChange);
    return () => window.removeEventListener("storage", handleOwnerStorageChange);
  }, [update]);

  // Retry pending sync on reconnect, tab visibility, or progress updates (only when profile completed)
  useEffect(() => {
    if (status !== "authenticated" || !user?.id || !user.profileCompleted) return;
    const userId = user.id;

    function maybeRetryPendingSync() {
      const pending = readPendingSyncState(userId);
      const hasPending =
        Object.keys(pending.results).length > 0 ||
        Object.keys(pending.resets).length > 0 ||
        Boolean(pending.hasPendingGuestMigration);
      if (hasPending || getResultsOwner() === "guest") {
        void runSync(userId);
      }
    }

    function handleOnline() {
      maybeRetryPendingSync();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        maybeRetryPendingSync();
      }
    }

    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener(PROGRESS_UPDATED_EVENT, maybeRetryPendingSync);

    return () => {
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener(PROGRESS_UPDATED_EVENT, maybeRetryPendingSync);
    };
  }, [runSync, status, user?.id, user?.profileCompleted]);

  const finalizeSignOutCleanup = useCallback(
    async (activeUserId: string | undefined) => {
      if (activeUserId) {
        clearUserScopedStorageOnSignOut(activeUserId, {
          forceClearExamStorage: true,
        });
        await clearOfflineOutboxForUser(activeUserId);
      } else {
        clearUserScopedStorageOnSignOut(undefined, { forceClearExamStorage: true });
        await clearOfflineOutboxForUser(undefined);
      }
      previousUserIdRef.current = null;
      lastSyncedUserIdRef.current = null;
      setProfileModalOpen(false);
      setPendingSignOutConfirm({ open: false, pendingCount: 0, reason: "" });
      try {
        await signOut({ redirectTo: "/" });
      } catch {
        setAuthActionError(
          "خروج از نشست حساب با خطا مواجه شد. لطفاً صفحه را بازآوری کرده و دوباره تلاش کنید."
        );
      }
    },
    []
  );

  const signInWithGoogle = useCallback(
    async (callbackUrl?: string) => {
      setAuthActionError(null);
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setAuthActionError(
          "اتصال اینترنت برقرار نیست. برای ورود با گوگل ابتدا به اینترنت متصل شوید."
        );
        return;
      }

      const targetUrl =
        callbackUrl || (typeof window !== "undefined" ? window.location.href : "/");
      // Safely terminate any existing session before switching Google accounts.
      if (user?.id) {
        if (user.profileCompleted) {
          const pending = readPendingSyncState(user.id);
          const pendingCount =
            Object.keys(pending.results).length + Object.keys(pending.resets).length;
          if (pendingCount > 0) {
            const outcome = await syncAccountProgress(user.id);
            if (!outcome.ok) {
              setSyncState("error");
              setSyncError(outcome.error);
              setSyncNeedsReauth(outcome.status === 401);
              setAuthActionError(
                "پیش از تغییر حساب، همگام‌سازی داده‌های ذخیره‌شده با سرور ناموفق بود. برای جلوگیری از حذف پیشرفت، ابتدا همگام‌سازی را کامل کنید."
              );
              return;
            }
          }
        }
        clearUserScopedStorageOnSignOut(user.id, { forceClearExamStorage: true });
        await clearOfflineOutboxForUser(user.id);
        previousUserIdRef.current = null;
        lastSyncedUserIdRef.current = null;
        try {
          await signOut({ redirect: false });
        } catch {
          setAuthActionError("پاک‌سازی نشست قبلی ناموفق بود. لطفاً دوباره تلاش کنید.");
          return;
        }
      }
      try {
        await signIn("google", { redirectTo: targetUrl });
      } catch {
        setAuthActionError(
          "انتقال به صفحه ورود گوگل ناموفق بود. لطفاً اتصال اینترنت را بررسی کرده و دوباره تلاش کنید."
        );
      }
    },
    [user]
  );

  const signOutStudent = useCallback(async () => {
    setAuthActionError(null);
    const activeUserId = user?.id;
    if (activeUserId && user?.profileCompleted) {
      const pending = readPendingSyncState(activeUserId);
      const pendingCount =
        Object.keys(pending.results).length + Object.keys(pending.resets).length;
      if (pendingCount > 0) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          setPendingSignOutConfirm({
            open: true,
            pendingCount,
            reason:
              "اتصال اینترنت برقرار نیست و تغییرات شما هنوز به سرور ارسال نشده‌اند.",
          });
          return;
        }
        const outcome = await syncAccountProgress(activeUserId);
        if (!outcome.ok) {
          setSyncState("error");
          setSyncError(outcome.error);
          setSyncNeedsReauth(outcome.status === 401);
          setPendingSignOutConfirm({
            open: true,
            pendingCount,
            reason: outcome.error,
          });
          return;
        }
      }
    }
    await finalizeSignOutCleanup(activeUserId);
  }, [finalizeSignOutCleanup, user?.id, user?.profileCompleted]);

  const handleRetrySyncBeforeSignOut = useCallback(async () => {
    const activeUserId = user?.id;
    if (!activeUserId) {
      setPendingSignOutConfirm({ open: false, pendingCount: 0, reason: "" });
      return;
    }
    setSignOutConfirmLoading(true);
    try {
      const outcome = await syncAccountProgress(activeUserId);
      if (outcome.ok) {
        setSyncState("synced");
        setLastSyncedAt(outcome.syncedAt);
        setSyncError(null);
        setSyncNeedsReauth(false);
        await finalizeSignOutCleanup(activeUserId);
      } else {
        setSyncState("error");
        setSyncError(outcome.error);
        setSyncNeedsReauth(outcome.status === 401);
        setPendingSignOutConfirm((prev) => ({
          ...prev,
          reason: outcome.error,
        }));
      }
    } finally {
      setSignOutConfirmLoading(false);
    }
  }, [finalizeSignOutCleanup, user?.id]);

  const refreshSession = useCallback(async () => {
    try {
      await update();
    } catch {
      setAuthActionError("به‌روزرسانی اطلاعات نشست با خطا مواجه شد.");
    }
  }, [update]);

  const handleProfileSaved = useCallback(
    async (profile: StudentProfile) => {
      setStoredFirstName(profile.firstName);
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(NAME_UPDATED_EVENT, { detail: profile.firstName })
        );
      }
      setProfileModalOpen(false);
      await update();
    },
    [update]
  );

  const effectiveStorageOwnerId = user?.id ?? offlinePreservedOwnerId;

  const contextValue = useMemo<StudentAccountContextValue>(
    () => ({
      user,
      effectiveStorageOwnerId,
      status,
      authStorageReady,
      syncState,
      lastSyncedAt,
      syncError,
      syncNeedsReauth,
      authActionError,
      clearAuthActionError,
      openProfileModal: () => setProfileModalOpen(true),
      syncNow,
      signInWithGoogle,
      signOutStudent,
      refreshSession,
    }),
    [
      authActionError,
      authStorageReady,
      clearAuthActionError,
      effectiveStorageOwnerId,
      lastSyncedAt,
      refreshSession,
      signInWithGoogle,
      signOutStudent,
      status,
      syncError,
      syncNeedsReauth,
      syncNow,
      syncState,
      user,
    ]
  );

  return (
    <StudentAccountContext.Provider value={contextValue}>
      {children}
      {user && !isAdminRoute && (
        <StudentProfileModal
          open={profileModalOpen}
          user={user}
          requireCompletion={!user.profileCompleted}
          onClose={() => setProfileModalOpen(false)}
          onSaved={handleProfileSaved}
          onSignOut={signOutStudent}
        />
      )}
      <ConfirmModal
        open={pendingSignOutConfirm.open}
        onClose={() => {
          if (!signOutConfirmLoading) {
            setPendingSignOutConfirm({ open: false, pendingCount: 0, reason: "" });
          }
        }}
        onConfirm={async () => {
          setSignOutConfirmLoading(true);
          try {
            await finalizeSignOutCleanup(user?.id);
          } finally {
            setSignOutConfirmLoading(false);
          }
        }}
        loading={signOutConfirmLoading}
        destructive={true}
        title="خروج با تغییرات همگام‌نشده"
        confirmLabel="خروج و حذف داده‌های همگام‌نشده"
        cancelLabel="ماندن در حساب"
        description={
          <div className="space-y-3 text-right">
            <p className="text-slate-700 leading-relaxed">
              تعداد <strong>{pendingSignOutConfirm.pendingCount.toLocaleString("fa-IR")}</strong> مورد تغییر محلی هنوز روی سرور ذخیره نشده است و در صورت خروج بدون همگام‌سازی از این دستگاه پاک خواهد شد.
            </p>
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {pendingSignOutConfirm.reason}
            </p>
            <button
              type="button"
              disabled={signOutConfirmLoading}
              onClick={() => void handleRetrySyncBeforeSignOut()}
              className="inline-flex items-center justify-center rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#1E40AF] hover:bg-blue-100 disabled:opacity-50"
            >
              تلاش مجدد برای همگام‌سازی و سپس خروج
            </button>
          </div>
        }
      />
    </StudentAccountContext.Provider>
  );
}

export function StudentAuthProvider({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider
      basePath="/api/auth"
      refetchOnWindowFocus={true}
      refetchWhenOffline={false}
    >
      <StudentSyncController>{children}</StudentSyncController>
    </SessionProvider>
  );
}
