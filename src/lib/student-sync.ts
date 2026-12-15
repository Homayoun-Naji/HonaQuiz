import type { CompletedPackageResult, QuizMode } from "@/types/quiz";

export const MAX_SYNC_RESULTS_PER_BATCH = 500;
const MAX_PRACTICE_ANSWERS_PER_RESULT = 500;
const PACKAGE_ID_PATTERN = /^[a-zA-Z0-9_-]{2,128}$/;
const ATTEMPT_ID_PATTERN = /^[a-zA-Z0-9_.:-]{1,128}$/;
const QUESTION_ID_PATTERN = /^[a-zA-Z0-9_.:-]{1,128}$/;

const FORBIDDEN_TOP_LEVEL_EXAM_KEYS = [
  "activeExamSessions",
  "activeExam",
  "activeExams",
  "examReview",
  "examReviews",
  "reviewAnswers",
  "selectedAnswers",
] as const;

export interface NormalizedSyncResult extends CompletedPackageResult {
  attemptId: string;
  mode: QuizMode;
}

export interface NormalizedSyncPayload {
  results: NormalizedSyncResult[];
  visitorToken: string | null;
  migrateGuest: boolean;
}

export type SyncPayloadValidationResult =
  | { ok: true; data: NormalizedSyncPayload }
  | { ok: false; error: string };

export interface StoredProgressComparison {
  attemptId: string;
  mode: QuizMode;
  completedAt: string;
  percentage: number;
  hasPracticeAnswers: boolean;
  resetAt: string | null;
}

/**
 * Deterministic 64-bit FNV-1a style digest for legacy results lacking an attemptId.
 * Pure JS so browser and Node test environments produce identical stable IDs.
 */
export function computeDeterministicLegacyAttemptId(params: {
  packageId: string;
  mode: QuizMode;
  completedAt: string;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
}): string {
  const input = [
    params.packageId,
    params.mode,
    params.completedAt,
    params.correctCount,
    params.incorrectCount,
    params.unansweredCount,
  ].join("|");

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `legacy-${params.packageId.slice(0, 32)}-${part1}${part2}`;
}

const FORBIDDEN_RECORD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_FUTURE_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

function validatePracticeAnswers(raw: unknown): {
  ok: true;
  answers: Record<string, number> | undefined;
} | {
  ok: false;
  error: string;
} {
  if (raw === undefined || raw === null) {
    return { ok: true, answers: undefined };
  }

  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "فرمت پاسخ‌های حالت تمرین معتبر نیست." };
  }

  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > MAX_PRACTICE_ANSWERS_PER_RESULT) {
    return { ok: false, error: "تعداد پاسخ‌های ارسالی بیش از حد مجاز است." };
  }

  const clean: Record<string, number> = {};
  for (const [qId, opt] of entries) {
    if (FORBIDDEN_RECORD_KEYS.has(qId) || !QUESTION_ID_PATTERN.test(qId)) {
      return { ok: false, error: "شناسه سؤال در پاسخ‌های تمرین معتبر نیست." };
    }
    if (typeof opt !== "number" || !Number.isInteger(opt) || opt < 0 || opt > 3) {
      return { ok: false, error: "گزینه انتخابی در پاسخ‌های تمرین معتبر نیست." };
    }
    clean[qId] = opt;
  }

  return { ok: true, answers: clean };
}

export interface SyncValidationOptions {
  allowedPackageIds?: ReadonlySet<string>;
}

