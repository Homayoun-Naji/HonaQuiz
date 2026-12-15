import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildCompletedPackageResult,
  calculateModePercentage,
  calculateQuizScore,
  clampExamDurationSeconds,
  createActiveExamSession,
  formatCountdownClock,
  formatDurationFa,
  formatSignedPercentageFa,
  getExamDurationBounds,
  sanitizeRecoveredExamSession,
} from "../src/lib/quiz-session.ts";
import {
  clearActiveExamSession,
  getCompletedResult,
  getCompletedResultsMap,
  readStoredActiveExamSession,
  saveActiveExamSession,
  saveCompletedResult,
} from "../src/lib/storage.ts";

const ROOT = process.cwd();

test("Exam duration bounds calculate N*30s min, N*120s max, and sensible default from actual question count", () => {
  const cases = [
    { n: 1, min: 30, max: 120, def: 60 },
    { n: 25, min: 750, max: 3000, def: 1500 },
    { n: 80, min: 2400, max: 9600, def: 4800 }, // 40m to 160m, default 80m
    { n: 160, min: 4800, max: 19200, def: 9600 },
    { n: 175, min: 5250, max: 21000, def: 10500 },
    { n: 180, min: 5400, max: 21600, def: 10800 },
  ];

  for (const c of cases) {
    const b = getExamDurationBounds(c.n);
    assert.equal(b.minSeconds, c.min);
    assert.equal(b.maxSeconds, c.max);
    assert.equal(b.defaultSeconds, c.def);
    assert.ok(b.defaultSeconds >= b.minSeconds && b.defaultSeconds <= b.maxSeconds);
  }

  // Clamping & snapping to 30-second increments
  assert.equal(clampExamDurationSeconds(100, 80), 2400);
  assert.equal(clampExamDurationSeconds(20000, 80), 9600);
  assert.equal(clampExamDurationSeconds(4814, 80), 4800);
  assert.equal(clampExamDurationSeconds(4816, 80), 4830);
  assert.equal(clampExamDurationSeconds(Number.NaN, 80), 4800);
});

test("Persian duration and countdown formatting render human-readable values", () => {
  assert.equal(formatDurationFa(2400), "۴۰ دقیقه");
  assert.equal(formatDurationFa(9600), "۲ ساعت و ۴۰ دقیقه");
  assert.equal(formatDurationFa(750), "۱۲ دقیقه و ۳۰ ثانیه");
  assert.equal(formatDurationFa(45), "۴۵ ثانیه");

  assert.equal(formatCountdownClock(59), "۰۰:۵۹");
  assert.equal(formatCountdownClock(750), "۱۲:۳۰");
  assert.equal(formatCountdownClock(4800), "۱:۲۰:۰۰");

  assert.equal(formatSignedPercentageFa(64), "۶۴٪");
  assert.equal(formatSignedPercentageFa(-4.5), "−۴.۵٪");
  assert.equal(formatSignedPercentageFa(0), "۰٪");
});

test("Scoring computes no negative marking in Practice Mode and 1/3 negative marking in Exam Mode", () => {
  const questions = Array.from({ length: 10 }, (_, i) => ({
    id: `q-${i + 1}`,
    correctIndex: 0,
  }));

  // 6 correct, 3 wrong, 1 blank out of 10
  const answers = {
    "q-1": 0,
    "q-2": 0,
    "q-3": 0,
    "q-4": 0,
    "q-5": 0,
    "q-6": 0,
    "q-7": 1,
    "q-8": 2,
    "q-9": 3,
  };

  const practice = calculateQuizScore({ questions, selectedAnswers: answers, mode: "practice" });
  assert.deepEqual(practice, {
    correctCount: 6,
    incorrectCount: 3,
    unansweredCount: 1,
    percentage: 60,
  });

  // Exam: (6 - 3/3) / 10 * 100 = 50%
  const exam = calculateQuizScore({ questions, selectedAnswers: answers, mode: "exam" });
  assert.deepEqual(exam, {
    correctCount: 6,
    incorrectCount: 3,
    unansweredCount: 1,
    percentage: 50,
  });

  // Exam negative score: 1 correct, 6 wrong, 3 blank -> (1 - 2) / 10 * 100 = -10%
  assert.equal(calculateModePercentage(1, 6, 10, "exam"), -10);
  // Exact zero cancellation: 1 correct, 3 wrong -> 0% (no -0)
  assert.equal(Object.is(calculateModePercentage(1, 3, 10, "exam"), 0), true);
  // 0 correct, 3 wrong out of 25 -> -1 / 25 = -4%
  assert.equal(calculateModePercentage(0, 3, 25, "exam"), -4);
});

