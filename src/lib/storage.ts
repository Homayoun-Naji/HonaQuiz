import type {
  ActiveExamSession,
  CompletedPackageResult,
  QuizMode,
  SessionExamReview,
} from "@/types/quiz";
import { calculateModePercentage } from "./scoring.ts";

export const NAME_KEY = "honaquiz_first_name";
export const RESULTS_KEY = "honaquiz_completed_results";
export const RESULTS_OWNER_KEY = "honaquiz_results_owner";
export const PENDING_SYNC_KEY = "honaquiz_pending_sync_v1";
export const VISITOR_TOKEN_KEY = "honaquiz_visitor_token";
export const ACTIVE_EXAM_PREFIX = "honaquiz_active_exam_";
export const EXAM_REVIEW_PREFIX = "honaquiz_exam_review_";
export const FINALIZED_ATTEMPTS_KEY = "honaquiz_finalized_attempts";
export const EXAM_SUBMIT_LOCK_PREFIX = "honaquiz_exam_submit_lock_";

export const PROGRESS_UPDATED_EVENT = "honaquiz-progress-updated";
export const NAME_UPDATED_EVENT = "honaquiz-name-updated";
export const STORAGE_WARNING_EVENT = "honaquiz-storage-warning";

export interface StorageWarningDetail {
  operation: string;
  reason: "quota_exceeded" | "restricted" | "unavailable";
  message: string;
}

const MAX_FINALIZED_ATTEMPTS_HISTORY = 100;
const SUBMIT_LOCK_TTL_MS = 5000;

function dispatchBrowserEvent(name: string, detail?: unknown): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
    return;
  }
  try {
    if (typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent(name, { detail }));
    }
  } catch {
    // Ignore environments without CustomEvent
  }
}

function classifyStorageFailure(err: unknown): {
  reason: StorageWarningDetail["reason"];
  message: string;
} {
  const domErr = err as { name?: string; message?: string } | null;
  const name = domErr?.name ?? "";
  if (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    /quota/i.test(domErr?.message ?? "")
  ) {
    return {
      reason: "quota_exceeded",
      message:
        "فضای ذخیره‌سازی مرورگر پر شده است و ممکن است آخرین تغییرات به‌صورت محلی ذخیره نشوند. لطفاً بخشی از داده‌های غیرضروری مرورگر را پاک کنید.",
    };
  }
  if (name === "SecurityError" || name === "InvalidStateError") {
    return {
      reason: "restricted",
      message:
        "حافظه مرورگر در حالت خصوصی (Private/Incognito) یا با تنظیمات فعلی مسدود است؛ پیشرفت شما ممکن است پس از بستن صفحه ذخیره نماند.",
    };
  }
  return {
    reason: "unavailable",
    message:
      "امکان ذخیره‌سازی محلی در مرورگر وجود ندارد؛ پیشرفت شما ممکن است پس از بستن صفحه حفظ نشود.",
  };
}

function trySetStorageItem(
  storage: Storage | undefined,
  key: string,
  value: string,
  operation: string
): boolean {
  if (!storage) {
    dispatchBrowserEvent(STORAGE_WARNING_EVENT, {
      operation,
      reason: "unavailable",
      message:
        "حافظه مرورگر در دسترس نیست؛ پیشرفت شما ممکن است پس از بستن صفحه حفظ نشود.",
    } satisfies StorageWarningDetail);
    return false;
  }
  try {
    storage.setItem(key, value);
    return true;
  } catch (err) {
    const classified = classifyStorageFailure(err);
    dispatchBrowserEvent(STORAGE_WARNING_EVENT, {
      operation,
      reason: classified.reason,
      message: classified.message,
    } satisfies StorageWarningDetail);
    return false;
  }
}

export function getActiveExamStorageKey(packageId: string): string {
  return `${ACTIVE_EXAM_PREFIX}${packageId}`;
}

export function getExamReviewStorageKey(packageId: string): string {
  return `${EXAM_REVIEW_PREFIX}${packageId}`;
}

function getExamSubmitLockKey(packageId: string): string {
  return `${EXAM_SUBMIT_LOCK_PREFIX}${packageId}`;
}