export function validateAndNormalizeSyncPayload(
  raw: unknown,
  options?: SyncValidationOptions
): SyncPayloadValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "بدنه درخواست همگام‌سازی معتبر نیست." };
  }

  const payload = raw as Record<string, unknown>;

  for (const forbiddenKey of FORBIDDEN_TOP_LEVEL_EXAM_KEYS) {
    if (payload[forbiddenKey] !== undefined) {
      return {
        ok: false,
        error: "پاسخ‌ها و نشست‌های حالت آزمون هرگز نباید به سرور ارسال یا ذخیره شوند.",
      };
    }
  }

  if (!Array.isArray(payload.results)) {
    return { ok: false, error: "فهرست نتایج همگام‌سازی معتبر نیست." };
  }

  if (payload.results.length > MAX_SYNC_RESULTS_PER_BATCH) {
    return { ok: false, error: "تعداد نتایج ارسالی در یک درخواست بیش از حد مجاز است." };
  }

  const visitorToken =
    typeof payload.visitorToken === "string" && payload.visitorToken.trim().length >= 8
      ? payload.visitorToken.trim().slice(0, 128)
      : null;

  const migrateGuest = payload.migrateGuest === true;

  const normalized: NormalizedSyncResult[] = [];
  const seenAttemptIds = new Set<string>();

  for (const entry of payload.results) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: "ساختار یکی از نتایج ارسالی معتبر نیست." };
    }

    const item = entry as Record<string, unknown>;
    const packageId = typeof item.packageId === "string" ? item.packageId.trim() : "";
    if (!PACKAGE_ID_PATTERN.test(packageId)) {
      return { ok: false, error: "شناسه بسته آموزشی معتبر نیست." };
    }
    if (options?.allowedPackageIds && !options.allowedPackageIds.has(packageId)) {
      return { ok: false, error: "بسته آموزشی انتخاب‌شده در بانک سؤالات وجود ندارد." };
    }

    let mode: QuizMode = "practice";
    if (item.mode !== undefined) {
      if (item.mode !== "practice" && item.mode !== "exam") {
        return { ok: false, error: "حالت آزمون در رکورد همگام‌سازی معتبر نیست." };
      }
      mode = item.mode;
    }

    // Strict Exam Mode privacy enforcement: never accept per-question answers for Exam Mode.
    if (
      mode === "exam" &&
      (item.answers !== undefined ||
        item.selectedAnswers !== undefined ||
        item.reviewAnswers !== undefined)
    ) {
      return {
        ok: false,
        error: "پاسخ‌های سؤال‌به‌سؤال حالت آزمون هرگز نباید در حساب کاربری همگام‌سازی یا ذخیره شوند.",
      };
    }

    if (item.selectedAnswers !== undefined || item.reviewAnswers !== undefined) {
      return {
        ok: false,
        error: "فیلد پاسخ‌های موقت آزمون برای همگام‌سازی مجاز نیست.",
      };
    }

    const correctCount = item.correctCount;
    const incorrectCount = item.incorrectCount;
    const unansweredCount = item.unansweredCount;

    if (
      typeof correctCount !== "number" ||
      !Number.isInteger(correctCount) ||
      correctCount < 0 ||
      correctCount > 500 ||
      typeof incorrectCount !== "number" ||
      !Number.isInteger(incorrectCount) ||
      incorrectCount < 0 ||
      incorrectCount > 500 ||
      typeof unansweredCount !== "number" ||
      !Number.isInteger(unansweredCount) ||
      unansweredCount < 0 ||
      unansweredCount > 500
    ) {
      return { ok: false, error: "آمار تعداد پاسخ‌های صحیح، غلط یا بی‌پاسخ معتبر نیست." };
    }

    const percentage = item.percentage;
    if (
      typeof percentage !== "number" ||
      !Number.isFinite(percentage) ||
      percentage < -35 ||
      percentage > 100
    ) {
      return { ok: false, error: "درصد ثبت‌شده در نتیجه معتبر نیست." };
    }

    let weightedPercentage: number | undefined;
    if (item.weightedPercentage !== undefined) {
      if (
        typeof item.weightedPercentage !== "number" ||
        !Number.isFinite(item.weightedPercentage) ||
        item.weightedPercentage < -35 ||
        item.weightedPercentage > 100
      ) {
        return { ok: false, error: "درصد وزن‌دار ثبت‌شده معتبر نیست." };
      }
      weightedPercentage = item.weightedPercentage;
    }

    const rawCompletedAt =
      typeof item.completedAt === "string" ? item.completedAt.trim() : "";
    const completedAtMs = Date.parse(rawCompletedAt);
    if (
      !rawCompletedAt ||
      !Number.isFinite(completedAtMs) ||
      completedAtMs > Date.now() + MAX_FUTURE_CLOCK_SKEW_MS
    ) {
      return { ok: false, error: "زمان تکمیل آزمون معتبر نیست." };
    }
    const completedAt = new Date(completedAtMs).toISOString();

    let durationSeconds: number | undefined;
    if (item.durationSeconds !== undefined) {
      if (
        typeof item.durationSeconds !== "number" ||
        !Number.isFinite(item.durationSeconds) ||
        item.durationSeconds < 0 ||
        item.durationSeconds > 86400
      ) {
        return { ok: false, error: "مدت زمان آزمون معتبر نیست." };
      }
      durationSeconds = Math.round(item.durationSeconds);
    }

    let elapsedSeconds: number | undefined;
    if (item.elapsedSeconds !== undefined) {
      if (
        typeof item.elapsedSeconds !== "number" ||
        !Number.isFinite(item.elapsedSeconds) ||
        item.elapsedSeconds < 0 ||
        item.elapsedSeconds > 86400
      ) {
        return { ok: false, error: "زمان صرف‌شده آزمون معتبر نیست." };
      }
      elapsedSeconds = Math.round(item.elapsedSeconds);
    }

    let timedOut: boolean | undefined;
    if (item.timedOut !== undefined) {
      if (typeof item.timedOut !== "boolean") {
        return { ok: false, error: "وضعیت اتمام زمان آزمون معتبر نیست." };
      }
      if (mode === "exam") {
        timedOut = item.timedOut;
      }
    }

    let attemptId: string;
    if (item.attemptId !== undefined && item.attemptId !== null && item.attemptId !== "") {
      if (typeof item.attemptId !== "string" || !ATTEMPT_ID_PATTERN.test(item.attemptId.trim())) {
        return { ok: false, error: "شناسه تلاش (attemptId) معتبر نیست." };
      }
      attemptId = item.attemptId.trim();
    } else {
      attemptId = computeDeterministicLegacyAttemptId({
        packageId,
        mode,
        completedAt,
        correctCount,
        incorrectCount,
        unansweredCount,
      });
    }

    let practiceAnswers: Record<string, number> | undefined;
    if (mode === "practice") {
      const parsedAnswers = validatePracticeAnswers(item.answers);
      if (!parsedAnswers.ok) {
        return parsedAnswers;
      }
      practiceAnswers = parsedAnswers.answers;
    }

    // Deduplicate within the same batch deterministically.
    if (seenAttemptIds.has(attemptId)) {
      continue;
    }
    seenAttemptIds.add(attemptId);

    normalized.push({
      packageId,
      attemptId,
      mode,
      correctCount,
      incorrectCount,
      unansweredCount,
      percentage,
      ...(weightedPercentage !== undefined ? { weightedPercentage } : {}),
      completedAt,
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      ...(elapsedSeconds !== undefined ? { elapsedSeconds } : {}),
      ...(timedOut !== undefined ? { timedOut } : {}),
      ...(practiceAnswers ? { answers: practiceAnswers } : {}),
    });
  }

  return {
    ok: true,
    data: {
      results: normalized,
      visitorToken,
      migrateGuest,
    },
  };
}