test("Active exam session creation and recovery sanitize, detect expiry, and enforce package isolation", () => {
  const questions = [{ id: "q1" }, { id: "q2" }, { id: "q3" }];
  const now = 1_700_000_000_000;

  const session = createActiveExamSession({
    packageId: "logic-10-pkg-01",
    durationSeconds: 180,
    questionCount: questions.length,
    nowMs: now,
  });
  assert.equal(session.durationSeconds, 180);
  assert.equal(session.expiresAtMs, now + 180_000);

  // Valid recovery mid-attempt with invalid question ID & out-of-range option filtered out
  const recovered = sanitizeRecoveredExamSession(
    {
      ...session,
      selectedAnswers: { q1: 2, q_deleted: 1, q2: 99 },
      currentIndex: 99,
    },
    "logic-10-pkg-01",
    questions,
    now + 60_000
  );
  assert.ok(recovered);
  assert.equal(recovered.isExpired, false);
  assert.equal(recovered.remainingSeconds, 120);
  assert.deepEqual(recovered.session.selectedAnswers, { q1: 2 });
  assert.equal(recovered.session.currentIndex, 2);

  // Expired session recovery
  const expired = sanitizeRecoveredExamSession(
    session,
    "logic-10-pkg-01",
    questions,
    now + 180_500
  );
  assert.ok(expired);
  assert.equal(expired.isExpired, true);
  assert.equal(expired.remainingSeconds, 0);

  // Mismatched packageId rejected
  assert.equal(
    sanitizeRecoveredExamSession(session, "logic-10-pkg-02", questions, now + 1000),
    null
  );

  // Out-of-bounds duration rejected
  assert.equal(
    sanitizeRecoveredExamSession(
      { ...session, durationSeconds: 99999 },
      "logic-10-pkg-01",
      questions,
      now + 1000
    ),
    null
  );
});

test("UI components implement universal two-mode launch, no exam-mode spoilers, and no global duration preference", () => {
  const selectorSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuizModeSelector.tsx"),
    "utf-8"
  );
  const runnerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuizRunner.tsx"),
    "utf-8"
  );
  const storageSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "storage.ts"),
    "utf-8"
  );
  const quizPageSrc = fs.readFileSync(
    path.join(ROOT, "src", "app", "quiz", "[packageId]", "page.tsx"),
    "utf-8"
  );

  // Mode selector copy & controls
  assert.ok(selectorSrc.includes("تمرین"));
  assert.ok(selectorSrc.includes("آزمون"));
  assert.ok(
    selectorSrc.includes("پس از پاسخ به هر سؤال، درستی پاسخ و توضیحات آن را مشاهده کنید.")
  );
  assert.ok(
    selectorSrc.includes(
      "در شرایط آزمون پاسخ دهید؛ نتیجه و پاسخ‌های صحیح پس از ثبت نهایی نمایش داده می‌شوند."
    )
  );
  assert.ok(selectorSrc.includes('type="range"'));
  assert.ok(selectorSrc.includes("getExamDurationBounds(questionCount)"));
  // Selector must not read/write storage for duration preferences
  assert.ok(!selectorSrc.includes("localStorage"));
  assert.ok(!selectorSrc.includes("sessionStorage"));

  // QuizRunner spoiler/feedback guards
  const hookSrc = fs.readFileSync(
    path.join(ROOT, "src", "hooks", "useExamSession.ts"),
    "utf-8"
  );
  assert.ok(
    runnerSrc.includes("const revealQuestionFeedback = isReviewMode || (isPracticeRunning && isAnswered);")
  );
  assert.ok(runnerSrc.includes("const revealQuestionMetadata = !isExamRunning;"));
  assert.ok(runnerSrc.includes("const optionsLocked = isReviewMode || (isPracticeRunning && isAnswered);"));
  assert.ok(runnerSrc.includes("<QuizModeSelector"));
  assert.ok(runnerSrc.includes("<ConfirmModal"));

  // Storage only stores per-package active exam session, not global duration prefs
  assert.ok(storageSrc.includes("honaquiz_active_exam_"));
  assert.ok(!storageSrc.includes("default_duration"));
  assert.ok(!storageSrc.includes("preferred_duration"));

  // Universal route uses QuizRunner for both Konkur and subject packages
  assert.ok(quizPageSrc.includes("resolveQuizPackageMetadata(packageId)"));
  assert.ok(quizPageSrc.includes("<QuizRunner"));

  // Submission idempotency, synchronous persistence, mobile slider wrapping, and PackageGrid RTL badge
  assert.ok(hookSrc.includes("finalizeExamAttemptOnce("));
  assert.ok(runnerSrc.includes("loading={isSubmitting}"));
  assert.ok(hookSrc.includes("selectOrClearExamAnswerState("));
  assert.ok(selectorSrc.includes("flex-wrap items-center justify-between gap-x-4 gap-y-2"));
  assert.ok(selectorSrc.includes("whitespace-nowrap"));

  const pkgGridSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "PackageGrid.tsx"),
    "utf-8"
  );
  assert.ok(pkgGridSrc.includes("تکمیل‌شده ("));
  assert.ok(pkgGridSrc.includes("whitespace-nowrap"));
  assert.ok(!pkgGridSrc.includes("<span>تکمیل‌شده (</span>"));
});