export function getStoredFirstName(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(NAME_KEY);
    return val && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setStoredFirstName(name: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(NAME_KEY, name.trim());
  } catch {
    // Ignore storage quota or private mode errors gracefully
  }
}

export function getOrCreateVisitorToken(): string {
  if (typeof window === "undefined") return "";
  try {
    let token = window.localStorage.getItem(VISITOR_TOKEN_KEY);
    if (!token) {
      token =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.localStorage.setItem(VISITOR_TOKEN_KEY, token);
    }
    return token;
  } catch {
    return "";
  }
}

function sanitizeCompletedAnswers(
  raw: unknown
): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const clean: Record<string, number> = {};
  for (const [qId, optIdx] of Object.entries(raw as Record<string, unknown>)) {
    if (
      typeof optIdx === "number" &&
      Number.isInteger(optIdx) &&
      optIdx >= 0 &&
      optIdx <= 3
    ) {
      clean[qId] = optIdx;
    }
  }
  return clean;
}

export function getCompletedResultsMap(): Record<string, CompletedPackageResult> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(RESULTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, CompletedPackageResult> = {};
    for (const [pkgId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        entry &&
        typeof entry === "object" &&
        Number.isFinite((entry as CompletedPackageResult).correctCount) &&
        Number.isFinite((entry as CompletedPackageResult).incorrectCount) &&
        Number.isFinite((entry as CompletedPackageResult).unansweredCount) &&
        Number.isFinite((entry as CompletedPackageResult).percentage)
      ) {
        const candidate = entry as CompletedPackageResult;
        const mode: QuizMode | undefined =
          candidate.mode === "exam" || candidate.mode === "practice"
            ? candidate.mode
            : undefined;
        const attemptId =
          typeof candidate.attemptId === "string" && candidate.attemptId.trim().length > 0
            ? candidate.attemptId.trim()
            : undefined;
        // Never restore permanent answer maps for Exam Mode even if legacy data contained them.
        const answers =
          mode === "exam" ? undefined : sanitizeCompletedAnswers(candidate.answers);

        clean[pkgId] = {
          packageId: candidate.packageId || pkgId,
          ...(attemptId ? { attemptId } : {}),
          ...(mode ? { mode } : {}),
          correctCount: candidate.correctCount,
          incorrectCount: candidate.incorrectCount,
          unansweredCount: candidate.unansweredCount,
          percentage: candidate.percentage,
          ...(typeof candidate.weightedPercentage === "number" &&
          Number.isFinite(candidate.weightedPercentage)
            ? { weightedPercentage: candidate.weightedPercentage }
            : {}),
          completedAt: candidate.completedAt,
          ...(Number.isFinite(candidate.durationSeconds)
            ? { durationSeconds: candidate.durationSeconds }
            : {}),
          ...(Number.isFinite(candidate.elapsedSeconds)
            ? { elapsedSeconds: candidate.elapsedSeconds }
            : {}),
          ...(typeof candidate.timedOut === "boolean"
            ? { timedOut: candidate.timedOut }
            : {}),
          ...(answers ? { answers } : {}),
        };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function getCompletedResult(packageId: string): CompletedPackageResult | null {
  const map = getCompletedResultsMap();
  return map[packageId] ?? null;
}

export function saveCompletedResult(result: CompletedPackageResult): boolean {
  if (typeof window === "undefined") return false;
  try {
    const map = getCompletedResultsMap();
    // Exam Mode detailed answers must never be stored in persistent localStorage.
    const answers =
      result.mode === "exam" ? undefined : sanitizeCompletedAnswers(result.answers);
    const attemptId =
      typeof result.attemptId === "string" && result.attemptId.trim().length > 0
        ? result.attemptId.trim()
        : undefined;

    map[result.packageId] = {
      packageId: result.packageId,
      ...(attemptId ? { attemptId } : {}),
      ...(result.mode ? { mode: result.mode } : {}),
      correctCount: result.correctCount,
      incorrectCount: result.incorrectCount,
      unansweredCount: result.unansweredCount,
      percentage: result.percentage,
      ...(typeof result.weightedPercentage === "number" &&
      Number.isFinite(result.weightedPercentage)
        ? { weightedPercentage: result.weightedPercentage }
        : {}),
      completedAt: result.completedAt,
      ...(typeof result.durationSeconds === "number"
        ? { durationSeconds: result.durationSeconds }
        : {}),
      ...(typeof result.elapsedSeconds === "number"
        ? { elapsedSeconds: result.elapsedSeconds }
        : {}),
      ...(typeof result.timedOut === "boolean" ? { timedOut: result.timedOut } : {}),
      ...(answers ? { answers } : {}),
    };
    const saved = trySetStorageItem(
      window.localStorage,
      RESULTS_KEY,
      JSON.stringify(map),
      "save_completed_result"
    );
    if (saved) {
      dispatchBrowserEvent(PROGRESS_UPDATED_EVENT, { packageId: result.packageId });
    }
    return saved;
  } catch {
    return false;
  }
}

export function clearCompletedResult(packageId: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = getCompletedResultsMap();
    delete map[packageId];
    window.localStorage.setItem(RESULTS_KEY, JSON.stringify(map));
    dispatchBrowserEvent(PROGRESS_UPDATED_EVENT, { packageId });
  } catch {
    // Graceful fallback
  }
}

export function getResultsOwner(): string {
  if (typeof window === "undefined") return "guest";
  try {
    const val = window.localStorage.getItem(RESULTS_OWNER_KEY);
    return val && val.trim().length > 0 ? val.trim() : "guest";
  } catch {
    return "guest";
  }
}

export function setResultsOwner(owner: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RESULTS_OWNER_KEY, owner);
  } catch {
    // Graceful fallback
  }
}

