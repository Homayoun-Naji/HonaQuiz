import type {
  ActiveExamSession,
  CompletedPackageResult,
  MonotonicClockAnchor,
  PracticeSessionState,
  Question,
  QuizMode,
  SessionExamReview,
  ExamSessionState,
} from "@/types/quiz";

export interface ExamLifecycleDeps {
  readStoredActiveExamSession: (packageId: string) => unknown;
  saveActiveExamSession: (session: ActiveExamSession) => void;
  clearActiveExamSession: (packageId: string) => void;
  getCompletedResult: (packageId: string) => CompletedPackageResult | null;
  saveCompletedResult: (result: CompletedPackageResult) => void;
  clearCompletedResult: (packageId: string) => void;
  readExamSessionReview: (
    packageId: string,
    expectedAttemptId?: string
  ) => SessionExamReview | null;
  saveExamSessionReview: (review: SessionExamReview) => void;
  clearExamSessionReview: (packageId: string) => void;
  isAttemptFinalized: (attemptId: string) => boolean;
  markAttemptFinalized: (
    attemptId: string,
    packageId: string,
    finalizedAtMs?: number
  ) => void;
  acquireExamSubmitLock: (
    packageId: string,
    attemptId: string,
    ownerTabId: string,
    nowMs?: number
  ) => boolean;
  releaseExamSubmitLock: (
    packageId: string,
    attemptId: string,
    ownerTabId: string
  ) => void;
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
  createActiveExamSession: (params: {
    packageId: string;
    durationSeconds: number;
    questionCount: number;
    nowMs?: number;
    attemptId?: string;
  }) => ActiveExamSession;
  buildCompletedPackageResult: (params: {
    packageId: string;
    mode: QuizMode;
    questions: Array<
      Pick<Question, "id" | "correctIndex"> & Partial<Pick<Question, "subject">>
    >;
    selectedAnswers: Record<string, number>;
    activeExamSession?: ActiveExamSession | null;
    timedOut?: boolean;
    nowMs?: number;
  }) => CompletedPackageResult;
  createClockAnchor: (nowWallMs?: number, nowPerfMs?: number) => MonotonicClockAnchor;
  clampExamDurationSeconds: (seconds: number, questionCount: number) => number;
  getExamDurationBounds: (questionCount: number) => {
    minSeconds: number;
    maxSeconds: number;
    defaultSeconds: number;
    stepSeconds: number;
  };
}

export type RecoveredQuizLifecycle =
  | { kind: "exam"; state: ExamSessionState }
  | { kind: "practice"; state: PracticeSessionState };

export interface FinalizeAttemptOutcome {
  didFinalize: boolean;
  lockedByOtherTab?: boolean;
  state: ExamSessionState;
}

const HEARTBEAT_PERSIST_INTERVAL_MS = 4000;

export function enterExamConfigState(
  questionCount: number,
  deps: Pick<ExamLifecycleDeps, "getExamDurationBounds">
): ExamSessionState {
  const { defaultSeconds } = deps.getExamDurationBounds(questionCount);
  return {
    status: "configuring",
    selectedDurationSeconds: defaultSeconds,
  };
}

export function exitExamConfigState(): ExamSessionState {
  return { status: "not_started" };
}

export function updateExamConfigDurationState(
  state: ExamSessionState,
  durationSeconds: number,
  questionCount: number,
  deps: Pick<ExamLifecycleDeps, "clampExamDurationSeconds">
): ExamSessionState {
  if (state.status !== "configuring") return state;
  return {
    status: "configuring",
    selectedDurationSeconds: deps.clampExamDurationSeconds(durationSeconds, questionCount),
  };
}

export function startExamAttemptState(
  {
    packageId,
    durationSeconds,
    questionCount,
    nowMs = Date.now(),
    nowPerfMs,
  }: {
    packageId: string;
    durationSeconds: number;
    questionCount: number;
    nowMs?: number;
    nowPerfMs?: number;
  },
  deps: Pick<
    ExamLifecycleDeps,
    | "clearCompletedResult"
    | "clearExamSessionReview"
    | "createActiveExamSession"
    | "saveActiveExamSession"
    | "createClockAnchor"
  >
): ExamSessionState {
  deps.clearCompletedResult(packageId);
  deps.clearExamSessionReview(packageId);

  const session = deps.createActiveExamSession({
    packageId,
    durationSeconds,
    questionCount,
    nowMs,
  });
  deps.saveActiveExamSession(session);

  return {
    status: "in_progress",
    session,
    remainingSeconds: session.durationSeconds,
    clockAnchor: deps.createClockAnchor(nowMs, nowPerfMs),
    clockAdjustedBackward: false,
  };
}

