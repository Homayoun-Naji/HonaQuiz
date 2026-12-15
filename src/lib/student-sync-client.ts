import type { CompletedPackageResult } from "@/types/quiz";
import type { StudentSyncResponse } from "@/types/student";
import {
  clearPendingSyncItems,
  enqueuePendingPackageReset,
  enqueuePendingSyncResult,
  getOrCreateVisitorToken,
  prepareStorageForAuthenticatedUser,
  readPendingSyncState,
  replaceSyncedResultsMap,
  sanitizeResultForSync,
} from "./storage";

const inFlightSyncByUser = new Map<string, Promise<SyncAttemptOutcome>>();

export type SyncAttemptOutcome =
  | {
      ok: true;
      resultsMap: Record<string, CompletedPackageResult>;
      syncedAt: string;
    }
  | {
      ok: false;
      error: string;
    };

async function executeSyncForUser(userId: string): Promise<SyncAttemptOutcome> {
  prepareStorageForAuthenticatedUser(userId);

  const pending = readPendingSyncState(userId);
  const syncedResetPackages: string[] = [];

  for (const [pkgId, resetAt] of Object.entries(pending.resets)) {
    const resetRes = await fetch("/api/student/progress/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packageId: pkgId, resetAt }),
    });
    if (!resetRes.ok) {
      return { ok: false, error: "همگام‌سازی بازنشانی بسته با خطا مواجه شد." };
    }
    syncedResetPackages.push(pkgId);
  }

  if (syncedResetPackages.length > 0) {
    clearPendingSyncItems(userId, [], syncedResetPackages);
  }

  const latestPending = readPendingSyncState(userId);
  const isGuestMigration = Boolean(latestPending.hasPendingGuestMigration);
  const pendingEntries = Object.entries(latestPending.results);
  const pendingKeys = pendingEntries.map(([key]) => key);
  const combinedResults = pendingEntries.map(([, item]) =>
    sanitizeResultForSync(item)
  );

  const visitorToken = isGuestMigration ? getOrCreateVisitorToken() : "";

  const res = await fetch("/api/student/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      results: combinedResults,
      ...(visitorToken ? { visitorToken } : {}),
      migrateGuest: isGuestMigration,
    }),
  });

  const data = (await res.json().catch(() => null)) as
    | StudentSyncResponse
    | { ok?: false; error?: string }
    | null;

  if (!res.ok || !data || !data.ok) {
    return {
      ok: false,
      error:
        data && "error" in data && data.error
          ? data.error
          : "همگام‌سازی با سرور با خطا مواجه شد.",
    };
  }

  if (pendingKeys.length > 0 || isGuestMigration) {
    clearPendingSyncItems(userId, pendingKeys, [], isGuestMigration);
  }

  // Re-apply any newly completed local items that arrived while sync was in-flight.
  const postSyncPending = readPendingSyncState(userId);
  const mergedDisplayMap: Record<string, CompletedPackageResult> = {
    ...data.resultsMap,
  };
  for (const item of Object.values(postSyncPending.results)) {
    mergedDisplayMap[item.packageId] = item;
  }

  replaceSyncedResultsMap(userId, mergedDisplayMap);

  return {
    ok: true,
    resultsMap: mergedDisplayMap,
    syncedAt: data.syncedAt,
  };
}

export async function syncAccountProgress(userId: string): Promise<SyncAttemptOutcome> {
  if (!userId || typeof window === "undefined") {
    return { ok: false, error: "شناسه کاربری معتبر نیست." };
  }

  const existingPromise = inFlightSyncByUser.get(userId);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = executeSyncForUser(userId)
    .catch(() => ({
      ok: false as const,
      error: "خطا در برقراری ارتباط با سرور برای همگام‌سازی.",
    }))
    .finally(() => {
      inFlightSyncByUser.delete(userId);
    });

  inFlightSyncByUser.set(userId, promise);
  const outcome = await promise;

  // If additional pending mutations arrived during the request, flush once more.
  if (outcome.ok) {
    const remaining = readPendingSyncState(userId);
    if (
      Object.keys(remaining.results).length > 0 ||
      Object.keys(remaining.resets).length > 0
    ) {
      return syncAccountProgress(userId);
    }
  }

  return outcome;
}

export async function pushCompletedResultToCloud(
  userId: string,
  result: CompletedPackageResult
): Promise<SyncAttemptOutcome> {
  enqueuePendingSyncResult(userId, result);
  return syncAccountProgress(userId);
}

export async function pushPackageResetToCloud(
  userId: string,
  packageId: string
): Promise<SyncAttemptOutcome> {
  enqueuePendingPackageReset(userId, packageId);
  return syncAccountProgress(userId);
}