export function sanitizeResultForSync(
  result: CompletedPackageResult
): CompletedPackageResult {
  // Exam Mode per-question answers must never be uploaded or synced.
  const answers =
    result.mode === "exam" ? undefined : sanitizeCompletedAnswers(result.answers);
  const attemptId =
    typeof result.attemptId === "string" && result.attemptId.trim().length > 0
      ? result.attemptId.trim()
      : undefined;

  return {
    packageId: result.packageId,
    ...(attemptId ? { attemptId } : {}),
    ...(result.mode ? { mode: result.mode } : {}),
    correctCount: result.correctCount,
    incorrectCount: result.incorrectCount,
    unansweredCount: result.unansweredCount,
    percentage: result.percentage,
    ...(typeof result.weightedPercentage === "number" &&
    Number.isFinite(result.weightedPercentage)
      ? { weightedPercentage: result.weightedPercentage }
      : {}),
    completedAt: result.completedAt,
    ...(typeof result.durationSeconds === "number"
      ? { durationSeconds: result.durationSeconds }
      : {}),
    ...(typeof result.elapsedSeconds === "number"
      ? { elapsedSeconds: result.elapsedSeconds }
      : {}),
    ...(typeof result.timedOut === "boolean" ? { timedOut: result.timedOut } : {}),
    ...(answers ? { answers } : {}),
  };
}

export function replaceSyncedResultsMap(
  userId: string,
  map: Record<string, CompletedPackageResult>
): void {
  if (typeof window === "undefined") return;
  try {
    const clean: Record<string, CompletedPackageResult> = {};
    for (const [pkgId, entry] of Object.entries(map)) {
      if (entry && typeof entry === "object") {
        clean[pkgId] = sanitizeResultForSync({
          ...entry,
          packageId: entry.packageId || pkgId,
        });
      }
    }
    window.localStorage.setItem(RESULTS_KEY, JSON.stringify(clean));
    window.localStorage.setItem(RESULTS_OWNER_KEY, userId);
    dispatchBrowserEvent(PROGRESS_UPDATED_EVENT, { synced: true });
  } catch {
    // Graceful fallback
  }
}

export interface PendingSyncState {
  userId: string;
  results: Record<string, CompletedPackageResult>;
  resets: Record<string, string>;
  hasPendingGuestMigration?: boolean;
}