export function selectOrClearExamAnswerState(
  state: ExamSessionState,
  questionId: string,
  optionIndex: number | null,
  nowMs: number,
  deps: Pick<ExamLifecycleDeps, "isAttemptFinalized" | "saveActiveExamSession">
): ExamSessionState {
  if (state.status !== "in_progress") return state;
  if (deps.isAttemptFinalized(state.session.attemptId)) return state;

  const nextAnswers = { ...state.session.selectedAnswers };
  if (optionIndex === null) {
    delete nextAnswers[questionId];
  } else {
    nextAnswers[questionId] = optionIndex;
  }

  const nextSession: ActiveExamSession = {
    ...state.session,
    lastSeenAtMs: Math.max(state.session.lastSeenAtMs, nowMs),
    selectedAnswers: nextAnswers,
  };
  deps.saveActiveExamSession(nextSession);

  return {
    ...state,
    session: nextSession,
  };
}

export function navigateActiveExamState(
  state: ExamSessionState,
  nextIndex: number,
  totalQuestions: number,
  nowMs: number,
  deps: Pick<ExamLifecycleDeps, "isAttemptFinalized" | "saveActiveExamSession">
): ExamSessionState {
  if (state.status !== "in_progress") return state;
  if (deps.isAttemptFinalized(state.session.attemptId)) return state;

  const maxIdx = Math.max(0, totalQuestions - 1);
  const clamped = Math.max(0, Math.min(maxIdx, nextIndex));
  if (clamped === state.session.currentIndex) {
    return state;
  }

  const nextSession: ActiveExamSession = {
    ...state.session,
    lastSeenAtMs: Math.max(state.session.lastSeenAtMs, nowMs),
    currentIndex: clamped,
  };
  deps.saveActiveExamSession(nextSession);

  return {
    ...state,
    session: nextSession,
  };
}

export function persistExamHeartbeat(
  state: ExamSessionState,
  nowMs: number,
  deps: Pick<ExamLifecycleDeps, "isAttemptFinalized" | "saveActiveExamSession">,
  force = false
): ExamSessionState {
  if (state.status !== "in_progress") return state;
  if (deps.isAttemptFinalized(state.session.attemptId)) return state;
  if (!force && nowMs - state.session.lastSeenAtMs < HEARTBEAT_PERSIST_INTERVAL_MS) {
    return state;
  }
  if (nowMs <= state.session.lastSeenAtMs) {
    return state;
  }

  const nextSession: ActiveExamSession = {
    ...state.session,
    lastSeenAtMs: nowMs,
  };
  deps.saveActiveExamSession(nextSession);

  return {
    ...state,
    session: nextSession,
  };
}

function resolvePostFinalizationState(
  packageId: string,
  attemptId: string,
  deps: Pick<ExamLifecycleDeps, "getCompletedResult" | "readExamSessionReview">
): ExamSessionState {
  const existing = deps.getCompletedResult(packageId);
  if (!existing) {
    return { status: "not_started" };
  }

  const review = deps.readExamSessionReview(packageId, attemptId);
  if (review) {
    return {
      status: "submitted",
      attemptId: review.attemptId,
      result: existing,
      reviewAnswers: review.answers,
      view: "scorecard",
      reviewIndex: 0,
    };
  }

  return {
    status: "completed",
    attemptId: existing.attemptId ?? attemptId,
    result: existing,
  };
}

