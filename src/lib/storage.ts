import type {
  ActiveExamSession,
  CompletedPackageResult,
  QuizMode,
  SessionExamReview,
} from "@/types/quiz";
import { calculateModePercentage } from "./scoring.ts";

export const NAME_KEY = "honaquiz_first_name";
export const RESULTS_KEY = "honaquiz_completed_results";
export const VISITOR_TOKEN_KEY = "honaquiz_visitor_token";
export const ACTIVE_EXAM_PREFIX = "honaquiz_active_exam_";
export const EXAM_REVIEW_PREFIX = "honaquiz_exam_review_";
export const FINALIZED_ATTEMPTS_KEY = "honaquiz_finalized_attempts";
export const EXAM_SUBMIT_LOCK_PREFIX = "honaquiz_exam_submit_lock_";

const MAX_FINALIZED_ATTEMPTS_HISTORY = 100;
const SUBMIT_LOCK_TTL_MS = 5000;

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

export function saveCompletedResult(result: CompletedPackageResult): void {
  if (typeof window === "undefined") return;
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
    window.localStorage.setItem(RESULTS_KEY, JSON.stringify(map));
  } catch {
    // Graceful fallback
  }
}

export function clearCompletedResult(packageId: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = getCompletedResultsMap();
    delete map[packageId];
    window.localStorage.setItem(RESULTS_KEY, JSON.stringify(map));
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

export function saveActiveExamSession(session: ActiveExamSession): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getActiveExamStorageKey(session.packageId),
      JSON.stringify(session)
    );
  } catch {
    // Graceful fallback
  }
}

export function clearActiveExamSession(packageId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(getActiveExamStorageKey(packageId));
  } catch {
    // Graceful fallback
  }
}

export function saveExamSessionReview(review: SessionExamReview): void {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    const cleanAnswers = sanitizeCompletedAnswers(review.answers) ?? {};
    const payload: SessionExamReview = {
      attemptId: review.attemptId,
      packageId: review.packageId,
      answers: cleanAnswers,
      submittedAt: review.submittedAt,
    };
    window.sessionStorage.setItem(
      getExamReviewStorageKey(review.packageId),
      JSON.stringify(payload)
    );
  } catch {
    // Graceful fallback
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