export function readPendingSyncState(userId: string): PendingSyncState {
  const empty: PendingSyncState = { userId, results: {}, resets: {} };
  if (typeof window === "undefined" || !userId) return empty;
  try {
    const raw = window.localStorage.getItem(PENDING_SYNC_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PendingSyncState> | null;
    if (!parsed || typeof parsed !== "object" || parsed.userId !== userId) {
      return empty;
    }

    const cleanResults: Record<string, CompletedPackageResult> = {};
    if (parsed.results && typeof parsed.results === "object" && !Array.isArray(parsed.results)) {
      for (const [key, item] of Object.entries(parsed.results)) {
        if (item && typeof item === "object" && typeof item.packageId === "string") {
          cleanResults[key] = sanitizeResultForSync(item);
        }
      }
    }

    const cleanResets: Record<string, string> = {};
    if (parsed.resets && typeof parsed.resets === "object" && !Array.isArray(parsed.resets)) {
      for (const [pkgId, ts] of Object.entries(parsed.resets)) {
        if (typeof ts === "string" && Number.isFinite(Date.parse(ts))) {
          cleanResets[pkgId] = ts;
        }
      }
    }

    return {
      userId,
      results: cleanResults,
      resets: cleanResets,
      ...(parsed.hasPendingGuestMigration ? { hasPendingGuestMigration: true } : {}),
    };
  } catch {
    return empty;
  }
}

function writePendingSyncState(state: PendingSyncState): boolean {
  if (typeof window === "undefined") return false;
  try {
    const hasPending =
      Object.keys(state.results).length > 0 ||
      Object.keys(state.resets).length > 0 ||
      Boolean(state.hasPendingGuestMigration);
    if (!hasPending) {
      window.localStorage.removeItem(PENDING_SYNC_KEY);
      return true;
    }
    return trySetStorageItem(
      window.localStorage,
      PENDING_SYNC_KEY,
      JSON.stringify(state),
      "write_pending_sync"
    );
  } catch {
    return false;
  }
}

export function enqueuePendingSyncResult(
  userId: string,
  result: CompletedPackageResult
): void {
  if (!userId) return;
  const state = readPendingSyncState(userId);
  const sanitized = sanitizeResultForSync(result);
  const key = sanitized.attemptId || `${sanitized.packageId}:${sanitized.completedAt}`;
  const existingResetAt = state.resets[sanitized.packageId];
  if (existingResetAt) {
    const resetMs = Date.parse(existingResetAt);
    const resultMs = Date.parse(sanitized.completedAt);
    if (Number.isFinite(resetMs) && Number.isFinite(resultMs) && resultMs <= resetMs) {
      return;
    }
    delete state.resets[sanitized.packageId];
  }
  state.results[key] = sanitized;
  writePendingSyncState(state);
}

export function enqueuePendingPackageReset(
  userId: string,
  packageId: string,
  resetAt = new Date().toISOString()
): void {
  if (!userId || !packageId) return;
  const state = readPendingSyncState(userId);
  const resetMs = Date.parse(resetAt);
  let effectiveResetAt = Number.isFinite(resetMs)
    ? new Date(resetMs).toISOString()
    : new Date().toISOString();

  for (const [key, item] of Object.entries(state.results)) {
    if (item.packageId === packageId) {
      const itemMs = Date.parse(item.completedAt);
      if (Number.isFinite(itemMs) && itemMs >= Date.parse(effectiveResetAt)) {
        effectiveResetAt = new Date(itemMs + 1).toISOString();
      }
      delete state.results[key];
    }
  }
  state.resets[packageId] = effectiveResetAt;
  writePendingSyncState(state);
}

export function applyPendingSyncOverlay(
  userId: string,
  serverResultsMap: Record<string, CompletedPackageResult>
): Record<string, CompletedPackageResult> {
  const pending = readPendingSyncState(userId);
  const merged: Record<string, CompletedPackageResult> = { ...serverResultsMap };

  for (const [pkgId, resetAt] of Object.entries(pending.resets)) {
    const current = merged[pkgId];
    if (!current) continue;
    const resetMs = Date.parse(resetAt);
    const currentMs = Date.parse(current.completedAt);
    if (Number.isFinite(resetMs) && (!Number.isFinite(currentMs) || currentMs <= resetMs)) {
      delete merged[pkgId];
    }
  }

  for (const item of Object.values(pending.results)) {
    const existingResetAt = pending.resets[item.packageId];
    if (existingResetAt) {
      const resetMs = Date.parse(existingResetAt);
      const itemMs = Date.parse(item.completedAt);
      if (Number.isFinite(resetMs) && Number.isFinite(itemMs) && itemMs <= resetMs) {
        continue;
      }
    }
    const existing = merged[item.packageId];
    if (!existing || Date.parse(item.completedAt) >= Date.parse(existing.completedAt)) {
      merged[item.packageId] = item;
    }
  }

  return merged;
}

export function clearPendingSyncItems(
  userId: string,
  syncedResultKeys: string[],
  syncedResetPackages: string[],
  clearGuestMigrationFlag = false
): void {
  if (!userId) return;
  const state = readPendingSyncState(userId);
  for (const key of syncedResultKeys) {
    delete state.results[key];
  }
  for (const pkgId of syncedResetPackages) {
    delete state.resets[pkgId];
  }
  if (clearGuestMigrationFlag) {
    delete state.hasPendingGuestMigration;
  }
  writePendingSyncState(state);
}

function removeKeysByPrefix(
  storage: Storage | undefined,
  prefixes: readonly string[],
  exactKeys: readonly string[] = []
): void {
  if (!storage) return;
  try {
    for (const exact of exactKeys) {
      storage.removeItem(exact);
    }
    if (typeof storage.length === "number" && typeof storage.key === "function") {
      const toRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && prefixes.some((prefix) => key.startsWith(prefix))) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        storage.removeItem(key);
      }
    }
  } catch {
    // Graceful fallback
  }
}

