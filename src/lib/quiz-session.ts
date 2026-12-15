import type {
  ActiveExamSession,
  CompletedPackageResult,
  Question,
  QuizMode,
} from "@/types/quiz";
import {
  calculateDetailedQuizScore,
  calculateModePercentage,
  calculateQuizScore,
  type QuizScoreSummary,
  type SubjectCoefficientInfo,
} from "./scoring.ts";

export const MIN_SECONDS_PER_QUESTION = 30;
export const MAX_SECONDS_PER_QUESTION = 120;
/**
 * Default exam pacing: 60 seconds per question.
 * Reasoning:
 * - Strictly inside the permitted [30s, 120s] per-question range for every N >= 1.
 * - Produces an exact whole number of minutes (N minutes) for every question count.
 * - Matches standard Iranian Humanities Konkur pacing (~1 minute per test question,
 *   e.g. 25 minutes for a 25-question package and 160 minutes for a 160-question exam).
 */
export const DEFAULT_SECONDS_PER_QUESTION = 60;
export const DURATION_STEP_SECONDS = 30;

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

function toPersianDigits(input: number | string): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export interface ExamDurationBounds {
  minSeconds: number;
  maxSeconds: number;
  defaultSeconds: number;
  stepSeconds: number;
}

export function getExamDurationBounds(questionCount: number): ExamDurationBounds {
  const safeCount = Number.isFinite(questionCount) && questionCount > 0
    ? Math.floor(questionCount)
    : 1;

  return {
    minSeconds: safeCount * MIN_SECONDS_PER_QUESTION,
    maxSeconds: safeCount * MAX_SECONDS_PER_QUESTION,
    defaultSeconds: safeCount * DEFAULT_SECONDS_PER_QUESTION,
    stepSeconds: DURATION_STEP_SECONDS,
  };
}

export function clampExamDurationSeconds(
  seconds: number,
  questionCount: number
): number {
  const { minSeconds, maxSeconds, defaultSeconds, stepSeconds } =
    getExamDurationBounds(questionCount);

  if (!Number.isFinite(seconds)) {
    return defaultSeconds;
  }

  const clamped = Math.min(maxSeconds, Math.max(minSeconds, seconds));
  const stepsFromMin = Math.round((clamped - minSeconds) / stepSeconds);
  const snapped = minSeconds + stepsFromMin * stepSeconds;
  return Math.min(maxSeconds, Math.max(minSeconds, snapped));
}

