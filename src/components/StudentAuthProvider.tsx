"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
  clearUserScopedStorageOnSignOut,
  getResultsOwner,
  prepareStorageForAuthenticatedUser,
  readPendingSyncState,
  setStoredFirstName,
} from "@/lib/storage";
import { syncAccountProgress } from "@/lib/student-sync-client";
import { StudentProfileModal } from "@/components/StudentProfileModal";

export type CloudSyncState = "idle" | "syncing" | "synced" | "error";

interface StudentAccountContextValue {
  user: StudentSessionUser | null;
  status: "loading" | "authenticated" | "unauthenticated";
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
      status: "unauthenticated",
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

function StudentSyncController({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdminRoute = pathname?.startsWith("/admin") ?? false;
  const { data: session, status, update } = useSession();

  const user: StudentSessionUser | null =
    status === "authenticated" && session?.user?.id ? session.user : null;

  const [syncState, setSyncState] = useState<CloudSyncState>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const lastSyncedUserIdRef = useRef<string | null>(null);
  const previousUserIdRef = useRef<string | null>(null);

  const runSync = useCallback(async (userId: string) => {
    setSyncState("syncing");
    setSyncError(null);
    const outcome = await syncAccountProgress(userId);
    if (outcome.ok) {
      setSyncState("synced");
      setLastSyncedAt(outcome.syncedAt);
      setSyncError(null);
    } else {
      setSyncState("error");
      setSyncError(outcome.error);
    }
  }, []);

  const syncNow = useCallback(async () => {
    if (!user?.id) return;
    await runSync(user.id);
  }, [runSync, user?.id]);

  // Synchronize auth state changes, guest migration, and shared-browser cleanup
  useEffect(() => {
    if (status === "loading") return;

    if (status === "authenticated" && user?.id) {
      prepareStorageForAuthenticatedUser(user.id);
      previousUserIdRef.current = user.id;

      if (user.profile?.firstName) {
        setStoredFirstName(user.profile.firstName);
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(NAME_UPDATED_EVENT, { detail: user.profile.firstName })
          );
        }
      }

      if (lastSyncedUserIdRef.current !== user.id) {
        lastSyncedUserIdRef.current = user.id;
        void runSync(user.id);
      }

      if (!isAdminRoute && !user.profileCompleted && pathname !== "/profile") {
        setProfileModalOpen(true);
      } else if (user.profileCompleted) {
        setProfileModalOpen(false);
      }
      return;
    }

    if (status === "unauthenticated") {
      lastSyncedUserIdRef.current = null;
      setSyncState("idle");
      setSyncError(null);
      setProfileModalOpen(false);

      if (previousUserIdRef.current || getResultsOwner() !== "guest") {
        clearUserScopedStorageOnSignOut(previousUserIdRef.current ?? undefined);
      }
      previousUserIdRef.current = null;
    }
  }, [isAdminRoute, pathname, runSync, status, user]);

  // Retry pending sync on reconnect, tab visibility, or progress updates
  useEffect(() => {
    if (status !== "authenticated" || !user?.id) return;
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
  }, [runSync, status, user?.id]);

  const signInWithGoogle = useCallback(async (callbackUrl?: string) => {
    await signIn("google", {
      redirectTo: callbackUrl || (typeof window !== "undefined" ? window.location.href : "/"),
    });
  }, []);

  const signOutStudent = useCallback(async () => {
    const activeUserId = user?.id;
    if (activeUserId) {
      const pending = readPendingSyncState(activeUserId);
      if (
        Object.keys(pending.results).length > 0 ||
        Object.keys(pending.resets).length > 0
      ) {
        await syncAccountProgress(activeUserId).catch(() => null);
      }
      clearUserScopedStorageOnSignOut(activeUserId);
    } else {
      clearUserScopedStorageOnSignOut();
    }
    setProfileModalOpen(false);
    await signOut({ redirectTo: "/" });
  }, [user?.id]);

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

  const contextValue = useMemo<StudentAccountContextValue>(
    () => ({
      user,
      status,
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