export function clearAllExamBrowserStorage(): void {
  if (typeof window === "undefined") return;
  removeKeysByPrefix(
    window.localStorage,
    [ACTIVE_EXAM_PREFIX, EXAM_SUBMIT_LOCK_PREFIX],
    [FINALIZED_ATTEMPTS_KEY]
  );
  removeKeysByPrefix(window.sessionStorage, [EXAM_REVIEW_PREFIX]);
}

export function isForeignAuthenticatedStorage(
  authenticatedUserId: string | null
): boolean {
  const currentOwner = getResultsOwner();
  if (currentOwner === "guest") return false;
  if (authenticatedUserId && currentOwner === authenticatedUserId) return false;
  return true;
}

/**
 * Claims guest local results into the authenticated user's pending sync queue
 * ONLY once profile setup is completed, and switches local ownership to `userId`
 * immediately so sign-out cannot leak authenticated results back into the guest bucket.
 * If another user previously owned local cache on this browser, wipes it first.
 */
export function prepareStorageForAuthenticatedUser(
  userId: string,
  profileCompleted = true
): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    const currentOwner = getResultsOwner();

    if (currentOwner !== "guest" && currentOwner !== userId) {
      // Previous user's cache remained on this shared browser; wipe before loading new user.
      window.localStorage.removeItem(RESULTS_KEY);
      window.localStorage.removeItem(NAME_KEY);
      window.localStorage.removeItem(PENDING_SYNC_KEY);
      clearAllExamBrowserStorage();
      window.localStorage.setItem(RESULTS_OWNER_KEY, profileCompleted ? userId : "guest");
      dispatchBrowserEvent(NAME_UPDATED_EVENT, "");
      dispatchBrowserEvent(PROGRESS_UPDATED_EVENT, { switchedUser: true });
      if (!profileCompleted) return;
    } else if (currentOwner === userId) {
      return;
    }

    if (!profileCompleted) {
      // Preserve guest local progress untouched until the student completes their profile.
      return;
    }

    const guestResults = Object.values(getCompletedResultsMap());
    const pending = readPendingSyncState(userId);
    for (const item of guestResults) {
      const sanitized = sanitizeResultForSync(item);
      const key = sanitized.attemptId || `${sanitized.packageId}:${sanitized.completedAt}`;
      pending.results[key] = sanitized;
    }
    pending.hasPendingGuestMigration = true;
    writePendingSyncState(pending);
    window.localStorage.setItem(RESULTS_OWNER_KEY, userId);
  } catch {
    // Graceful fallback
  }
}

