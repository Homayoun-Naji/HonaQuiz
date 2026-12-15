import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SUBJECTS } from "../src/data/curriculum.ts";
import {
  finalizeExamAttemptOnce,
  selectOrClearExamAnswerState,
  startExamAttemptState,
} from "../src/lib/exam-lifecycle.ts";
import { createClockAnchor } from "../src/lib/exam-timer.ts";
import {
  buildCompletedPackageResult,
  clampExamDurationSeconds,
  createActiveExamSession,
  getExamDurationBounds,
  sanitizeRecoveredExamSession,
} from "../src/lib/quiz-session.ts";
import { resolveReviewPageAccess } from "../src/lib/review-access.ts";
import {
  buildReviewQuestionEntries,
  calculateDetailedQuizScore,
  calculateModePercentage,
  calculateQuizScore,
  countReviewEntries,
  filterReviewQuestionEntries,
} from "../src/lib/scoring.ts";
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
    buildCompletedPackageResult: (params) =>
      buildCompletedPackageResult({ ...params, subjects: SUBJECTS }),
    createClockAnchor,
    clampExamDurationSeconds,
    getExamDurationBounds,
  };
}

test("Centralized scoring handles practice vs exam formulas, negative percentages, and invalid answers", () => {
  const questions = Array.from({ length: 10 }, (_, i) => ({
    id: `q-${i + 1}`,
    subject: "logic",
    correctIndex: 0,
  }));

  // 1 correct, 7 incorrect, 1 invalid/out-of-range, 1 missing => 1 correct, 7 incorrect, 2 unanswered
  // Exam: (3*1 - 7) / (3*10) * 100 = -4/30 * 100 = -13.333... -> -13.3%
  const answers = {
    "q-1": 0,
    "q-2": 1,
    "q-3": 1,
    "q-4": 2,
    "q-5": 2,
    "q-6": 3,
    "q-7": 3,
    "q-8": 1,
    "q-9": 99, // invalid option index -> treated safely as unanswered
  };

  const exam = calculateDetailedQuizScore({
    questions,
    selectedAnswers: answers,
    mode: "exam",
    subjects: SUBJECTS,
  });

  assert.equal(exam.correctCount + exam.incorrectCount + exam.unansweredCount, 10);
  assert.equal(exam.correctCount, 1);
  assert.equal(exam.incorrectCount, 7);
  assert.equal(exam.unansweredCount, 2);
  assert.equal(exam.percentage, -13.3);
  // Single-subject package must not generate a misleading weighted score
  assert.equal(exam.isMultiSubject, false);
  assert.equal(exam.weightedPercentage, null);

  // Practice mode: ordinary correct/total with no negative marking (1/10 = 10%)
  const practice = calculateDetailedQuizScore({
    questions,
    selectedAnswers: answers,
    mode: "practice",
    subjects: SUBJECTS,
  });
  assert.equal(practice.percentage, 10);
  assert.equal(practice.isMultiSubject, false);
  assert.equal(practice.weightedPercentage, null);

  // Zero-cancellation normalization: never returns -0
  assert.equal(Object.is(calculateModePercentage(1, 3, 10, "exam"), 0), true);
  assert.equal(calculateQuizScore({ questions: [], selectedAnswers: {}, mode: "exam" }).percentage, 0);
});

