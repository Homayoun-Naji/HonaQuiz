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
import { computeOutboxBackoffMs } from "@/lib/offline-package-helpers";
import { StudentProfileModal } from "@/components/StudentProfileModal";

export type CloudSyncState = "idle" | "syncing" | "synced" | "error";

interface StudentAccountContextValue {
  user: StudentSessionUser | null;
  effectiveStorageOwnerId: string | null;
  status: "loading" | "authenticated" | "unauthenticated";
  authStorageReady: boolean;
  syncState: CloudSyncState;
  lastSyncedAt: string | null;
  syncError: string | null;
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
  const [syncState, setSyncState] = useState<CloudSyncState>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const lastSyncedUserIdRef = useRef<string | null>(null);
  const previousUserIdRef = useRef<string | null>(null);
  const syncRetryCountRef = useRef<number>(0);
  const syncRetryTimerRef = useRef<number | null>(null);

  const clearSyncRetryTimer = useCallback(() => {
    if (typeof window !== "undefined" && syncRetryTimerRef.current !== null) {
      window.clearTimeout(syncRetryTimerRef.current);
      syncRetryTimerRef.current = null;
    }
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
      } else {
        setSyncState("error");
        setSyncError(outcome.error);
        const delayMs = computeOutboxBackoffMs(syncRetryCountRef.current);
        syncRetryCountRef.current += 1;
        if (typeof window !== "undefined" && navigator.onLine) {
          syncRetryTimerRef.current = window.setTimeout(() => {
            syncRetryTimerRef.current = null;
            void runSync(userId);
          }, delayMs);
        }
      }
    },
    [clearSyncRetryTimer]
  );

  const syncNow = useCallback(async () => {
    if (!user?.id || !user.profileCompleted) return;
    await runSync(user.id);
  }, [runSync, user?.id, user?.profileCompleted]);

  // Reconcile localStorage/sessionStorage ownership synchronously before child effects hydrate quiz state
  useIsomorphicLayoutEffect(() => {
    if (status === "loading") {
      setAuthStorageReady(false);
      return;
    }

    if (status === "authenticated" && user?.id) {
      setOfflinePreservedOwnerId(null);
      const prevUserId = previousUserIdRef.current;
      if (prevUserId && prevUserId !== user.id) {
        clearUserScopedStorageOnSignOut(prevUserId, { forceClearExamStorage: true });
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
    }
    previousUserIdRef.current = null;
    setAuthStorageReady(true);
  }, [status, user?.id, user?.profileCompleted]);

  // Trigger profile modal, name sync, and cloud sync ONLY after profileCompleted === true
  useEffect(() => {
    if (status === "loading" || !authStorageReady) return;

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
  useEffect(() => {
    if (typeof window === "undefined") return;
    function handleBackOnline() {
      void update();
    }
    window.addEventListener("online", handleBackOnline);
    return () => {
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

  const signInWithGoogle = useCallback(
    async (callbackUrl?: string) => {
      const targetUrl =
        callbackUrl || (typeof window !== "undefined" ? window.location.href : "/");
      // Safely terminate any existing session before switching Google accounts.
      if (user?.id) {
        if (user.profileCompleted) {
          const pending = readPendingSyncState(user.id);
          if (
            Object.keys(pending.results).length > 0 ||
            Object.keys(pending.resets).length > 0
          ) {
            await syncAccountProgress(user.id).catch(() => null);
          }
        }
        clearUserScopedStorageOnSignOut(user.id, { forceClearExamStorage: true });
        previousUserIdRef.current = null;
        lastSyncedUserIdRef.current = null;
        await signOut({ redirect: false });
      }
      await signIn("google", { redirectTo: targetUrl });
    },
    [user?.id, user?.profileCompleted]
  );

  const signOutStudent = useCallback(async () => {
    const activeUserId = user?.id;
    if (activeUserId) {
      if (user?.profileCompleted) {
        const pending = readPendingSyncState(activeUserId);
        if (
          Object.keys(pending.results).length > 0 ||
          Object.keys(pending.resets).length > 0
        ) {
          await syncAccountProgress(activeUserId).catch(() => null);
        }
      }
      clearUserScopedStorageOnSignOut(activeUserId, {
        forceClearExamStorage: true,
      });
    } else {
      clearUserScopedStorageOnSignOut(undefined, { forceClearExamStorage: true });
    }
    previousUserIdRef.current = null;
    lastSyncedUserIdRef.current = null;
    setProfileModalOpen(false);
    await signOut({ redirectTo: "/" });
  }, [user?.id, user?.profileCompleted]);

  const refreshSession = useCallback(async () => {
    await update();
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
      openProfileModal: () => setProfileModalOpen(true),
      syncNow,
      signInWithGoogle,
      signOutStudent,
      refreshSession,
    }),
    [
      authStorageReady,
      effectiveStorageOwnerId,
      lastSyncedAt,
      refreshSession,
      signInWithGoogle,
      signOutStudent,
      status,
      syncError,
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
    </StudentAccountContext.Provider>
  );
}

export function StudentAuthProvider({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider refetchOnWindowFocus={true}>
      <StudentSyncController>{children}</StudentSyncController>
    </SessionProvider>
  );
}