export function clearUserScopedStorageOnSignOut(
  expectedUserId?: string,
  options?: { forceClearExamStorage?: boolean }
): void {
  if (typeof window === "undefined") return;
  try {
    const currentOwner = getResultsOwner();
    const isAuthenticatedOwned =
      currentOwner !== "guest" &&
      (!expectedUserId || currentOwner === expectedUserId);
    const shouldClearExam =
      isAuthenticatedOwned || Boolean(options?.forceClearExamStorage);

    if (isAuthenticatedOwned) {
      window.localStorage.removeItem(RESULTS_KEY);
      window.localStorage.removeItem(NAME_KEY);
      window.localStorage.setItem(RESULTS_OWNER_KEY, "guest");
    }

    if (shouldClearExam) {
      clearAllExamBrowserStorage();
      dispatchBrowserEvent(NAME_UPDATED_EVENT, "");
      dispatchBrowserEvent(PROGRESS_UPDATED_EVENT, { signedOut: true });
    }

    const ownerToMatch = expectedUserId || (currentOwner !== "guest" ? currentOwner : null);
    const pendingRaw = window.localStorage.getItem(PENDING_SYNC_KEY);
    if (pendingRaw) {
      try {
        const parsed = JSON.parse(pendingRaw) as { userId?: string } | null;
        if (parsed && ownerToMatch && parsed.userId === ownerToMatch) {
          window.localStorage.removeItem(PENDING_SYNC_KEY);
        }
      } catch {
        window.localStorage.removeItem(PENDING_SYNC_KEY);
      }
    }

    const fallbackOutboxRaw = window.localStorage.getItem(
      "honaquiz_report_outbox_fallback_v1"
    );
    if (fallbackOutboxRaw && ownerToMatch) {
      try {
        const parsedOutbox = JSON.parse(fallbackOutboxRaw) as unknown;
        if (Array.isArray(parsedOutbox)) {
          const remaining = parsedOutbox.filter((item) => {
            if (!item || typeof item !== "object") return false;
            const owner = (item as { ownerId?: unknown }).ownerId;
            return owner !== ownerToMatch;
          });
          if (remaining.length === 0) {
            window.localStorage.removeItem("honaquiz_report_outbox_fallback_v1");
          } else {
            window.localStorage.setItem(
              "honaquiz_report_outbox_fallback_v1",
              JSON.stringify(remaining)
            );
          }
        }
      } catch {
        window.localStorage.removeItem("honaquiz_report_outbox_fallback_v1");
      }
    }
  } catch {
    // Graceful fallback
  }
}

export function readStoredActiveExamSession(packageId: string): unknown {
  if (typeof window === "undefined") return null;
  const key = getActiveExamStorageKey(packageId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage cleanup error
    }
    return null;
  }
}

export function saveActiveExamSession(session: ActiveExamSession): boolean {
  if (typeof window === "undefined") return false;
  return trySetStorageItem(
    window.localStorage,
    getActiveExamStorageKey(session.packageId),
    JSON.stringify(session),
    "save_active_exam_session"
  );
}

export function clearActiveExamSession(packageId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(getActiveExamStorageKey(packageId));
  } catch {
    // Graceful fallback
  }
}

export function saveExamSessionReview(review: SessionExamReview): boolean {
  if (typeof window === "undefined" || !window.sessionStorage) return false;
  try {
    const cleanAnswers = sanitizeCompletedAnswers(review.answers) ?? {};
    const payload: SessionExamReview = {
      attemptId: review.attemptId,
      packageId: review.packageId,
      answers: cleanAnswers,
      submittedAt: review.submittedAt,
    };
    return trySetStorageItem(
      window.sessionStorage,
      getExamReviewStorageKey(review.packageId),
      JSON.stringify(payload),
      "save_exam_session_review"
    );
  } catch {
    return false;
  }
}

export function readExamSessionReview(
  packageId: string,
  expectedAttemptId?: string
): SessionExamReview | null {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  const key = getExamReviewStorageKey(packageId);
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionExamReview> | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.packageId !== packageId ||
      typeof parsed.attemptId !== "string" ||
      parsed.attemptId.trim().length === 0 ||
      typeof parsed.submittedAt !== "string"
    ) {
      window.sessionStorage.removeItem(key);
      return null;
    }

    if (expectedAttemptId && parsed.attemptId !== expectedAttemptId) {
      return null;
    }

    const answers = sanitizeCompletedAnswers(parsed.answers) ?? {};
    return {
      attemptId: parsed.attemptId,
      packageId,
      answers,
      submittedAt: parsed.submittedAt,
    };
  } catch {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore cleanup error
    }
    return null;
  }
}