test("Multi-subject Konkur coefficient weighting matches official formula and handles missing coefficients safely", () => {
  // Synthetic 2-subject exam:
  // literary-arts (coeff 8): 2 questions -> 2 correct, 0 wrong => 100%
  // economics (coeff 2): 3 questions -> 0 correct, 1 wrong, 2 blank => (0 - 1) / 9 * 100 = -11.111...%
  // Weighted = (100 * 8 + (-11.111111...) * 2) / (8 + 2) = (800 - 22.222222...) / 10 = 77.777... -> 77.8%
  const syntheticQuestions = [
    { id: "la-1", subject: "literary-arts", correctIndex: 0 },
    { id: "la-2", subject: "literary-arts", correctIndex: 1 },
    { id: "ec-1", subject: "economics", correctIndex: 0 },
    { id: "ec-2", subject: "economics", correctIndex: 1 },
    { id: "ec-3", subject: "economics", correctIndex: 2 },
  ];
  const syntheticAnswers = {
    "la-1": 0,
    "la-2": 1,
    "ec-1": 3, // wrong; ec-2 & ec-3 unanswered
  };

  const detailed = calculateDetailedQuizScore({
    questions: syntheticQuestions,
    selectedAnswers: syntheticAnswers,
    mode: "exam",
    subjects: SUBJECTS,
  });

  assert.equal(detailed.isMultiSubject, true);
  assert.equal(detailed.subjectBreakdown.length, 2);
  assert.equal(detailed.totalCoefficientWeight, 10); // Only represented subjects (8 + 2)
  assert.equal(detailed.subjectBreakdown[0].subject, "literary-arts");
  assert.equal(detailed.subjectBreakdown[0].percentage, 100);
  assert.equal(detailed.subjectBreakdown[1].subject, "economics");
  assert.equal(detailed.subjectBreakdown[1].percentage, -11.1);
  assert.equal(detailed.weightedPercentage, 77.8);

  // Practice mode on same multi-subject exam uses ordinary (no negative marking) formula per subject:
  // literary-arts: 2/2 = 100%, economics: 0/3 = 0% -> weighted = 800 / 10 = 80%
  const practiceDetailed = calculateDetailedQuizScore({
    questions: syntheticQuestions,
    selectedAnswers: syntheticAnswers,
    mode: "practice",
    subjects: SUBJECTS,
  });
  assert.equal(practiceDetailed.percentage, 40); // 2/5 overall
  assert.equal(practiceDetailed.subjectBreakdown[1].percentage, 0);
  assert.equal(practiceDetailed.weightedPercentage, 80);

  // Missing coefficient data must NEVER be invented or approximated
  const withUnknownSubject = calculateDetailedQuizScore({
    questions: [
      ...syntheticQuestions,
      { id: "unk-1", subject: "unknown-subject", correctIndex: 0 },
    ],
    selectedAnswers: { ...syntheticAnswers, "unk-1": 0 },
    mode: "exam",
    subjects: SUBJECTS,
  });
  assert.deepEqual(withUnknownSubject.missingCoefficientSubjects, ["unknown-subject"]);
  assert.equal(withUnknownSubject.totalCoefficientWeight, 10);
  assert.equal(withUnknownSubject.weightedPercentage, 77.8);

  // If ALL represented subjects lack valid coefficients, weightedPercentage is null
  const noCoeffs = calculateDetailedQuizScore({
    questions: syntheticQuestions,
    selectedAnswers: syntheticAnswers,
    mode: "exam",
    subjects: [
      { slug: "literary-arts", nameFa: "ادبیات", coefficient: 0 },
      { slug: "economics", nameFa: "اقتصاد", coefficient: Number.NaN },
    ],
  });
  assert.equal(noCoeffs.isMultiSubject, true);
  assert.equal(noCoeffs.weightedPercentage, null);
  assert.equal(noCoeffs.totalCoefficientWeight, 0);

  // Verify against actual konkur-1404.json (160 questions across all 10 official subjects)
  const konkur1404 = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, "src", "data", "questions", "konkur-1404.json"),
      "utf-8"
    )
  );
  const konkurAnswers = {};
  for (const q of konkur1404) {
    if (q.subject === "literary-arts") {
      konkurAnswers[q.id] = q.correctIndex; // 100% (coeff 8)
    } else if (q.subject === "psychology") {
      konkurAnswers[q.id] = (q.correctIndex + 1) % 4; // -33.333% (coeff 2)
    }
    // Other 8 subjects left unanswered (0%)
  }
  const konkurScore = calculateDetailedQuizScore({
    questions: konkur1404,
    selectedAnswers: konkurAnswers,
    mode: "exam",
    subjects: SUBJECTS,
  });
  const totalCoeff = SUBJECTS.reduce((sum, s) => sum + s.coefficient, 0); // 48
  assert.equal(totalCoeff, 48);
  assert.equal(konkurScore.isMultiSubject, true);
  assert.equal(konkurScore.subjectBreakdown.length, 10);
  assert.equal(konkurScore.totalCoefficientWeight, 48);
  // (100 * 8 + (-100/3) * 2) / 48 = (800 - 66.6667) / 48 = 15.2777... -> 15.3%
  assert.equal(konkurScore.weightedPercentage, 15.3);
  assert.equal(
    konkurScore.correctCount + konkurScore.incorrectCount + konkurScore.unansweredCount,
    160
  );
});