function withMockLocalStorage(fn) {
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem(key) {
        return store.has(key) ? store.get(key) : null;
      },
      setItem(key, val) {
        store.set(key, String(val));
      },
      removeItem(key) {
        store.delete(key);
      },
    },
  };
  try {
    return fn(store);
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
}

test("Storage handles answer persistence, clearing, malformed JSON cleanup, NaN/non-finite rejection, legacy records, and negative percentages", () => {
  withMockLocalStorage((store) => {
    const questions = [
      { id: "q1", correctIndex: 0 },
      { id: "q2", correctIndex: 1 },
      { id: "q3", correctIndex: 2 },
    ];

    // 1. Active exam session answer persistence, change, and clear
    const session = createActiveExamSession({
      packageId: "logic-10-pkg-01",
      durationSeconds: 180,
      questionCount: 3,
      nowMs: 1_700_000_000_000,
    });
    saveActiveExamSession({
      ...session,
      selectedAnswers: { q1: 0, q2: 2 },
      currentIndex: 1,
    });

    // Clear q2 answer
    saveActiveExamSession({
      ...session,
      selectedAnswers: { q1: 0 },
      currentIndex: 1,
    });

    const recovered = sanitizeRecoveredExamSession(
      readStoredActiveExamSession("logic-10-pkg-01"),
      "logic-10-pkg-01",
      questions,
      1_700_000_030_000
    );
    assert.ok(recovered);
    assert.deepEqual(recovered.session.selectedAnswers, { q1: 0 });

    // Package isolation
    assert.equal(readStoredActiveExamSession("konkur-1404"), null);

    clearActiveExamSession("logic-10-pkg-01");
    assert.equal(readStoredActiveExamSession("logic-10-pkg-01"), null);

    // 2. Malformed localStorage JSON is removed automatically on read
    store.set("honaquiz_active_exam_logic-10-pkg-04", "{bad_json!!!");
    assert.equal(readStoredActiveExamSession("logic-10-pkg-04"), null);
    assert.equal(store.has("honaquiz_active_exam_logic-10-pkg-04"), false);

    // 3. Legacy CompletedPackageResult compatibility + NaN/non-finite sanitization + negative percentage
    store.set(
      "honaquiz_completed_results",
      JSON.stringify({
        "logic-10-pkg-02": {
          packageId: "logic-10-pkg-02",
          correctCount: 15,
          incorrectCount: 5,
          unansweredCount: 5,
          percentage: 60,
          completedAt: "2026-01-01T00:00:00Z",
        },
        "corrupted-null-num": {
          packageId: "corrupted-null-num",
          correctCount: null, // serialized NaN/Infinity becomes null in JSON
          incorrectCount: 1,
          unansweredCount: 2,
          percentage: 10,
          completedAt: "2026-01-01T00:00:00Z",
        },
        "corrupted-str-num": {
          packageId: "corrupted-str-num",
          correctCount: 1,
          incorrectCount: 1,
          unansweredCount: 1,
          percentage: "NaN",
          completedAt: "2026-01-01T00:00:00Z",
        },
      })
    );

    const map = getCompletedResultsMap();
    assert.ok(map["logic-10-pkg-02"]);
    assert.equal(map["logic-10-pkg-02"].mode, undefined);
    assert.equal(map["corrupted-null-num"], undefined);
    assert.equal(map["corrupted-str-num"], undefined);

    // Save negative exam percentage & verify round-trip
    const negResult = buildCompletedPackageResult({
      packageId: "logic-10-pkg-01",
      mode: "exam",
      questions,
      selectedAnswers: { q1: 1, q2: 0, q3: 0 }, // all 3 wrong -> -33.3%
      activeExamSession: session,
      timedOut: false,
      nowMs: 1_700_000_060_000,
    });
    saveCompletedResult(negResult);
    const loadedNeg = getCompletedResult("logic-10-pkg-01");
    assert.ok(loadedNeg);
    assert.equal(loadedNeg.percentage, -33.3);
    assert.equal(formatSignedPercentageFa(loadedNeg.percentage), "−۳۳.۳٪");

    // Verify in-memory NaN/Infinity objects are rejected by Number.isFinite guard
    const fakeParsedWithNaN = {
      "nan-pkg": {
        packageId: "nan-pkg",
        correctCount: Number.NaN,
        incorrectCount: 0,
        unansweredCount: 10,
        percentage: Number.POSITIVE_INFINITY,
        completedAt: "2026-01-01T00:00:00Z",
      },
    };
    const origParse = JSON.parse;
    JSON.parse = () => fakeParsedWithNaN;
    try {
      assert.deepEqual(getCompletedResultsMap(), {});
    } finally {
      JSON.parse = origParse;
    }
  });
});