export type ConflictResolutionDecision =
  | "accept_incoming"
  | "keep_existing"
  | "ignore_stale_reset";

/**
 * Deterministic merge rule for package-level progress:
 * - Never allow an older local snapshot to overwrite newer cloud state or a newer reset.
 * - Ties break deterministically by attemptId / answer completeness / percentage.
 */
export function resolvePackageProgressConflict(
  incoming: Pick<
    NormalizedSyncResult,
    "attemptId" | "mode" | "completedAt" | "percentage" | "answers"
  >,
  existing: StoredProgressComparison | null
): ConflictResolutionDecision {
  if (!existing) {
    return "accept_incoming";
  }

  const incomingMs = Date.parse(incoming.completedAt);
  if (existing.resetAt) {
    const resetMs = Date.parse(existing.resetAt);
    if (Number.isFinite(resetMs) && incomingMs <= resetMs) {
      return "ignore_stale_reset";
    }
  }

  const existingMs = Date.parse(existing.completedAt);
  if (!Number.isFinite(existingMs) || incomingMs > existingMs) {
    return "accept_incoming";
  }
  if (incomingMs < existingMs) {
    return "keep_existing";
  }

  if (incoming.attemptId === existing.attemptId) {
    return "keep_existing";
  }

  const incomingHasAnswers =
    incoming.mode === "practice" &&
    Boolean(incoming.answers && Object.keys(incoming.answers).length > 0);
  if (incomingHasAnswers !== existing.hasPracticeAnswers) {
    return incomingHasAnswers ? "accept_incoming" : "keep_existing";
  }

  if (incoming.percentage !== existing.percentage) {
    return incoming.percentage > existing.percentage
      ? "accept_incoming"
      : "keep_existing";
  }

  return incoming.attemptId > existing.attemptId
    ? "accept_incoming"
    : "keep_existing";
}
