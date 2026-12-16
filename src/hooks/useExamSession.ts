"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ExamSessionState,
  PracticeSessionState,
  Question,
} from "@/types/quiz";
import {
  enterExamConfigState,
  exitExamConfigState,
  finalizeExamAttemptOnce,
  navigateActiveExamState,
  persistExamHeartbeat,
  recoverInitialQuizLifecycle,
  selectOrClearExamAnswerState,
  startExamAttemptState,
  updateExamConfigDurationState,
  type ExamLifecycleDeps,
} from "@/lib/exam-lifecycle";
import {
  computeRemainingExamTiming,
  createClockAnchor,
  evaluateEffectiveNowMs,
  getSafePerfNowMs,
} from "@/lib/exam-timer";
import {
  buildCompletedPackageResult,
  clampExamDurationSeconds,
  createActiveExamSession,
  getExamDurationBounds,
  sanitizeRecoveredExamSession,
} from "@/lib/quiz-session";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import { SUBJECTS } from "@/data/curriculum";
import {
  ACTIVE_EXAM_PREFIX,
  FINALIZED_ATTEMPTS_KEY,
  PROGRESS_UPDATED_EVENT,
  RESULTS_KEY,
  STORAGE_WARNING_EVENT,
  acquireExamSubmitLock,
  clearActiveExamSession,
  clearCompletedResult,
  clearExamSessionReview,
  enqueuePendingPackageReset,
  enqueuePendingSyncResult,
  getActiveExamStorageKey,
  getCompletedResult,
  isAttemptFinalized,
  isForeignAuthenticatedStorage,
  markAttemptFinalized,
  readExamSessionReview,
  readStoredActiveExamSession,
  releaseExamSubmitLock,
  saveActiveExamSession,
  saveCompletedResult,
  saveExamSessionReview,
  type StorageWarningDetail,
} from "@/lib/storage";

const EXAM_BROADCAST_CHANNEL = "honaquiz_exam_sync_v1";

function createTabId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface UseExamSessionParams {
  packageId: string;
  questions: Question[];
}