test("Review filters classify correct, incorrect, and unanswered questions while preserving original numbers", () => {
  const questions = [
    { id: "q1", correctIndex: 0 },
    { id: "q2", correctIndex: 1 },
    { id: "q3", correctIndex: 2 },
    { id: "q4", correctIndex: 3 },
  ];
  const answers = {
    q1: 0, // correct
    q2: 3, // incorrect
    // q3 unanswered
    q4: 3, // correct
  };

  const entries = buildReviewQuestionEntries(questions, answers);
  const counts = countReviewEntries(entries);
  assert.deepEqual(counts, { all: 4, correct: 2, incorrect: 1, unanswered: 1 });

  assert.deepEqual(
    filterReviewQuestionEntries(entries, "all").map((e) => e.questionNumber),
    [1, 2, 3, 4]
  );
  assert.deepEqual(
    filterReviewQuestionEntries(entries, "correct").map((e) => e.questionNumber),
    [1, 4]
  );
  assert.deepEqual(
    filterReviewQuestionEntries(entries, "incorrect").map((e) => e.questionNumber),
    [2]
  );
  assert.deepEqual(
    filterReviewQuestionEntries(entries, "unanswered").map((e) => e.questionNumber),
    [3]
  );
});

test("Practice Mode persists review answers across browser sessions while Exam Mode restricts review to active session", () => {
  withMockBrowserStorage(({ session }) => {
    const deps = createDeps();
    const questions = [
      { id: "q1", subject: "literary-arts", correctIndex: 0 },
      { id: "q2", subject: "economics", correctIndex: 1 },
      { id: "q3", subject: "logic", correctIndex: 2 },
    ];

    // 1. Practice Mode persists answers in localStorage and survives sessionStorage clear
    const practicePkg = "konkur-1404";
    const practiceResult = buildCompletedPackageResult({
      packageId: practicePkg,
      mode: "practice",
      questions,
      selectedAnswers: { q1: 0, q2: 2 }, // 1 correct, 1 incorrect, 1 unanswered
      subjects: SUBJECTS,
    });
    assert.ok(practiceResult.attemptId);
    assert.equal(practiceResult.weightedPercentage, 53.3); // (100*8 + 0*2 + 0*5) / 15 = 800/15 = 53.3
    saveCompletedResult(practiceResult);

    session.clear();
    const practiceAccess = resolveReviewPageAccess(
      { packageId: practicePkg, questions },
      deps
    );
    assert.equal(practiceAccess.status, "available");
    assert.equal(practiceAccess.mode, "practice");
    assert.equal(practiceAccess.isSessionScoped, false);
    assert.deepEqual(practiceAccess.answers, { q1: 0, q2: 2 });

    // 2. Exam Mode blocks review while in_progress
    const examPkg = "logic-10-pkg-01";
    const started = startExamAttemptState(
      {
        packageId: examPkg,
        durationSeconds: 180,
        questionCount: questions.length,
        nowMs: 1_700_000_000_000,
      },
      deps
    );
    assert.equal(started.status, "in_progress");

    let running = selectOrClearExamAnswerState(
      started,
      "q1",
      0,
      1_700_000_005_000,
      deps
    );
    running = selectOrClearExamAnswerState(
      running,
      "q3",
      0,
      1_700_000_010_000,
      deps
    );
    assert.equal(running.status, "in_progress");

    const whileRunning = resolveReviewPageAccess(
      { packageId: examPkg, questions, nowMs: 1_700_000_015_000 },
      deps
    );
    assert.equal(whileRunning.status, "in_progress_locked");

    // 3. Exam Mode allows review immediately after submission inside same browser session
    const finalized = finalizeExamAttemptOnce(
      {
        packageId: examPkg,
        questions,
        session: running.session,
        timedOut: false,
        ownerTabId: "tab-1",
        nowMs: 1_700_000_030_000,
      },
      deps
    );
    assert.equal(finalized.didFinalize, true);

    const activeSessionReview = resolveReviewPageAccess(
      { packageId: examPkg, questions },
      deps
    );
    assert.equal(activeSessionReview.status, "available");
    assert.equal(activeSessionReview.mode, "exam");
    assert.equal(activeSessionReview.isSessionScoped, true);
    assert.deepEqual(activeSessionReview.answers, { q1: 0, q3: 0 });

    // 4. After browser session ends, review is locked and no answers are recoverable
    session.clear();
    const afterSessionEnd = resolveReviewPageAccess(
      { packageId: examPkg, questions },
      deps
    );
    assert.equal(afterSessionEnd.status, "exam_session_expired");
    assert.equal("answers" in afterSessionEnd, false);
    assert.equal(getCompletedResult(examPkg)?.answers, undefined);
  });
});

