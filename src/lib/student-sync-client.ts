import type { CompletedPackageResult } from "@/types/quiz";
import type { StudentSyncResponse } from "@/types/student";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
} from "./client-api.ts";
import {
  applyPendingSyncOverlay,
  clearPendingSyncItems,
  enqueuePendingPackageReset,
  enqueuePendingSyncResult,
  getOrCreateVisitorToken,
  prepareStorageForAuthenticatedUser,
  readPendingSyncState,
  replaceSyncedResultsMap,
  sanitizeResultForSync,
} from "./storage.ts";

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
      status?: number;
      code?: string;
      retryable: boolean;
    };

async function executeSyncForUser(userId: string): Promise<SyncAttemptOutcome> {
  prepareStorageForAuthenticatedUser(userId, true);

  const pending = readPendingSyncState(userId);
  const syncedResetPackages: string[] = [];

  for (const [pkgId, resetAt] of Object.entries(pending.resets)) {
    const resetRes = await fetchWithTimeout("/api/student/progress/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packageId: pkgId, resetAt }),
      timeoutMs: 15_000,
    });
    if (!resetRes.ok) {
      const parsedResetErr = await parseApiErrorResponse(
        resetRes,
        "همگام‌سازی بازنشانی بسته با خطا مواجه شد."
      );
      return {
        ok: false,
        error:
          resetRes.status === 401
            ? "نشست ورود شما منقضی شده است. تغییرات محلی شما حفظ شده‌اند؛ برای همگام‌سازی دوباره با گوگل وارد شوید."
            : parsedResetErr.message,
        status: resetRes.status,
        code: parsedResetErr.code,
        retryable: parsedResetErr.retryable,
      };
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

  const res = await fetchWithTimeout("/api/student/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      results: combinedResults,
      ...(visitorToken ? { visitorToken } : {}),
      migrateGuest: isGuestMigration,
    }),
    timeoutMs: 20_000,
  });

  if (!res.ok) {
    const parsedErr = await parseApiErrorResponse(
      res,
      "همگام‌سازی با سرور با خطا مواجه شد."
    );
    return {
      ok: false,
      error:
        res.status === 401
          ? "نشست ورود شما منقضی شده است. پیشرفت محلی شما در این مرورگر محفوظ است؛ برای همگام‌سازی دوباره با گوگل وارد شوید."
          : parsedErr.message,
      status: res.status,
      code: parsedErr.code,
      retryable: parsedErr.retryable,
    };
  }

  const data = (await res.json().catch(() => null)) as
    | StudentSyncResponse
    | { ok?: false; error?: string }
    | null;

  if (!data || !data.ok) {
    return {
      ok: false,
      error:
        data && "error" in data && data.error
          ? data.error
          : "پاسخ دریافتی از سرور همگام‌سازی نامعتبر است.",
      status: res.status,
      retryable: true,
    };
  }

  if (pendingKeys.length > 0 || isGuestMigration) {
    clearPendingSyncItems(userId, pendingKeys, [], isGuestMigration);
  }

  // Re-apply any newly completed local items OR newer local resets that arrived while sync was in-flight.
  const mergedDisplayMap = applyPendingSyncOverlay(userId, data.resultsMap);

  replaceSyncedResultsMap(userId, mergedDisplayMap);

  return {
    ok: true,
    resultsMap: mergedDisplayMap,
    syncedAt: data.syncedAt,
  };
}

export async function syncAccountProgress(userId: string): Promise<SyncAttemptOutcome> {
  if (!userId || typeof window === "undefined") {
    return { ok: false, error: "شناسه کاربری معتبر نیست.", retryable: false };
  }

  const existingPromise = inFlightSyncByUser.get(userId);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = executeSyncForUser(userId)
    .catch((err) => {
      const described = describeClientFetchException(
        err,
        "خطا در برقراری ارتباط با سرور برای همگام‌سازی. اطلاعات شما به‌صورت محلی ذخیره شده است."
      );
      return {
        ok: false as const,
        error: described.message,
        retryable: described.retryable,
      };
    })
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
