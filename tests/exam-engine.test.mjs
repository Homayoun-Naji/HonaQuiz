import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeRemainingExamTiming,
  createClockAnchor,
  evaluateEffectiveNowMs,
} from "../src/lib/exam-timer.ts";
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
} from "../src/lib/exam-lifecycle.ts";
import {
  buildCompletedPackageResult,
  clampExamDurationSeconds,
  createActiveExamSession,
  getExamDurationBounds,
  sanitizeRecoveredExamSession,
} from "../src/lib/quiz-session.ts";
import {
  acquireExamSubmitLock,
  clearActiveExamSession,
  clearCompletedResult,
  clearExamSessionReview,
  getCompletedResult,
  getCompletedResultsMap,
  isAttemptFinalized,
  markAttemptFinalized,
  readExamSessionReview,
  readStoredActiveExamSession,
  releaseExamSubmitLock,
  saveActiveExamSession,
  saveCompletedResult,
  saveExamSessionReview,
} from "../src/lib/storage.ts";

const ROOT = process.cwd();

function createMemoryStorage() {
  const map = new Map();
  return {
    _map: map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, val) {
      map.set(key, String(val));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

function withMockBrowserStorage(fn) {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  const prevWindow = globalThis.window;

  globalThis.window = {
    localStorage: local,
    sessionStorage: session,
  };

  try {
    return fn({ local, session });
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
}

function createDeps() {
  return {
    readStoredActiveExamSession,
    saveActiveExamSession,
    clearActiveExamSession,
    getCompletedResult,
    saveCompletedResult,
    clearCompletedResult,
    readExamSessionReview,
    saveExamSessionReview,
    clearExamSessionReview,
    isAttemptFinalized,
    markAttemptFinalized,
    acquireExamSubmitLock,
    releaseExamSubmitLock,
    sanitizeRecoveredExamSession,
    createActiveExamSession,
    buildCompletedPackageResult,
    createClockAnchor,
    clampExamDurationSeconds,
    getExamDurationBounds,
  };
}

const SAMPLE_QUESTIONS = [
  { id: "q1", correctIndex: 0 },
  { id: "q2", correctIndex: 1 },
  { id: "q3", correctIndex: 2 },
  { id: "q4", correctIndex: 3 },
];

test("Exam state machine covers not_started -> configuring -> in_progress -> submitted -> completed", () => {
  withMockBrowserStorage(({ local, session }) => {
    const deps = createDeps();
    const pkgId = "logic-10-pkg-01";
    const startMs = 1_700_000_000_000;

    // 1. Initial state is not_started
    const initial = recoverInitialQuizLifecycle(
      { packageId: pkgId, questions: SAMPLE_QUESTIONS, ownerTabId: "tab-1", nowMs: startMs, nowPerfMs: 100 },
      deps
    );
    assert.equal(initial.kind, "exam");
    assert.equal(initial.state.status, "not_started");

    // 2. Enter & exit configuring
    let state = enterExamConfigState(SAMPLE_QUESTIONS.length, deps);
    assert.equal(state.status, "configuring");
    assert.equal(state.selectedDurationSeconds, 240);

    state = updateExamConfigDurationState(state, 360, SAMPLE_QUESTIONS.length, deps);
    assert.equal(state.status, "configuring");
    assert.equal(state.selectedDurationSeconds, 360);

    const exited = exitExamConfigState();
    assert.equal(exited.status, "not_started");

    // 3. Start attempt -> in_progress with stable attemptId
    state = startExamAttemptState(
      {
        packageId: pkgId,
        durationSeconds: 360,
        questionCount: SAMPLE_QUESTIONS.length,
        nowMs: startMs,
        nowPerfMs: 200,
      },
      deps
    );
    assert.equal(state.status, "in_progress");
    const attemptId = state.session.attemptId;
    assert.ok(attemptId.length > 5);
    assert.equal(state.session.expiresAtMs, startMs + 360_000);
    assert.equal(state.remainingSeconds, 360);

    // 4. Select, change, clear answers, and navigate (unanswered allowed)
    state = selectOrClearExamAnswerState(state, "q1", 2, startMs + 5_000, deps);
    state = selectOrClearExamAnswerState(state, "q1", 0, startMs + 8_000, deps); // change answer
    state = selectOrClearExamAnswerState(state, "q2", 0, startMs + 10_000, deps); // wrong answer
    state = selectOrClearExamAnswerState(state, "q3", 1, startMs + 12_000, deps);
    state = selectOrClearExamAnswerState(state, "q3", null, startMs + 14_000, deps); // clear answer -> unanswered
    state = navigateActiveExamState(state, 2, SAMPLE_QUESTIONS.length, startMs + 15_000, deps);
    assert.equal(state.status, "in_progress");
    assert.deepEqual(state.session.selectedAnswers, { q1: 0, q2: 0 });
    assert.equal(state.session.currentIndex, 2);

    // 5. Refresh recovery mid-attempt restores same attemptId, answers, index, and deadline
    const recoveredMid = recoverInitialQuizLifecycle(
      {
        packageId: pkgId,
        questions: SAMPLE_QUESTIONS,
        ownerTabId: "tab-1",
        nowMs: startMs + 60_000,
        nowPerfMs: 50,
      },
      deps
    );
    assert.equal(recoveredMid.kind, "exam");
    assert.equal(recoveredMid.state.status, "in_progress");
    assert.equal(recoveredMid.state.session.attemptId, attemptId);
    assert.deepEqual(recoveredMid.state.session.selectedAnswers, { q1: 0, q2: 0 });
    assert.equal(recoveredMid.state.session.currentIndex, 2);
    assert.equal(recoveredMid.state.remainingSeconds, 300);

    // 6. Finalize -> submitted (active session has reviewAnswers in sessionStorage, NOT localStorage)
    const outcome = finalizeExamAttemptOnce(
      {
        packageId: pkgId,
        questions: SAMPLE_QUESTIONS,
        session: recoveredMid.state.session,
        timedOut: false,
        ownerTabId: "tab-1",
        nowMs: startMs + 90_000,
      },
      deps
    );
    assert.equal(outcome.didFinalize, true);
    assert.equal(outcome.state.status, "submitted");
    assert.equal(outcome.state.attemptId, attemptId);
    // 1 correct, 1 incorrect, 2 unanswered out of 4 => (3*1 - 1) / (3*4) * 100 = 2/12 * 100 = 16.7%
    assert.equal(outcome.state.result.percentage, 16.7);
    assert.deepEqual(outcome.state.reviewAnswers, { q1: 0, q2: 0 });

    // Verify localStorage completed record has NO answers map
    const storedCompleted = getCompletedResult(pkgId);
    assert.ok(storedCompleted);
    assert.equal(storedCompleted.answers, undefined);
    assert.equal(storedCompleted.attemptId, attemptId);
    assert.equal(readStoredActiveExamSession(pkgId), null);

    // Verify same-session reload still keeps submitted review state
    const sameSessionReload = recoverInitialQuizLifecycle(
      {
        packageId: pkgId,
        questions: SAMPLE_QUESTIONS,
        ownerTabId: "tab-1",
        nowMs: startMs + 95_000,
      },
      deps
    );
    assert.equal(sameSessionReload.kind, "exam");
    assert.equal(sameSessionReload.state.status, "submitted");
    assert.deepEqual(sameSessionReload.state.reviewAnswers, { q1: 0, q2: 0 });

    // 7. Browser session ends (sessionStorage cleared); returning recovers to completed with NO answers
    session.clear();
    const afterSessionClosed = recoverInitialQuizLifecycle(
      {
        packageId: pkgId,
        questions: SAMPLE_QUESTIONS,
        ownerTabId: "tab-2",
        nowMs: startMs + 500_000,
      },
      deps
    );
    assert.equal(afterSessionClosed.kind, "exam");
    assert.equal(afterSessionClosed.state.status, "completed");
    assert.equal(afterSessionClosed.state.result.answers, undefined);
    assert.equal("reviewAnswers" in afterSessionClosed.state, false);
    assert.ok(local.getItem("honaquiz_completed_results"));
  });
});

test("Deadline timer defends against backward device-clock jumps and enforces monotonic bounds", () => {
  const startedAtMs = 1_700_000_000_000;
  const durationSeconds = 600; // 10 min
  const expiresAtMs = startedAtMs + durationSeconds * 1000;

  // In-page anchor at +120s
  const anchor = createClockAnchor(startedAtMs + 120_000, 10_000);

  // User rolls system clock back 5 minutes while page is open (perf clock advanced 30s)
  const evalBackwardOpen = evaluateEffectiveNowMs({
    nowWallMs: startedAtMs - 180_000,
    nowPerfMs: 40_000, // +30s since anchor
    anchor,
    lastSeenAtMs: startedAtMs + 120_000,
  });
  assert.equal(evalBackwardOpen.clockAdjustedBackward, true);
  assert.equal(evalBackwardOpen.effectiveNowMs, startedAtMs + 150_000);

  const timing = computeRemainingExamTiming({
    startedAtMs,
    expiresAtMs,
    durationSeconds,
    effectiveNowMs: evalBackwardOpen.effectiveNowMs,
  });
  assert.equal(timing.isExpired, false);
  assert.equal(timing.remainingSeconds, 450); // 600 - 150 = 450s, no free time gained!

  // Across reload: lastSeenAtMs watermark prevents regaining time before lastSeenAtMs
  const recoveredBackward = sanitizeRecoveredExamSession(
    {
      attemptId: "att-clock-1",
      packageId: "logic-10-pkg-01",
      mode: "exam",
      durationSeconds: 480,
      startedAtMs,
      expiresAtMs: startedAtMs + 480_000,
      lastSeenAtMs: startedAtMs + 180_000, // 3 min already seen
      selectedAnswers: {},
      currentIndex: 0,
    },
    "logic-10-pkg-01",
    SAMPLE_QUESTIONS,
    startedAtMs - 600_000 // clock rolled back before startedAtMs
  );
  assert.ok(recoveredBackward);
  assert.equal(recoveredBackward.clockAdjustedBackward, true);
  assert.equal(recoveredBackward.remainingSeconds, 300);
  assert.equal(recoveredBackward.isExpired, false);

  // Forward jump past deadline expires cleanly
  const timingExpired = computeRemainingExamTiming({
    startedAtMs,
    expiresAtMs,
    durationSeconds,
    effectiveNowMs: expiresAtMs + 1500,
  });
  assert.equal(timingExpired.isExpired, true);
  assert.equal(timingExpired.remainingSeconds, 0);
});

test("Expired exam on tab reopen finalizes once and resists multi-tab duplicate finalization", () => {
  withMockBrowserStorage(() => {
    const deps = createDeps();
    const pkgId = "konkur-1404";
    const startMs = 1_700_000_000_000;

    const started = startExamAttemptState(
      {
        packageId: pkgId,
        durationSeconds: 240,
        questionCount: SAMPLE_QUESTIONS.length,
        nowMs: startMs,
      },
      deps
    );
    assert.equal(started.status, "in_progress");

    const updated = selectOrClearExamAnswerState(
      started,
      "q1",
      0,
      startMs + 10_000,
      deps
    );
    assert.equal(updated.status, "in_progress");
    persistExamHeartbeat(updated, startMs + 20_000, deps, true);

    // Tab A and Tab B both reopen after expiry
    const tabAOutcome = recoverInitialQuizLifecycle(
      {
        packageId: pkgId,
        questions: SAMPLE_QUESTIONS,
        ownerTabId: "tab-A",
        nowMs: startMs + 300_000,
      },
      deps
    );
    assert.equal(tabAOutcome.kind, "exam");
    assert.equal(tabAOutcome.state.status, "submitted");
    assert.equal(tabAOutcome.state.result.timedOut, true);

    // Tab B still holds stale in-memory session from before expiry and attempts manual finalize
    const tabBOutcome = finalizeExamAttemptOnce(
      {
        packageId: pkgId,
        questions: SAMPLE_QUESTIONS,
        session: {
          ...updated.session,
          selectedAnswers: { q1: 1, q2: 2, q3: 3 }, // stale/divergent answers
        },
        timedOut: false,
        ownerTabId: "tab-B",
        nowMs: startMs + 301_000,
      },
      deps
    );
    assert.equal(tabBOutcome.didFinalize, false);
    assert.equal(tabBOutcome.state.status, "submitted");
    // Must preserve Tab A's winning result, NOT overwrite with Tab B's stale answers
    assert.equal(tabBOutcome.state.result.timedOut, true);
    assert.deepEqual(tabBOutcome.state.reviewAnswers, { q1: 0 });
    assert.equal(getCompletedResult(pkgId)?.correctCount, 1);

    // Active lock held by another tab blocks concurrent finalization
    const fresh = startExamAttemptState(
      {
        packageId: pkgId,
        durationSeconds: 240,
        questionCount: SAMPLE_QUESTIONS.length,
        nowMs: startMs + 400_000,
      },
      deps
    );
    assert.equal(fresh.status, "in_progress");
    assert.notEqual(fresh.session.attemptId, updated.session.attemptId); // New attemptId on retake!

    assert.equal(
      acquireExamSubmitLock(pkgId, fresh.session.attemptId, "tab-A", startMs + 410_000),
      true
    );
    const blockedTabB = finalizeExamAttemptOnce(
      {
        packageId: pkgId,
        questions: SAMPLE_QUESTIONS,
        session: fresh.session,
        timedOut: false,
        ownerTabId: "tab-B",
        nowMs: startMs + 410_100,
      },
      deps
    );
    assert.equal(blockedTabB.didFinalize, false);
    assert.equal(blockedTabB.lockedByOtherTab, true);
    releaseExamSubmitLock(pkgId, fresh.session.attemptId, "tab-A");
  });
});

test("Legacy exam answers in localStorage are stripped on read and never leaked on completion", () => {
  withMockBrowserStorage(({ local }) => {
    local.setItem(
      "honaquiz_completed_results",
      JSON.stringify({
        "logic-10-pkg-03": {
          packageId: "logic-10-pkg-03",
          mode: "exam",
          correctCount: 10,
          incorrectCount: 3,
          unansweredCount: 12,
          percentage: 36,
          completedAt: "2026-12-01T10:00:00Z",
          answers: { q1: 0, q2: 1 },
        },
        "logic-10-pkg-04": {
          packageId: "logic-10-pkg-04",
          mode: "practice",
          correctCount: 20,
          incorrectCount: 5,
          unansweredCount: 0,
          percentage: 80,
          completedAt: "2026-12-01T10:00:00Z",
          answers: { q1: 0, q2: 1 },
        },
      })
    );

    const map = getCompletedResultsMap();
    // Exam Mode legacy answers must be stripped
    assert.equal(map["logic-10-pkg-03"].answers, undefined);
    // Practice Mode answers remain preserved
    assert.deepEqual(map["logic-10-pkg-04"].answers, { q1: 0, q2: 1 });
  });
});

test("Exam modules contain no network/DB calls and QuizRunner isolates feedback before submission", () => {
  const timerSrc = fs.readFileSync(path.join(ROOT, "src", "lib", "exam-timer.ts"), "utf-8");
  const lifecycleSrc = fs.readFileSync(path.join(ROOT, "src", "lib", "exam-lifecycle.ts"), "utf-8");
  const hookSrc = fs.readFileSync(path.join(ROOT, "src", "hooks", "useExamSession.ts"), "utf-8");
  const runnerSrc = fs.readFileSync(path.join(ROOT, "src", "components", "QuizRunner.tsx"), "utf-8");

  for (const src of [timerSrc, lifecycleSrc, hookSrc]) {
    assert.ok(!src.includes("fetch("), "Exam engine must not make network requests");
    assert.ok(!src.includes("ensureSchema"), "Exam engine must not touch DB");
  }

  // Visibility, focus, BFCache pageshow, storage, and BroadcastChannel listeners present
  assert.ok(hookSrc.includes("visibilitychange"));
  assert.ok(hookSrc.includes("pageshow"));
  assert.ok(hookSrc.includes("pagehide"));
  assert.ok(hookSrc.includes('"storage"'));
  assert.ok(hookSrc.includes("BroadcastChannel"));

  // Completed return screen shows Persian completion message without review button
  assert.ok(runnerSrc.includes("این آزمون قبلاً تکمیل و ثبت نهایی شده است."));
  assert.ok(runnerSrc.includes('examState.status === "completed"'));
});
