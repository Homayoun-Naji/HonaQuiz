import type {
  ActiveExamSession,
  CompletedPackageResult,
  Question,
  QuizMode,
  SessionExamReview,
} from "@/types/quiz";

export interface ReviewAccessDeps {
  readStoredActiveExamSession: (packageId: string) => unknown;
  sanitizeRecoveredExamSession: (
    raw: unknown,
    packageId: string,
    questions: Pick<Question, "id">[],
    nowMs?: number
  ) => {
    session: ActiveExamSession;
    remainingSeconds: number;
    isExpired: boolean;
    clockAdjustedBackward: boolean;
  } | null;
  isAttemptFinalized: (attemptId: string) => boolean;
  getCompletedResult: (packageId: string) => CompletedPackageResult | null;
  readExamSessionReview: (
    packageId: string,
    expectedAttemptId?: string
  ) => SessionExamReview | null;
}

export type ReviewPageAccessState =
  | { status: "in_progress_locked" }
  | { status: "not_completed" }
  | { status: "exam_session_expired"; result: CompletedPackageResult }
  | { status: "legacy_no_answers"; result: CompletedPackageResult }
  | {
      status: "available";
      mode: QuizMode;
      result: CompletedPackageResult;
      answers: Record<string, number>;
      isSessionScoped: boolean;
    };

/**
 * Resolves whether the dedicated review page may display questions and answers
 * for a given package, enforcing strict Exam Mode session-only retention while
 * supporting persistent Practice Mode review and legacy completed markers.
 */
export function resolveReviewPageAccess(
  {
    packageId,
    questions,
    nowMs = Date.now(),
  }: {
    packageId: string;
    questions: Pick<Question, "id">[];
    nowMs?: number;
  },
  deps: ReviewAccessDeps
): ReviewPageAccessState {
  const rawActive = deps.readStoredActiveExamSession(packageId);
  const recovered = deps.sanitizeRecoveredExamSession(
    rawActive,
    packageId,
    questions,
    nowMs
  );

  if (recovered && !deps.isAttemptFinalized(recovered.session.attemptId)) {
    return { status: "in_progress_locked" };
  }

  const result = deps.getCompletedResult(packageId);
  if (!result) {
    return { status: "not_completed" };
  }

  if (result.mode === "exam") {
    const sessionReview = deps.readExamSessionReview(packageId, result.attemptId);
    if (!sessionReview) {
      return { status: "exam_session_expired", result };
    }
    return {
      status: "available",
      mode: "exam",
      result,
      answers: sessionReview.answers,
      isSessionScoped: true,
    };
  }

  if (!result.answers) {
    return { status: "legacy_no_answers", result };
  }

  return {
    status: "available",
    mode: "practice",
    result,
    answers: result.answers,
    isSessionScoped: false,
  };
}