export function finalizeExamAttemptOnce(
  {
    packageId,
    questions,
    session,
    timedOut,
    ownerTabId,
    nowMs = Date.now(),
  }: {
    packageId: string;
    questions: Array<
      Pick<Question, "id" | "correctIndex"> & Partial<Pick<Question, "subject">>
    >;
    session: ActiveExamSession;
    timedOut: boolean;
    ownerTabId: string;
    nowMs?: number;
  },
  deps: ExamLifecycleDeps
): FinalizeAttemptOutcome {
  // 1. Fast check: already finalized (either in this tab or another tab)
  const existingCompleted = deps.getCompletedResult(packageId);
  if (
    deps.isAttemptFinalized(session.attemptId) ||
    (existingCompleted?.mode === "exam" && existingCompleted.attemptId === session.attemptId)
  ) {
    const rawStored = deps.readStoredActiveExamSession(packageId) as Partial<ActiveExamSession> | null;
    if (rawStored && rawStored.attemptId === session.attemptId) {
      deps.clearActiveExamSession(packageId);
    }
    return {
      didFinalize: false,
      state: resolvePostFinalizationState(packageId, session.attemptId, deps),
    };
  }

  // 2. Acquire cross-tab submission lock for this attemptId
  const locked = deps.acquireExamSubmitLock(packageId, session.attemptId, ownerTabId, nowMs);
  if (!locked) {
    if (deps.isAttemptFinalized(session.attemptId)) {
      return {
        didFinalize: false,
        state: resolvePostFinalizationState(packageId, session.attemptId, deps),
      };
    }
    return {
      didFinalize: false,
      lockedByOtherTab: true,
      state: {
        status: "in_progress",
        session,
        remainingSeconds: 0,
        clockAnchor: deps.createClockAnchor(nowMs),
        clockAdjustedBackward: false,
      },
    };
  }

  try {
    // Re-check inside lock to eliminate TOCTOU race across tabs
    const latestCompleted = deps.getCompletedResult(packageId);
    if (
      deps.isAttemptFinalized(session.attemptId) ||
      (latestCompleted?.mode === "exam" && latestCompleted.attemptId === session.attemptId)
    ) {
      return {
        didFinalize: false,
        state: resolvePostFinalizationState(packageId, session.attemptId, deps),
      };
    }

    // Read latest stored session for this attemptId in case another tab saved a newer answer just before lock
    const storedRecovered = deps.sanitizeRecoveredExamSession(
      deps.readStoredActiveExamSession(packageId),
      packageId,
      questions,
      nowMs
    );
    const effectiveSession =
      storedRecovered &&
      storedRecovered.session.attemptId === session.attemptId &&
      storedRecovered.session.lastSeenAtMs > session.lastSeenAtMs
        ? storedRecovered.session
        : session;

    const finalAnswers = { ...effectiveSession.selectedAnswers };
    const result = deps.buildCompletedPackageResult({
      packageId,
      mode: "exam",
      questions,
      selectedAnswers: finalAnswers,
      activeExamSession: effectiveSession,
      timedOut,
      nowMs,
    });

    deps.markAttemptFinalized(effectiveSession.attemptId, packageId, nowMs);
    deps.clearActiveExamSession(packageId);
    deps.saveCompletedResult(result);
    deps.saveExamSessionReview({
      attemptId: effectiveSession.attemptId,
      packageId,
      answers: finalAnswers,
      submittedAt: result.completedAt,
    });

    return {
      didFinalize: true,
      state: {
        status: "submitted",
        attemptId: effectiveSession.attemptId,
        result,
        reviewAnswers: finalAnswers,
        view: "scorecard",
        reviewIndex: 0,
      },
    };
  } finally {
    deps.releaseExamSubmitLock(packageId, session.attemptId, ownerTabId);
  }
}

export function recoverInitialQuizLifecycle(
  {
    packageId,
    questions,
    ownerTabId,
    nowMs = Date.now(),
    nowPerfMs,
  }: {
    packageId: string;
    questions: Array<
      Pick<Question, "id" | "correctIndex"> & Partial<Pick<Question, "subject">>
    >;
    ownerTabId: string;
    nowMs?: number;
    nowPerfMs?: number;
  },
  deps: ExamLifecycleDeps
): RecoveredQuizLifecycle {
  const rawActive = deps.readStoredActiveExamSession(packageId);
  const recovered = deps.sanitizeRecoveredExamSession(
    rawActive,
    packageId,
    questions,
    nowMs
  );

  if (recovered) {
    if (deps.isAttemptFinalized(recovered.session.attemptId)) {
      deps.clearActiveExamSession(packageId);
      const postState = resolvePostFinalizationState(
        packageId,
        recovered.session.attemptId,
        deps
      );
      if (postState.status !== "not_started") {
        return { kind: "exam", state: postState };
      }
    } else if (recovered.isExpired) {
      const outcome = finalizeExamAttemptOnce(
        {
          packageId,
          questions,
          session: recovered.session,
          timedOut: true,
          ownerTabId,
          nowMs,
        },
        deps
      );
      return { kind: "exam", state: outcome.state };
    } else {
      return {
        kind: "exam",
        state: {
          status: "in_progress",
          session: recovered.session,
          remainingSeconds: recovered.remainingSeconds,
          clockAnchor: deps.createClockAnchor(nowMs, nowPerfMs),
          clockAdjustedBackward: recovered.clockAdjustedBackward,
        },
      };
    }
  } else if (rawActive !== null) {
    deps.clearActiveExamSession(packageId);
  }

  const existing = deps.getCompletedResult(packageId);
  if (existing) {
    if (existing.mode === "exam") {
      const review = deps.readExamSessionReview(packageId, existing.attemptId);
      if (review) {
        return {
          kind: "exam",
          state: {
            status: "submitted",
            attemptId: review.attemptId,
            result: existing,
            reviewAnswers: review.answers,
            view: "scorecard",
            reviewIndex: 0,
          },
        };
      }
      return {
        kind: "exam",
        state: {
          status: "completed",
          attemptId: existing.attemptId,
          result: existing,
        },
      };
    }

    return {
      kind: "practice",
      state: {
        status: "completed",
        result: existing,
        view: "scorecard",
        reviewIndex: 0,
      },
    };
  }

  return {
    kind: "exam",
    state: { status: "not_started" },
  };
}