export function formatDurationFa(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${toPersianDigits(hours)} ساعت`);
  }
  if (minutes > 0) {
    parts.push(`${toPersianDigits(minutes)} دقیقه`);
  }
  if (seconds > 0 || parts.length === 0) {
    parts.push(`${toPersianDigits(seconds)} ثانیه`);
  }

  return parts.join(" و ");
}

export function formatSignedPercentageFa(percentage: number): string {
  if (percentage < 0) {
    return `−${toPersianDigits(Math.abs(percentage))}٪`;
  }
  return `${toPersianDigits(percentage)}٪`;
}

export function formatCountdownClock(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  const pad = (n: number) => toPersianDigits(String(n).padStart(2, "0"));

  if (hours > 0) {
    return `${toPersianDigits(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export {
  calculateDetailedQuizScore,
  calculateModePercentage,
  calculateQuizScore,
  type QuizScoreSummary,
  type SubjectCoefficientInfo,
};

export function generateAttemptId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createActiveExamSession({
  packageId,
  durationSeconds,
  questionCount,
  nowMs = Date.now(),
  attemptId = generateAttemptId(),
}: {
  packageId: string;
  durationSeconds: number;
  questionCount: number;
  nowMs?: number;
  attemptId?: string;
}): ActiveExamSession {
  const safeDuration = clampExamDurationSeconds(durationSeconds, questionCount);
  const cleanAttemptId = attemptId.trim().length > 0 ? attemptId.trim() : generateAttemptId();
  return {
    attemptId: cleanAttemptId,
    packageId,
    mode: "exam",
    durationSeconds: safeDuration,
    startedAtMs: nowMs,
    expiresAtMs: nowMs + safeDuration * 1000,
    lastSeenAtMs: nowMs,
    selectedAnswers: {},
    currentIndex: 0,
  };
}

export function buildCompletedPackageResult({
  packageId,
  mode,
  questions,
  selectedAnswers,
  activeExamSession,
  timedOut = false,
  nowMs = Date.now(),
  subjects,
}: {
  packageId: string;
  mode: QuizMode;
  questions: Array<
    Pick<Question, "id" | "correctIndex"> & Partial<Pick<Question, "subject">>
  >;
  selectedAnswers: Record<string, number>;
  activeExamSession?: ActiveExamSession | null;
  timedOut?: boolean;
  nowMs?: number;
  subjects?: readonly SubjectCoefficientInfo[];
}): CompletedPackageResult {
  const score = calculateDetailedQuizScore({
    questions,
    selectedAnswers,
    mode,
    subjects,
  });

  let elapsedSeconds: number | undefined;
  let durationSeconds: number | undefined;
  let attemptId: string | undefined;

  if (mode === "exam" && activeExamSession) {
    attemptId = activeExamSession.attemptId;
    durationSeconds = activeExamSession.durationSeconds;
    const effectiveNowMs = Math.max(nowMs, activeExamSession.lastSeenAtMs ?? activeExamSession.startedAtMs);
    elapsedSeconds = timedOut
      ? activeExamSession.durationSeconds
      : Math.min(
          activeExamSession.durationSeconds,
          Math.max(0, Math.round((effectiveNowMs - activeExamSession.startedAtMs) / 1000))
        );
  } else if (mode === "practice") {
    attemptId = generateAttemptId();
  }

  return {
    packageId,
    ...(attemptId ? { attemptId } : {}),
    mode,
    correctCount: score.correctCount,
    incorrectCount: score.incorrectCount,
    unansweredCount: score.unansweredCount,
    percentage: score.percentage,
    ...(score.isMultiSubject && score.weightedPercentage !== null
      ? { weightedPercentage: score.weightedPercentage }
      : {}),
    completedAt: new Date(nowMs).toISOString(),
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(elapsedSeconds !== undefined ? { elapsedSeconds } : {}),
    ...(mode === "exam" ? { timedOut } : {}),
    // Detailed answers are preserved only for Practice Mode; Exam Mode answers
    // live strictly in session-scoped storage for the active session review.
    ...(mode === "practice" ? { answers: { ...selectedAnswers } } : {}),
  };
}

export interface RecoveredExamState {
  session: ActiveExamSession;
  remainingSeconds: number;
  isExpired: boolean;
  clockAdjustedBackward: boolean;
}

export function sanitizeRecoveredExamSession(
  raw: unknown,
  packageId: string,
  questions: Pick<Question, "id">[],
  nowMs = Date.now()
): RecoveredExamState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const candidate = raw as Partial<ActiveExamSession>;
  if (candidate.packageId !== packageId || candidate.mode !== "exam") {
    return null;
  }

  if (
    typeof candidate.durationSeconds !== "number" ||
    !Number.isFinite(candidate.durationSeconds) ||
    typeof candidate.startedAtMs !== "number" ||
    !Number.isFinite(candidate.startedAtMs) ||
    typeof candidate.expiresAtMs !== "number" ||
    !Number.isFinite(candidate.expiresAtMs)
  ) {
    return null;
  }

  const { minSeconds, maxSeconds } = getExamDurationBounds(questions.length);
  if (
    candidate.durationSeconds < minSeconds ||
    candidate.durationSeconds > maxSeconds ||
    candidate.expiresAtMs <= candidate.startedAtMs
  ) {
    return null;
  }

  if (
    candidate.attemptId !== undefined &&
    (typeof candidate.attemptId !== "string" || candidate.attemptId.trim().length === 0)
  ) {
    return null;
  }

  const attemptId =
    typeof candidate.attemptId === "string" && candidate.attemptId.trim().length > 0
      ? candidate.attemptId.trim()
      : `legacy-${packageId}-${Math.floor(candidate.startedAtMs)}`;

  const lastSeenAtMs =
    typeof candidate.lastSeenAtMs === "number" &&
    Number.isFinite(candidate.lastSeenAtMs) &&
    candidate.lastSeenAtMs >= candidate.startedAtMs
      ? candidate.lastSeenAtMs
      : candidate.startedAtMs;

  const validQuestionIds = new Set(questions.map((q) => q.id));
  const cleanAnswers: Record<string, number> = {};
  if (
    candidate.selectedAnswers &&
    typeof candidate.selectedAnswers === "object" &&
    !Array.isArray(candidate.selectedAnswers)
  ) {
    for (const [qId, optIdx] of Object.entries(candidate.selectedAnswers)) {
      if (
        validQuestionIds.has(qId) &&
        typeof optIdx === "number" &&
        Number.isInteger(optIdx) &&
        optIdx >= 0 &&
        optIdx <= 3
      ) {
        cleanAnswers[qId] = optIdx;
      }
    }
  }

  const maxIdx = Math.max(0, questions.length - 1);
  const rawIdx =
    typeof candidate.currentIndex === "number" && Number.isFinite(candidate.currentIndex)
      ? Math.floor(candidate.currentIndex)
      : 0;
  const clampedIndex = Math.max(0, Math.min(maxIdx, rawIdx));

  const clockAdjustedBackward = nowMs < lastSeenAtMs - 2000;
  const effectiveNowMs = Math.max(nowMs, lastSeenAtMs);
  const maxDurationMs = candidate.durationSeconds * 1000;
  const rawRemainingMs = candidate.expiresAtMs - effectiveNowMs;
  const clampedRemainingMs = Math.max(0, Math.min(maxDurationMs, rawRemainingMs));
  const remainingSeconds = Math.max(0, Math.ceil(clampedRemainingMs / 1000));

  return {
    session: {
      attemptId,
      packageId,
      mode: "exam",
      durationSeconds: candidate.durationSeconds,
      startedAtMs: candidate.startedAtMs,
      expiresAtMs: candidate.expiresAtMs,
      lastSeenAtMs: Math.max(lastSeenAtMs, nowMs),
      selectedAnswers: cleanAnswers,
      currentIndex: clampedIndex,
    },
    remainingSeconds,
    isExpired: rawRemainingMs <= 0,
    clockAdjustedBackward,
  };
}