export function useExamSession({ packageId, questions }: UseExamSessionParams) {
  const [hydrated, setHydrated] = useState(false);
  const [examState, setExamState] = useState<ExamSessionState>({ status: "not_started" });
  const examStateRef = useRef<ExamSessionState>(examState);

  const [practiceState, setPracticeState] = useState<PracticeSessionState>({
    status: "inactive",
  });
  const practiceStateRef = useRef<PracticeSessionState>(practiceState);

  const { user, effectiveStorageOwnerId, authStorageReady } = useStudentAccount();
  const userIdRef = useRef<string | null>(effectiveStorageOwnerId);
  const profileCompleted = Boolean(
    user?.profileCompleted || (!user && effectiveStorageOwnerId)
  );
  const profileCompletedRef = useRef<boolean>(profileCompleted);
  const previousUserIdRef = useRef<string | null>(effectiveStorageOwnerId);

  useEffect(() => {
    examStateRef.current = examState;
  }, [examState]);

  useEffect(() => {
    practiceStateRef.current = practiceState;
  }, [practiceState]);

  useEffect(() => {
    userIdRef.current = effectiveStorageOwnerId;
    profileCompletedRef.current = profileCompleted;
  }, [effectiveStorageOwnerId, profileCompleted]);

  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [examSyncWarning, setExamSyncWarning] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleStorageWarning = (event: Event) => {
      const detail = (event as CustomEvent<StorageWarningDetail>).detail;
      if (detail?.message) {
        setStorageWarning(detail.message);
      }
    };
    window.addEventListener(STORAGE_WARNING_EVENT, handleStorageWarning);
    return () => {
      window.removeEventListener(STORAGE_WARNING_EVENT, handleStorageWarning);
    };
  }, []);

  const [tabId] = useState<string>(createTabId);
  const tabIdRef = useRef<string>(tabId);

  const channelRef = useRef<BroadcastChannel | null>(null);

  const deps: ExamLifecycleDeps = useMemo(
    () => ({
      readStoredActiveExamSession,
      saveActiveExamSession,
      clearActiveExamSession,
      getCompletedResult,
      saveCompletedResult: (res) => {
        if (userIdRef.current && profileCompletedRef.current) {
          enqueuePendingSyncResult(userIdRef.current, res);
        }
        saveCompletedResult(res);
      },
      clearCompletedResult: (pkgId) => {
        if (userIdRef.current && profileCompletedRef.current) {
          enqueuePendingPackageReset(userIdRef.current, pkgId);
        }
        clearCompletedResult(pkgId);
      },
      readExamSessionReview,
      saveExamSessionReview,
      clearExamSessionReview,
      isAttemptFinalized,
      markAttemptFinalized,
      acquireExamSubmitLock,
      releaseExamSubmitLock,
      sanitizeRecoveredExamSession,
      createActiveExamSession,
      buildCompletedPackageResult: (params) =>
        buildCompletedPackageResult({ ...params, subjects: SUBJECTS }),
      createClockAnchor,
      clampExamDurationSeconds,
      getExamDurationBounds,
    }),
    []
  );

  const broadcastSync = useCallback(
    (type: string, attemptId?: string) => {
      try {
        channelRef.current?.postMessage({
          type,
          packageId,
          attemptId,
          senderTabId: tabIdRef.current,
        });
      } catch {
        // BroadcastChannel unsupported or closed
      }
    },
    [packageId]
  );

  const applyRecoveredLifecycle = useCallback(() => {
    if (isForeignAuthenticatedStorage(userIdRef.current)) {
      examStateRef.current = { status: "not_started" };
      setExamState({ status: "not_started" });
      practiceStateRef.current = { status: "inactive" };
      setPracticeState({ status: "inactive" });
      return;
    }

    const recovered = recoverInitialQuizLifecycle(
      {
        packageId,
        questions,
        ownerTabId: tabIdRef.current,
        nowMs: Date.now(),
        nowPerfMs: getSafePerfNowMs(),
      },
      deps
    );

    if (recovered.kind === "exam") {
      examStateRef.current = recovered.state;
      setExamState(recovered.state);
      practiceStateRef.current = { status: "inactive" };
      setPracticeState({ status: "inactive" });
    } else {
      examStateRef.current = { status: "not_started" };
      setExamState({ status: "not_started" });
      practiceStateRef.current = recovered.state;
      setPracticeState(recovered.state);
    }
  }, [deps, packageId, questions]);

  // Initial recovery per package (gated on authStorageReady) + cloud sync / account-change refresh
  useEffect(() => {
    const initTimer = window.setTimeout(() => {
      if (!authStorageReady) {
        setHydrated(false);
        return;
      }

      setConfirmSubmitOpen(false);
      setIsSubmitting(false);
      applyRecoveredLifecycle();
      setHydrated(true);
    }, 0);

    if (!authStorageReady) {
      return () => window.clearTimeout(initTimer);
    }

    function handleProgressSynced(e: Event) {
      const custom = e as CustomEvent<{
        synced?: boolean;
        signedOut?: boolean;
        switchedUser?: boolean;
      }>;

      if (custom.detail?.signedOut || custom.detail?.switchedUser) {
        setConfirmSubmitOpen(false);
        setIsSubmitting(false);
        examStateRef.current = { status: "not_started" };
        setExamState({ status: "not_started" });
        practiceStateRef.current = { status: "inactive" };
        setPracticeState({ status: "inactive" });
        applyRecoveredLifecycle();
        return;
      }

      if (!custom.detail?.synced) return;
      const curExam = examStateRef.current.status;
      const curPractice = practiceStateRef.current.status;
      if (
        curExam !== "in_progress" &&
        curExam !== "configuring" &&
        curExam !== "submitted" &&
        curPractice !== "in_progress"
      ) {
        applyRecoveredLifecycle();
      }
    }

    window.addEventListener(PROGRESS_UPDATED_EVENT, handleProgressSynced);
    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener(PROGRESS_UPDATED_EVENT, handleProgressSynced);
    };
  }, [applyRecoveredLifecycle, authStorageReady]);

  // Reset in-memory quiz state whenever authenticated account identity changes (e.g., User A -> User B or Sign Out)
  useEffect(() => {
    const currentUserId = effectiveStorageOwnerId;
    const prevUserId = previousUserIdRef.current;
    previousUserIdRef.current = currentUserId;

    if (!authStorageReady) return;
    if (prevUserId && prevUserId !== currentUserId) {
      const resetTimer = window.setTimeout(() => {
        setConfirmSubmitOpen(false);
        setIsSubmitting(false);
        examStateRef.current = { status: "not_started" };
        setExamState({ status: "not_started" });
        practiceStateRef.current = { status: "inactive" };
        setPracticeState({ status: "inactive" });
        applyRecoveredLifecycle();
      }, 0);
      return () => window.clearTimeout(resetTimer);
    }
  }, [applyRecoveredLifecycle, authStorageReady, effectiveStorageOwnerId]);

  const finalizeExam = useCallback(
    (timedOut: boolean) => {
      const current = examStateRef.current;
      if (current.status !== "in_progress") return;

      setIsSubmitting(true);
      setExamSyncWarning(null);
      const outcome = finalizeExamAttemptOnce(
        {
          packageId,
          questions,
          session: current.session,
          timedOut,
          ownerTabId: tabIdRef.current,
          nowMs: Date.now(),
        },
        deps
      );

      if (outcome.lockedByOtherTab) {
        let attemptsLeft = 6;
        const waitForOtherTab = () => {
          applyRecoveredLifecycle();
          if (examStateRef.current.status !== "in_progress") {
            setIsSubmitting(false);
            setConfirmSubmitOpen(false);
            return;
          }
          attemptsLeft -= 1;
          if (attemptsLeft > 0) {
            window.setTimeout(waitForOtherTab, 120);
            return;
          }
          setIsSubmitting(false);
          setConfirmSubmitOpen(false);
          setExamSyncWarning(
            "ثبت نهایی این آزمون هم‌زمان در تب دیگری قفل شده است. لطفاً چند لحظه صبر کرده و در صورت ثبت نشدن نتیجه، دوباره روی دکمه ثبت نهایی بزنید یا صفحه را بازآوری کنید."
          );
        };
        window.setTimeout(waitForOtherTab, 80);
        return;
      }

      examStateRef.current = outcome.state;
      setExamState(outcome.state);
      setConfirmSubmitOpen(false);
      setIsSubmitting(false);
      broadcastSync("exam_finalized", current.session.attemptId);
    },
    [applyRecoveredLifecycle, broadcastSync, deps, packageId, questions]
  );

  const syncExamTimer = useCallback(
    (forceHeartbeat = false) => {
      const current = examStateRef.current;
      if (current.status !== "in_progress") return;

      // Check if another tab already finalized this attempt
      if (isAttemptFinalized(current.session.attemptId)) {
        applyRecoveredLifecycle();
        setConfirmSubmitOpen(false);
        setIsSubmitting(false);
        return;
      }

      const nowWallMs = Date.now();
      const nowPerfMs = getSafePerfNowMs();
      const { effectiveNowMs, clockAdjustedBackward } = evaluateEffectiveNowMs({
        nowWallMs,
        nowPerfMs,
        anchor: current.clockAnchor,
        lastSeenAtMs: current.session.lastSeenAtMs,
      });

      const timing = computeRemainingExamTiming({
        startedAtMs: current.session.startedAtMs,
        expiresAtMs: current.session.expiresAtMs,
        durationSeconds: current.session.durationSeconds,
        effectiveNowMs,
      });

      if (timing.isExpired) {
        finalizeExam(true);
        return;
      }

      const heartbeatUpdated = persistExamHeartbeat(
        current,
        Math.max(nowWallMs, effectiveNowMs),
        deps,
        forceHeartbeat
      );

      if (
        heartbeatUpdated !== current ||
        heartbeatUpdated.status === "in_progress" &&
          (heartbeatUpdated.remainingSeconds !== timing.remainingSeconds ||
            heartbeatUpdated.clockAdjustedBackward !== clockAdjustedBackward)
      ) {
        const nextState: ExamSessionState =
          heartbeatUpdated.status === "in_progress"
            ? {
                ...heartbeatUpdated,
                remainingSeconds: timing.remainingSeconds,
                clockAdjustedBackward,
              }
            : heartbeatUpdated;
        examStateRef.current = nextState;
        setExamState(nextState);
      }
    },
    [applyRecoveredLifecycle, deps, finalizeExam]
  );

  // Deadline-based timer + visibility / focus / BFCache pageshow reliability
  const isExamInProgress = examState.status === "in_progress";
  useEffect(() => {
    if (!hydrated || !isExamInProgress) return;

    syncExamTimer(false);
    const intervalId = window.setInterval(() => syncExamTimer(false), 250);

    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        syncExamTimer(true);
      } else {
        syncExamTimer(false);
      }
    }

    function handleFocusOrShow() {
      syncExamTimer(false);
    }

    function handlePageHide() {
      syncExamTimer(true);
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocusOrShow);
    window.addEventListener("pageshow", handleFocusOrShow);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocusOrShow);
      window.removeEventListener("pageshow", handleFocusOrShow);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [hydrated, isExamInProgress, syncExamTimer]);

  // Cross-tab conflict & duplicate submission protection via storage events + BroadcastChannel
  useEffect(() => {
    if (!hydrated) return;

    const activeKey = getActiveExamStorageKey(packageId);

    function handleCrossTabUpdate() {
      // Do not clobber an active Practice Mode run unless an exam was started in another tab
      const currentPractice = practiceStateRef.current;
      const currentExam = examStateRef.current;

      if (currentPractice.status === "in_progress") {
        const rawActive = readStoredActiveExamSession(packageId);
        if (!rawActive) return;
      }

      if (currentExam.status === "in_progress") {
        if (isAttemptFinalized(currentExam.session.attemptId)) {
          applyRecoveredLifecycle();
          setConfirmSubmitOpen(false);
          setIsSubmitting(false);
          return;
        }

        const recovered = sanitizeRecoveredExamSession(
          readStoredActiveExamSession(packageId),
          packageId,
          questions,
          Date.now()
        );
        if (!recovered) {
          applyRecoveredLifecycle();
          setConfirmSubmitOpen(false);
          setIsSubmitting(false);
          return;
        }
        if (recovered.session.attemptId !== currentExam.session.attemptId) {
          applyRecoveredLifecycle();
          return;
        }
        if (
          recovered.session.lastSeenAtMs > currentExam.session.lastSeenAtMs ||
          JSON.stringify(recovered.session.selectedAnswers) !==
            JSON.stringify(currentExam.session.selectedAnswers)
        ) {
          const synced: ExamSessionState = {
            ...currentExam,
            session: recovered.session,
            remainingSeconds: recovered.remainingSeconds,
          };
          examStateRef.current = synced;
          setExamState(synced);
        }
        return;
      }

      applyRecoveredLifecycle();
    }

    function handleStorageEvent(e: StorageEvent) {
      if (
        e.key === activeKey ||
        e.key === RESULTS_KEY ||
        e.key === FINALIZED_ATTEMPTS_KEY ||
        e.key === null ||
        (e.key && e.key.startsWith(ACTIVE_EXAM_PREFIX) && e.key === activeKey)
      ) {
        handleCrossTabUpdate();
      }
    }

    window.addEventListener("storage", handleStorageEvent);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        bc = new BroadcastChannel(EXAM_BROADCAST_CHANNEL);
        channelRef.current = bc;
        bc.onmessage = (event) => {
          const data = event.data as {
            packageId?: string;
            senderTabId?: string;
          } | null;
          if (!data || data.packageId !== packageId) return;
          if (data.senderTabId === tabIdRef.current) return;
          handleCrossTabUpdate();
        };
      } catch {
        bc = null;
      }
    }

    return () => {
      window.removeEventListener("storage", handleStorageEvent);
      if (bc) {
        bc.close();
        if (channelRef.current === bc) {
          channelRef.current = null;
        }
      }
    };
  }, [applyRecoveredLifecycle, hydrated, packageId, questions]);

  // Exam state transitions
  const openExamConfig = useCallback(() => {
    const next = enterExamConfigState(questions.length, deps);
    examStateRef.current = next;
    setExamState(next);
  }, [deps, questions.length]);

  const closeExamConfig = useCallback(() => {
    const next = exitExamConfigState();
    examStateRef.current = next;
    setExamState(next);
  }, []);

  const setExamConfigDuration = useCallback(
    (seconds: number) => {
      const next = updateExamConfigDurationState(
        examStateRef.current,
        seconds,
        questions.length,
        deps
      );
      examStateRef.current = next;
      setExamState(next);
    },
    [deps, questions.length]
  );

  const startExam = useCallback(
    (durationSeconds: number) => {
      setConfirmSubmitOpen(false);
      setIsSubmitting(false);
      practiceStateRef.current = { status: "inactive" };
      setPracticeState({ status: "inactive" });

      const next = startExamAttemptState(
        {
          packageId,
          durationSeconds,
          questionCount: questions.length,
          nowMs: Date.now(),
          nowPerfMs: getSafePerfNowMs(),
        },
        deps
      );
      examStateRef.current = next;
      setExamState(next);
      if (next.status === "in_progress") {
        broadcastSync("exam_started", next.session.attemptId);
      }
    },
    [broadcastSync, deps, packageId, questions.length]
  );

  const selectExamOption = useCallback(
    (questionId: string, optionIdx: number) => {
      const current = examStateRef.current;
      if (current.status !== "in_progress") return;
      if (isAttemptFinalized(current.session.attemptId)) {
        applyRecoveredLifecycle();
        return;
      }
      const next = selectOrClearExamAnswerState(
        current,
        questionId,
        optionIdx,
        Date.now(),
        deps
      );
      examStateRef.current = next;
      setExamState(next);
      broadcastSync("exam_updated", current.session.attemptId);
    },
    [applyRecoveredLifecycle, broadcastSync, deps]
  );

  const clearExamOption = useCallback(
    (questionId: string) => {
      const current = examStateRef.current;
      if (current.status !== "in_progress") return;
      if (isAttemptFinalized(current.session.attemptId)) {
        applyRecoveredLifecycle();
        return;
      }
      const next = selectOrClearExamAnswerState(
        current,
        questionId,
        null,
        Date.now(),
        deps
      );
      examStateRef.current = next;
      setExamState(next);
      broadcastSync("exam_updated", current.session.attemptId);
    },
    [applyRecoveredLifecycle, broadcastSync, deps]
  );

  const navigateExam = useCallback(
    (nextIndex: number) => {
      const current = examStateRef.current;
      if (current.status === "in_progress") {
        if (isAttemptFinalized(current.session.attemptId)) {
          applyRecoveredLifecycle();
          return;
        }
        const next = navigateActiveExamState(
          current,
          nextIndex,
          questions.length,
          Date.now(),
          deps
        );
        examStateRef.current = next;
        setExamState(next);
        return;
      }

      if (current.status === "submitted" && current.view === "review") {
        const maxIdx = Math.max(0, questions.length - 1);
        const clamped = Math.max(0, Math.min(maxIdx, nextIndex));
        const next: ExamSessionState = { ...current, reviewIndex: clamped };
        examStateRef.current = next;
        setExamState(next);
      }
    },
    [applyRecoveredLifecycle, deps, questions.length]
  );

  const setExamSubmittedView = useCallback((view: "scorecard" | "review") => {
    const current = examStateRef.current;
    if (current.status !== "submitted") return;
    const next: ExamSessionState = {
      ...current,
      view,
      reviewIndex: view === "review" ? 0 : current.reviewIndex,
    };
    examStateRef.current = next;
    setExamState(next);
  }, []);

  // Practice Mode transitions (preserved behavior)
  const startPractice = useCallback(() => {
    setConfirmSubmitOpen(false);
    setIsSubmitting(false);
    clearActiveExamSession(packageId);
    examStateRef.current = { status: "not_started" };
    setExamState({ status: "not_started" });

    const next: PracticeSessionState = {
      status: "in_progress",
      selectedAnswers: {},
      currentIndex: 0,
    };
    practiceStateRef.current = next;
    setPracticeState(next);
  }, [packageId]);

  const selectPracticeOption = useCallback((questionId: string, optionIdx: number) => {
    const current = practiceStateRef.current;
    if (current.status !== "in_progress") return;
    if (current.selectedAnswers[questionId] !== undefined) return;
    const next: PracticeSessionState = {
      ...current,
      selectedAnswers: {
        ...current.selectedAnswers,
        [questionId]: optionIdx,
      },
    };
    practiceStateRef.current = next;
    setPracticeState(next);
  }, []);

  const navigatePractice = useCallback(
    (nextIndex: number) => {
      const current = practiceStateRef.current;
      const maxIdx = Math.max(0, questions.length - 1);
      const clamped = Math.max(0, Math.min(maxIdx, nextIndex));
      if (current.status === "in_progress") {
        const next: PracticeSessionState = { ...current, currentIndex: clamped };
        practiceStateRef.current = next;
        setPracticeState(next);
      } else if (current.status === "completed" && current.view === "review") {
        const next: PracticeSessionState = { ...current, reviewIndex: clamped };
        practiceStateRef.current = next;
        setPracticeState(next);
      }
    },
    [questions.length]
  );

  const finalizePractice = useCallback(() => {
    const current = practiceStateRef.current;
    if (current.status !== "in_progress") return;
    const result = buildCompletedPackageResult({
      packageId,
      mode: "practice",
      questions,
      selectedAnswers: current.selectedAnswers,
      subjects: SUBJECTS,
    });
    if (userIdRef.current && profileCompletedRef.current) {
      enqueuePendingSyncResult(userIdRef.current, result);
    }
    saveCompletedResult(result);
    const next: PracticeSessionState = {
      status: "completed",
      result,
      view: "scorecard",
      reviewIndex: 0,
    };
    practiceStateRef.current = next;
    setPracticeState(next);
  }, [packageId, questions]);

  const setPracticeCompletedView = useCallback((view: "scorecard" | "review") => {
    const current = practiceStateRef.current;
    if (current.status !== "completed") return;
    const next: PracticeSessionState = {
      ...current,
      view,
      reviewIndex: view === "review" ? 0 : current.reviewIndex,
    };
    practiceStateRef.current = next;
    setPracticeState(next);
  }, []);

  const restartToModeSelector = useCallback(() => {
    setConfirmSubmitOpen(false);
    setIsSubmitting(false);
    if (userIdRef.current && profileCompletedRef.current) {
      enqueuePendingPackageReset(userIdRef.current, packageId);
    }
    clearCompletedResult(packageId);
    clearActiveExamSession(packageId);
    clearExamSessionReview(packageId);
    practiceStateRef.current = { status: "inactive" };
    setPracticeState({ status: "inactive" });
    examStateRef.current = { status: "not_started" };
    setExamState({ status: "not_started" });
    broadcastSync("exam_reset");
  }, [broadcastSync, packageId]);

  return {
    hydrated,
    examState,
    practiceState,
    confirmSubmitOpen,
    setConfirmSubmitOpen,
    isSubmitting,
    storageWarning,
    dismissStorageWarning: () => setStorageWarning(null),
    examSyncWarning,
    dismissExamSyncWarning: () => setExamSyncWarning(null),
    openExamConfig,
    closeExamConfig,
    setExamConfigDuration,
    startExam,
    selectExamOption,
    clearExamOption,
    navigateExam,
    finalizeExam,
    setExamSubmittedView,
    startPractice,
    selectPracticeOption,
    navigatePractice,
    finalizePractice,
    setPracticeCompletedView,
    restartToModeSelector,
  };
}