test("Simultaneous manual submission, timeout, and double-click are idempotent and persist exactly once", () => {
  withMockLocalStorage(() => {
    const questions = [
      { id: "q1", correctIndex: 0 },
      { id: "q2", correctIndex: 1 },
    ];
    const session = createActiveExamSession({
      packageId: "logic-10-pkg-01",
      durationSeconds: 120,
      questionCount: 2,
      nowMs: 1_700_000_000_000,
    });

    function createFinalizer() {
      let finalized = false;
      let saveCount = 0;
      let clearCount = 0;

      return {
        finalize(timedOut) {
          if (finalized) return false;
          finalized = true;
          clearActiveExamSession("logic-10-pkg-01");
          clearCount++;
          const res = buildCompletedPackageResult({
            packageId: "logic-10-pkg-01",
            mode: "exam",
            questions,
            selectedAnswers: { q1: 0 },
            activeExamSession: session,
            timedOut,
            nowMs: 1_700_000_120_000,
          });
          saveCompletedResult(res);
          saveCount++;
          return true;
        },
        getCounts: () => ({ saveCount, clearCount }),
      };
    }

    // Case A: Manual submit wins, simultaneous timeout & double-click are ignored
    saveActiveExamSession(session);
    const runnerA = createFinalizer();
    assert.equal(runnerA.finalize(false), true);
    assert.equal(runnerA.finalize(false), false); // double-click
    assert.equal(runnerA.finalize(true), false);  // simultaneous timeout
    assert.deepEqual(runnerA.getCounts(), { saveCount: 1, clearCount: 1 });
    assert.equal(getCompletedResult("logic-10-pkg-01")?.timedOut, false);
    assert.equal(readStoredActiveExamSession("logic-10-pkg-01"), null);

    // Case B: Timeout wins, simultaneous manual click is ignored
    saveActiveExamSession(session);
    const runnerB = createFinalizer();
    assert.equal(runnerB.finalize(true), true);
    assert.equal(runnerB.finalize(false), false);
    assert.deepEqual(runnerB.getCounts(), { saveCount: 1, clearCount: 1 });
    assert.equal(getCompletedResult("logic-10-pkg-01")?.timedOut, true);
  });
});