export function clearExamSessionReview(packageId: string): void {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(getExamReviewStorageKey(packageId));
  } catch {
    // Graceful fallback
  }
}

interface FinalizedAttemptRecord {
  packageId: string;
  finalizedAtMs: number;
}

function readFinalizedAttemptsMap(): Record<string, FinalizedAttemptRecord> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(FINALIZED_ATTEMPTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, FinalizedAttemptRecord> = {};
    for (const [attId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        entry &&
        typeof entry === "object" &&
        typeof (entry as FinalizedAttemptRecord).packageId === "string" &&
        Number.isFinite((entry as FinalizedAttemptRecord).finalizedAtMs)
      ) {
        clean[attId] = {
          packageId: (entry as FinalizedAttemptRecord).packageId,
          finalizedAtMs: (entry as FinalizedAttemptRecord).finalizedAtMs,
        };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function isAttemptFinalized(attemptId: string): boolean {
  if (!attemptId) return false;
  const map = readFinalizedAttemptsMap();
  return Boolean(map[attemptId]);
}

export function markAttemptFinalized(
  attemptId: string,
  packageId: string,
  finalizedAtMs = Date.now()
): void {
  if (typeof window === "undefined" || !attemptId) return;
  try {
    const map = readFinalizedAttemptsMap();
    map[attemptId] = { packageId, finalizedAtMs };

    const entries = Object.entries(map);
    if (entries.length > MAX_FINALIZED_ATTEMPTS_HISTORY) {
      entries.sort((a, b) => b[1].finalizedAtMs - a[1].finalizedAtMs);
      const trimmed = Object.fromEntries(entries.slice(0, MAX_FINALIZED_ATTEMPTS_HISTORY));
      window.localStorage.setItem(FINALIZED_ATTEMPTS_KEY, JSON.stringify(trimmed));
      return;
    }

    window.localStorage.setItem(FINALIZED_ATTEMPTS_KEY, JSON.stringify(map));
  } catch {
    // Graceful fallback
  }
}

interface ExamSubmitLockRecord {
  attemptId: string;
  ownerTabId: string;
  acquiredAtMs: number;
}

export function acquireExamSubmitLock(
  packageId: string,
  attemptId: string,
  ownerTabId: string,
  nowMs = Date.now()
): boolean {
  if (typeof window === "undefined") return true;
  const key = getExamSubmitLockKey(packageId);
  try {
    const existingRaw = window.localStorage.getItem(key);
    if (existingRaw) {
      const existing = JSON.parse(existingRaw) as Partial<ExamSubmitLockRecord>;
      if (
        existing &&
        existing.attemptId === attemptId &&
        typeof existing.ownerTabId === "string" &&
        existing.ownerTabId !== ownerTabId &&
        typeof existing.acquiredAtMs === "number" &&
        nowMs - existing.acquiredAtMs < SUBMIT_LOCK_TTL_MS
      ) {
        return false;
      }
    }

    const payload: ExamSubmitLockRecord = {
      attemptId,
      ownerTabId,
      acquiredAtMs: nowMs,
    };
    window.localStorage.setItem(key, JSON.stringify(payload));

    const verifyRaw = window.localStorage.getItem(key);
    if (!verifyRaw) return false;
    const verify = JSON.parse(verifyRaw) as Partial<ExamSubmitLockRecord>;
    return verify.attemptId === attemptId && verify.ownerTabId === ownerTabId;
  } catch {
    return true;
  }
}

export function releaseExamSubmitLock(
  packageId: string,
  attemptId: string,
  ownerTabId: string
): void {
  if (typeof window === "undefined") return;
  const key = getExamSubmitLockKey(packageId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const existing = JSON.parse(raw) as Partial<ExamSubmitLockRecord>;
    if (existing.attemptId === attemptId && existing.ownerTabId === ownerTabId) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Graceful fallback
  }
}

export function calculatePercentage(correctCount: number, totalQuestions = 25): number {
  return calculateModePercentage(correctCount, 0, totalQuestions, "practice");
}