test("Backward compatibility handles legacy stored results safely for both modes", () => {
  withMockBrowserStorage(({ local }) => {
    const deps = createDeps();
    const questions = [
      { id: "q1", subject: "logic", correctIndex: 0 },
      { id: "q2", subject: "logic", correctIndex: 1 },
    ];

    local.setItem(
      "honaquiz_completed_results",
      JSON.stringify({
        "legacy-practice-no-answers": {
          packageId: "legacy-practice-no-answers",
          correctCount: 18,
          incorrectCount: 4,
          unansweredCount: 3,
          percentage: 72,
          completedAt: "2026-01-10T10:00:00Z",
        },
        "legacy-practice-with-answers": {
          packageId: "legacy-practice-with-answers",
          mode: "practice",
          correctCount: 1,
          incorrectCount: 1,
          unansweredCount: 0,
          percentage: 50,
          completedAt: "2026-02-10T10:00:00Z",
          answers: { q1: 0, q2: 0 },
        },
        "legacy-exam-with-leaked-answers": {
          packageId: "legacy-exam-with-leaked-answers",
          mode: "exam",
          correctCount: 1,
          incorrectCount: 1,
          unansweredCount: 0,
          percentage: 33.3,
          completedAt: "2026-02-10T10:00:00Z",
          answers: { q1: 0, q2: 0 },
        },
      })
    );

    const map = getCompletedResultsMap();
    assert.equal(map["legacy-practice-no-answers"].percentage, 72);
    assert.equal(map["legacy-exam-with-leaked-answers"].answers, undefined);

    const noAnswersAccess = resolveReviewPageAccess(
      { packageId: "legacy-practice-no-answers", questions },
      deps
    );
    assert.equal(noAnswersAccess.status, "legacy_no_answers");

    const withAnswersAccess = resolveReviewPageAccess(
      { packageId: "legacy-practice-with-answers", questions },
      deps
    );
    assert.equal(withAnswersAccess.status, "available");
    assert.deepEqual(withAnswersAccess.answers, { q1: 0, q2: 0 });

    const legacyExamAccess = resolveReviewPageAccess(
      { packageId: "legacy-exam-with-leaked-answers", questions },
      deps
    );
    assert.equal(legacyExamAccess.status, "exam_session_expired");
  });
});

test("Review UI and scoring modules enforce Persian filters, shared renderers, and strict exclusions", () => {
  const reviewPageSrc = fs.readFileSync(
    path.join(ROOT, "src", "app", "quiz", "[packageId]", "review", "page.tsx"),
    "utf-8"
  );
  const reviewClientSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuizReviewClient.tsx"),
    "utf-8"
  );
  const runnerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuizRunner.tsx"),
    "utf-8"
  );
  const scoringSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "scoring.ts"),
    "utf-8"
  );

  // Dedicated route and scorecard link
  assert.ok(reviewPageSrc.includes("<QuizReviewClient"));
  assert.ok(runnerSrc.includes('href={`/quiz/${packageId}/review`}'));

  // Exact required Persian filter labels
  for (const label of [
    "همه سوالات",
    "پاسخ‌های صحیح",
    "پاسخ‌های غلط",
    "سوالات بدون پاسخ",
  ]) {
    assert.ok(reviewClientSrc.includes(label), `Missing filter label: ${label}`);
  }

  const cardContentSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuestionCardContent.tsx"),
    "utf-8"
  );

  // Reuses existing renderers & RTL/KaTeX/image components via shared QuestionCardContent
  assert.ok(reviewClientSrc.includes("<QuestionCardContent"));
  assert.ok(cardContentSrc.includes("<RichMathText"));
  assert.ok(cardContentSrc.includes("<QuestionImageGallery"));
  assert.ok(cardContentSrc.includes("shouldUseMathLayout"));
  assert.ok(reviewClientSrc.includes("resolveQuizArrowNavigation"));

  // Strict exclusions: no Taraz, rank, admission probability, or GPA slider
  for (const src of [scoringSrc, runnerSrc, reviewClientSrc]) {
    assert.ok(!src.includes("تراز"), "Must not calculate or display Taraz");
    assert.ok(!src.includes("رتبه"), "Must not estimate national rank");
    assert.ok(!src.includes("قبولی"), "Must not estimate admission chances");
    assert.ok(!src.includes("معدل"), "Must not include high-school GPA slider");
  }
});
