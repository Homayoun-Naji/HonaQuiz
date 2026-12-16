"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Eraser,
  Eye,
  Flag,
  Lock,
  RotateCcw,
} from "lucide-react";
import type { CompletedPackageResult, Question, QuizMode } from "@/types/quiz";
import { QuestionCardContent } from "@/components/QuestionCardContent";
import { QuestionReportModal } from "@/components/QuestionReportModal";
import { QuizModeSelector } from "@/components/QuizModeSelector";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useExamSession } from "@/hooks/useExamSession";
import {
  resolveQuizArrowNavigation,
  shouldHandleQuestionArrowShortcut,
} from "@/lib/keyboard-nav";
import {
  formatCountdownClock,
  formatDurationFa,
  formatSignedPercentageFa,
  getExamDurationBounds,
} from "@/lib/quiz-session";
import { calculateDetailedQuizScore } from "@/lib/scoring";
import {
  NAME_UPDATED_EVENT,
  getStoredFirstName,
  isForeignAuthenticatedStorage,
} from "@/lib/storage";
import {
  formatOfficialExamBadge,
  SUBJECTS,
  toPersianNumber,
} from "@/data/curriculum";

interface QuizRunnerProps {
  packageId: string;
  packageTitle: string;
  categoryTitle: string;
  backHref: string;
  questions: Question[];
}

function getEncouragingMessage(percentage: number, firstName: string | null): string {
  const name = firstName ? `${firstName} عزیز` : "دوست پرتلاش";
  if (percentage >= 80) {
    return `عالی بود ${name}! تسلطت روی این مبحث فوق‌العاده است. با همین انرژی ادامه بده!`;
  }
  if (percentage >= 60) {
    return `خیلی خوب پیش رفتی ${name}! پیشرفتت کاملاً مشخصه؛ با کمی مرور نکات، به درصد عالی می‌رسی.`;
  }
  if (percentage >= 40) {
    return `خسته نباشی ${name}! شروع خوبی بود، ولی با تمرین بیشتر و بررسی پاسخ‌های تشریحی می‌تونی نتیجه خیلی بهتری بگیری.`;
  }
  return `دمت گرم که تلاش کردی ${name}! هر تست اشتباه یه نکته جدید بهت یاد می‌ده؛ ناامید نشو و بعد از مرور درس دوباره امتحان کن.`;
}

export function QuizRunner({
  packageId,
  packageTitle,
  categoryTitle,
  backHref,
  questions,
}: QuizRunnerProps) {
  const {
    user,
    effectiveStorageOwnerId,
    authStorageReady,
    syncState,
    syncError,
    syncNow,
  } = useStudentAccount();
  const [firstName, setFirstName] = useState<string | null>(null);
  const [reportingState, setReportingState] = useState<{
    packageId: string;
    questionId: string;
  } | null>(null);
  const reportingQuestionId =
    reportingState?.packageId === packageId ? reportingState.questionId : null;
  const setReportingQuestionId = useCallback(
    (questionId: string | null) => {
      setReportingState(questionId ? { packageId, questionId } : null);
    },
    [packageId]
  );

  const {
    hydrated,
    examState,
    practiceState,
    confirmSubmitOpen,
    setConfirmSubmitOpen,
    isSubmitting,
    storageWarning,
    dismissStorageWarning,
    examSyncWarning,
    dismissExamSyncWarning,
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
  } = useExamSession({ packageId, questions });

  useEffect(() => {
    if (!authStorageReady || isForeignAuthenticatedStorage(effectiveStorageOwnerId)) {
      return;
    }

    function handleNameUpdate(e: Event) {
      const custom = e as CustomEvent<string>;
      const detailName =
        typeof custom.detail === "string" ? custom.detail.trim() : "";
      setFirstName(
        user?.profile?.firstName ?? (detailName || getStoredFirstName())
      );
    }

    const syncTimer = window.setTimeout(() => {
      setFirstName(user?.profile?.firstName ?? getStoredFirstName());
    }, 0);

    window.addEventListener(NAME_UPDATED_EVENT, handleNameUpdate);
    return () => {
      window.clearTimeout(syncTimer);
      window.removeEventListener(NAME_UPDATED_EVENT, handleNameUpdate);
    };
  }, [authStorageReady, effectiveStorageOwnerId, user?.profile?.firstName]);

  const effectiveFirstName =
    authStorageReady && !isForeignAuthenticatedStorage(effectiveStorageOwnerId)
      ? (user?.profile?.firstName ?? firstName)
      : null;

  const isExamRunning = examState.status === "in_progress";
  const isExamReview = examState.status === "submitted" && examState.view === "review";
  const isPracticeRunning = practiceState.status === "in_progress";
  const isPracticeReview =
    practiceState.status === "completed" && practiceState.view === "review";
  const isQuestionScreen =
    isExamRunning || isExamReview || isPracticeRunning || isPracticeReview;

  const activeIndex =
    examState.status === "in_progress"
      ? examState.session.currentIndex
      : examState.status === "submitted" && examState.view === "review"
        ? examState.reviewIndex
        : practiceState.status === "in_progress"
          ? practiceState.currentIndex
          : practiceState.status === "completed" && practiceState.view === "review"
            ? practiceState.reviewIndex
            : 0;

  const activeIndexRef = useRef(activeIndex);
  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  const navigateToQuestion = useCallback(
    (nextIndex: number) => {
      if (examState.status === "in_progress" || examState.status === "submitted") {
        navigateExam(nextIndex);
      } else {
        navigatePractice(nextIndex);
      }
    },
    [examState.status, navigateExam, navigatePractice]
  );

  // Arrow-key navigation during active attempt or review phase
  useEffect(() => {
    if (
      !hydrated ||
      !isQuestionScreen ||
      reportingQuestionId ||
      confirmSubmitOpen
    ) {
      return;
    }
    if (questions.length <= 1) return;

    function handleKeyDown(e: KeyboardEvent) {
      const hasBlockingOverlay = Boolean(
        document.querySelector(
          '[role="dialog"][aria-modal="true"], [data-dropdown-portal="true"], [role="menu"]:not([hidden]), [role="listbox"]:not([hidden])'
        )
      );

      if (
        !shouldHandleQuestionArrowShortcut(e, {
          hasBlockingOverlay,
          activeElement: document.activeElement,
        })
      ) {
        return;
      }

      const nextIdx = resolveQuizArrowNavigation({
        key: e.key,
        currentIndex: activeIndexRef.current,
        totalQuestions: questions.length,
      });

      if (nextIdx === null) return;

      e.preventDefault();
      navigateToQuestion(nextIdx);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    hydrated,
    isQuestionScreen,
    reportingQuestionId,
    confirmSubmitOpen,
    questions.length,
    navigateToQuestion,
  ]);

  if (!hydrated) {
    return (
      <div className="card-surface p-8 text-center text-sm text-slate-500">
        در حال بارگذاری آزمون...
      </div>
    );
  }

  const warningBanner =
    storageWarning || examSyncWarning ? (
      <div className="space-y-2">
        {storageWarning && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{storageWarning}</span>
            </div>
            <button
              type="button"
              onClick={dismissStorageWarning}
              className="shrink-0 font-semibold underline hover:no-underline"
            >
              متوجه شدم
            </button>
          </div>
        )}
        {examSyncWarning && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-[#DC2626]"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{examSyncWarning}</span>
            </div>
            <button
              type="button"
              onClick={dismissExamSyncWarning}
              className="shrink-0 font-semibold underline hover:no-underline"
            >
              بستن
            </button>
          </div>
        )}
      </div>
    ) : null;

  // 1. Not Started / Configuring Exam Mode
  if (
    practiceState.status === "inactive" &&
    (examState.status === "not_started" || examState.status === "configuring")
  ) {
    const defaultDuration = getExamDurationBounds(questions.length).defaultSeconds;
    return (
      <div className="space-y-4">
        {warningBanner && <div className="max-w-2xl mx-auto">{warningBanner}</div>}
        <QuizModeSelector
          packageId={packageId}
          packageTitle={packageTitle}
          categoryTitle={categoryTitle}
          backHref={backHref}
          questionCount={questions.length}
          isConfiguringExam={examState.status === "configuring"}
          durationSeconds={
            examState.status === "configuring"
              ? examState.selectedDurationSeconds
              : defaultDuration
          }
          onOpenExamConfig={openExamConfig}
          onCloseExamConfig={closeExamConfig}
          onDurationChange={setExamConfigDuration}
          onStartPractice={startPractice}
          onStartExam={startExam}
        />
      </div>
    );
  }

  // 2. Returning After Closing Completed Exam (session-scoped review ended)
  if (examState.status === "completed") {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        {warningBanner}
        <div className="card-surface p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium text-[#2563EB]">{categoryTitle}</p>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                  حالت آزمون • تکمیل‌شده
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A]">
                {packageTitle}
              </h1>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#16A34A] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-5 space-y-2.5">
            <p className="text-sm sm:text-base font-bold text-[#0F172A]">
              این آزمون قبلاً تکمیل و ثبت نهایی شده است.
            </p>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed flex items-start gap-2">
              <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                پاسخ‌های انتخاب‌شده و مرور سؤال‌به‌سؤال فقط تا پایان همان نشست مرورگر در دسترس هستند و پس از بستن نشست به‌صورت دائمی ذخیره یا بازیابی نمی‌شوند.
              </span>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={restartToModeSelector}
              className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-3 px-5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              شروع دوباره آزمون
            </button>
            <Link
              href={backHref}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium py-3 px-5 text-sm transition-colors"
            >
              بازگشت به فهرست آزمون‌ها
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // 3. Submitted Scorecard (Active-Session Exam) or Completed Scorecard (Practice Mode)
  const scorecardData: {
    result: CompletedPackageResult;
    canReviewAnswers: boolean;
    answersForBreakdown: Record<string, number> | undefined;
    isExamSession: boolean;
  } | null =
    examState.status === "submitted" && examState.view === "scorecard"
      ? {
          result: examState.result,
          canReviewAnswers: true,
          answersForBreakdown: examState.reviewAnswers,
          isExamSession: true,
        }
      : practiceState.status === "completed" && practiceState.view === "scorecard"
        ? {
            result: practiceState.result,
            canReviewAnswers: Boolean(practiceState.result.answers),
            answersForBreakdown: practiceState.result.answers,
            isExamSession: false,
          }
        : null;

  if (scorecardData) {
    const { result, canReviewAnswers, answersForBreakdown, isExamSession } = scorecardData;
    const resultMode: QuizMode = result.mode ?? "practice";
    const isExamResult = isExamSession || resultMode === "exam";

    const detailedScore = answersForBreakdown
      ? calculateDetailedQuizScore({
          questions,
          selectedAnswers: answersForBreakdown,
          mode: resultMode,
          subjects: SUBJECTS,
        })
      : null;

    const weightedPercentage =
      detailedScore?.isMultiSubject && detailedScore.weightedPercentage !== null
        ? detailedScore.weightedPercentage
        : null;
    const displayWeightedAsPrimary =
      isExamResult && weightedPercentage !== null;
    const headlinePercentage = displayWeightedAsPrimary
      ? weightedPercentage
      : result.percentage;

    return (
      <div className="max-w-2xl mx-auto space-y-6">
        {warningBanner}
        {user?.profileCompleted && syncState === "error" && syncError && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900"
          >
            <span>
              نتیجه در این دستگاه ذخیره شد، اما همگام‌سازی ابری با خطا مواجه شد: {syncError}
            </span>
            <button
              type="button"
              onClick={() => void syncNow()}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
            >
              تلاش مجدد
            </button>
          </div>
        )}
        <div className="card-surface p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium text-[#2563EB]">{categoryTitle}</p>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    isExamResult
                      ? "bg-amber-50 text-amber-800 border border-amber-200"
                      : "bg-[#EFF6FF] text-[#1E40AF] border border-blue-200"
                  }`}
                >
                  {isExamResult ? "حالت آزمون" : "حالت تمرین"}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A]">
                کارنامه {packageTitle}
              </h1>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
              <Award className="w-6 h-6" aria-hidden="true" />
            </div>
          </div>

          {isExamResult && result.timedOut && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs sm:text-sm text-amber-900">
              زمان تعیین‌شده برای این آزمون به پایان رسید و پاسخ‌های شما به‌صورت خودکار ثبت شدند.
            </div>
          )}

          <div className="rounded-2xl bg-[#EFF6FF] border border-blue-200 p-5 text-center space-y-1.5">
            <p className="text-xs text-[#1E40AF] font-medium">
              {displayWeightedAsPrimary
                ? "درصد کل با احتساب ضرایب رسمی کنکور و نمره منفی یک‌سوم"
                : isExamResult
                  ? "درصد نهایی (با احتساب نمره منفی یک‌سوم)"
                  : "درصد نهایی (بدون نمره منفی)"}
            </p>
            <p
              dir="ltr"
              className="text-4xl font-extrabold text-[#1E40AF] inline-block tabular-nums"
            >
              {formatSignedPercentageFa(headlinePercentage)}
            </p>
            {displayWeightedAsPrimary && (
              <p className="text-xs text-slate-600 pt-1">
                درصد خام کل (بدون اعمال ضرایب):{" "}
                <span dir="ltr" className="inline-block tabular-nums font-bold text-[#0F172A]">
                  {formatSignedPercentageFa(result.percentage)}
                </span>
              </p>
            )}
            {!isExamResult && weightedPercentage !== null && (
              <p className="text-xs text-slate-600 pt-1">
                میانگین وزن‌دار با ضرایب کنکور (بدون نمره منفی):{" "}
                <span dir="ltr" className="inline-block tabular-nums font-bold text-[#0F172A]">
                  {formatSignedPercentageFa(weightedPercentage)}
                </span>
              </p>
            )}
          </div>

          <p className="text-sm sm:text-base text-slate-700 leading-relaxed bg-slate-50 rounded-xl p-4 border border-slate-200/70">
            {getEncouragingMessage(headlinePercentage, effectiveFirstName)}
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 p-3.5 text-center">
              <p className="text-xs text-slate-500">کل سوالات</p>
              <p className="text-lg font-bold text-[#0F172A] mt-1">
                {toPersianNumber(questions.length)}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-center">
              <p className="text-xs text-[#16A34A]">پاسخ صحیح</p>
              <p className="text-lg font-bold text-[#16A34A] mt-1">
                {toPersianNumber(result.correctCount)}
              </p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5 text-center">
              <p className="text-xs text-[#DC2626]">پاسخ نادرست</p>
              <p className="text-lg font-bold text-[#DC2626] mt-1">
                {toPersianNumber(result.incorrectCount)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-center">
              <p className="text-xs text-slate-600">بی‌پاسخ</p>
              <p className="text-lg font-bold text-slate-700 mt-1">
                {toPersianNumber(result.unansweredCount)}
              </p>
            </div>
          </div>

          {detailedScore?.isMultiSubject && (
            <section
              aria-labelledby="subject-breakdown-heading"
              className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <h2
                  id="subject-breakdown-heading"
                  className="text-sm font-bold text-[#0F172A]"
                >
                  نتیجه به تفکیک درس
                </h2>
                <span className="text-[11px] text-slate-500">
                  {isExamResult
                    ? "با احتساب نمره منفی یک‌سوم و ضریب رسمی"
                    : "بدون نمره منفی و با ضریب رسمی"}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {detailedScore.subjectBreakdown.map((subj) => (
                  <div
                    key={subj.subject}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#0F172A]">{subj.nameFa}</span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#EFF6FF] text-[#1E40AF]">
                          {subj.coefficient !== null
                            ? `ضریب ${toPersianNumber(subj.coefficient)}`
                            : "ضریب ثبت‌نشده"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {toPersianNumber(subj.correctCount)} صحیح ·{" "}
                        {toPersianNumber(subj.incorrectCount)} غلط ·{" "}
                        {toPersianNumber(subj.unansweredCount)} بی‌پاسخ (از{" "}
                        {toPersianNumber(subj.totalQuestions)})
                      </p>
                    </div>

                    <span
                      dir="ltr"
                      className={`inline-block tabular-nums font-extrabold text-sm sm:text-base ${
                        subj.percentage > 0
                          ? "text-[#16A34A]"
                          : subj.percentage < 0
                            ? "text-[#DC2626]"
                            : "text-slate-700"
                      }`}
                    >
                      {formatSignedPercentageFa(subj.percentage)}
                    </span>
                  </div>
                ))}
              </div>

              {detailedScore.missingCoefficientSubjects.length > 0 && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  برخی دروس این آزمون فاقد ضریب رسمی ثبت‌شده هستند و در محاسبه درصد وزن‌دار لحاظ نشده‌اند.
                </p>
              )}
            </section>
          )}

          {isExamResult && result.durationSeconds !== undefined && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
              <span>مدت تعیین‌شده آزمون: {formatDurationFa(result.durationSeconds)}</span>
              {result.elapsedSeconds !== undefined && (
                <span>زمان صرف‌شده: {formatDurationFa(result.elapsedSeconds)}</span>
              )}
            </div>
          )}

          {isExamSession && (
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-xs text-slate-600 leading-relaxed">
              مرور پاسخ‌ها فقط در همین نشست فعال مرورگر در دسترس است و با بستن مرورگر به‌صورت خودکار پاک می‌شود.
            </div>
          )}

          {!canReviewAnswers && !isExamResult && (
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-xs text-slate-600 leading-relaxed">
              جزئیات پاسخ‌های این نوبت قدیمی ذخیره نشده است؛ برای مرور سؤال‌به‌سؤال، آزمون را دوباره شروع کنید.
            </div>
          )}

          <div className="flex flex-col sm:flex-row flex-wrap items-center gap-3 pt-2">
            {canReviewAnswers && (
              <Link
                href={`/quiz/${packageId}/review`}
                className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-[#2563EB] bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] font-semibold py-3 px-5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Eye className="w-4 h-4" aria-hidden="true" />
                مرور پاسخ‌ها
              </Link>
            )}
            <button
              type="button"
              onClick={restartToModeSelector}
              className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-3 px-5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              شروع دوباره آزمون
            </button>
            <Link
              href={backHref}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium py-3 px-5 text-sm transition-colors"
            >
              بازگشت به فهرست آزمون‌ها
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // 4. Active Question View (Exam In Progress, Practice In Progress, or Session Review)
  const isReviewMode = isExamReview || isPracticeReview;
  const selectedAnswers: Record<string, number> =
    examState.status === "in_progress"
      ? examState.session.selectedAnswers
      : examState.status === "submitted"
        ? examState.reviewAnswers
        : practiceState.status === "in_progress"
          ? practiceState.selectedAnswers
          : practiceState.status === "completed"
            ? practiceState.result.answers ?? {}
            : {};

  const remainingSeconds =
    examState.status === "in_progress" ? examState.remainingSeconds : 0;

  const currentQuestion = questions[activeIndex];
  const answeredCount = Object.keys(selectedAnswers).length;
  const remainingCount = questions.length - answeredCount;
  const selectedOption = selectedAnswers[currentQuestion.id];
  const isAnswered = selectedOption !== undefined;

  // Immediate evaluation & explanations are shown ONLY in Practice Mode (after answering) or Review Mode (after submission).
  // In Exam Mode before submission, neither correctness nor explanations nor question-specific sources are revealed.
  const revealQuestionFeedback = isReviewMode || (isPracticeRunning && isAnswered);
  const revealQuestionMetadata = !isExamRunning;
  const optionsLocked = isReviewMode || (isPracticeRunning && isAnswered);

  const isLowTime = isExamRunning && remainingSeconds <= 300;
  const isCriticalTime = isExamRunning && remainingSeconds <= 60;

  function handleSelectOption(optionIdx: number) {
    if (optionsLocked) return;
    if (isExamRunning) {
      selectExamOption(currentQuestion.id, optionIdx);
    } else if (isPracticeRunning) {
      selectPracticeOption(currentQuestion.id, optionIdx);
    }
  }

  function handleClearCurrentAnswer() {
    if (!isExamRunning || selectedOption === undefined) return;
    clearExamOption(currentQuestion.id);
  }

  function handleReturnToScorecard() {
    if (isExamReview) {
      setExamSubmittedView("scorecard");
    } else if (isPracticeReview) {
      setPracticeCompletedView("scorecard");
    }
  }

  function handleRequestFinish() {
    if (isReviewMode) {
      handleReturnToScorecard();
      return;
    }
    if (isExamRunning) {
      setConfirmSubmitOpen(true);
      return;
    }
    finalizePractice();
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {warningBanner}
      {/* Top Status Bar */}
      <div className="card-surface p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#2563EB]">{categoryTitle}</p>
          <h1 className="text-base sm:text-lg font-bold text-[#0F172A]">
            {packageTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs sm:text-sm">
          {isExamRunning && (
            <div
              aria-label="زمان باقی‌مانده آزمون"
              aria-live="off"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border ${
                isCriticalTime
                  ? "bg-red-50 text-[#DC2626] border-red-200 animate-pulse"
                  : isLowTime
                    ? "bg-amber-50 text-amber-800 border-amber-200"
                    : "bg-slate-900 text-white border-slate-900"
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span dir="ltr" className="tabular-nums">
                {formatCountdownClock(remainingSeconds)}
              </span>
            </div>
          )}

          {isReviewMode && (
            <button
              type="button"
              onClick={handleReturnToScorecard}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] font-semibold border border-blue-200 transition-colors"
            >
              بازگشت به کارنامه
            </button>
          )}

          <span className="px-3 py-1.5 rounded-xl bg-[#EFF6FF] text-[#1E40AF] font-semibold">
            سوال {toPersianNumber(activeIndex + 1)} از {toPersianNumber(questions.length)}
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-medium">
            {toPersianNumber(remainingCount)} سوال {isExamRunning ? "بی‌پاسخ" : "باقی‌مانده"}
          </span>
        </div>
      </div>

      {/* Question Card */}
      <QuestionCardContent
        question={currentQuestion}
        selectedOption={selectedOption}
        revealFeedback={revealQuestionFeedback}
        interactive={!optionsLocked}
        isExamRunning={isExamRunning}
        onSelectOption={handleSelectOption}
        headerSlot={
          <div className="flex flex-wrap items-center justify-between gap-2">
            {revealQuestionMetadata ? (
              <span className="text-xs text-slate-500">
                {currentQuestion.chapter} • {currentQuestion.topic}
              </span>
            ) : (
              <span className="text-xs font-medium text-slate-500">
                حالت آزمون • امکان تغییر یا حذف انتخاب تا ثبت نهایی
              </span>
            )}

            <div className="flex items-center gap-2">
              {revealQuestionMetadata && (
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    currentQuestion.type === "official"
                      ? "bg-amber-50 text-amber-800 border border-amber-200"
                      : "bg-[#EFF6FF] text-[#1E40AF] border border-blue-200"
                  }`}
                >
                  {currentQuestion.type === "official"
                    ? formatOfficialExamBadge(
                        currentQuestion.examYear,
                        currentQuestion.examSession
                      )
                    : "تألیفی"}
                </span>
              )}

              {isReviewMode && !isAnswered && (
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                  بی‌پاسخ
                </span>
              )}

              <button
                type="button"
                onClick={() => setReportingQuestionId(currentQuestion.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-slate-600 bg-slate-100 hover:bg-amber-50 hover:text-amber-700 border border-slate-200 hover:border-amber-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                <span>گزارش</span>
              </button>
            </div>
          </div>
        }
        afterOptionsSlot={
          isExamRunning && isAnswered ? (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleClearCurrentAnswer}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                <span>حذف انتخاب (بی‌پاسخ گذاشتن این سؤال)</span>
              </button>
            </div>
          ) : null
        }
        footerSlot={
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={activeIndex === 0}
              onClick={() => navigateToQuestion(activeIndex - 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
              سوال قبلی
            </button>

            <p className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-400 select-none">
              <span>میان‌بر:</span>
              <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-[10px] text-slate-500">
                ←
              </kbd>
              <span>سوال بعدی</span>
              <span aria-hidden="true">·</span>
              <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-[10px] text-slate-500">
                →
              </kbd>
              <span>سوال قبلی</span>
            </p>

            {activeIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => navigateToQuestion(activeIndex + 1)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] px-5 py-2.5 text-sm font-semibold text-white transition-colors"
              >
                سوال بعدی
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRequestFinish}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] hover:bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
              >
                {isReviewMode ? "بازگشت به کارنامه" : "پایان آزمون و مشاهده کارنامه"}
              </button>
            )}
          </div>
        }
      />

      {/* Question Number Navigator */}
      <div className="card-surface p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>نمای کلی سوالات ({toPersianNumber(answeredCount)} پاسخ‌داده‌شده)</span>
          <button
            type="button"
            onClick={handleRequestFinish}
            className="text-[#2563EB] hover:underline font-semibold"
          >
            {isReviewMode ? "بازگشت به کارنامه" : "ثبت نهایی و مشاهده کارنامه"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {questions.map((q, idx) => {
            const ans = selectedAnswers[q.id];
            const isCurrent = idx === activeIndex;
            let pillClass = "bg-slate-100 text-slate-600 border-slate-200";
            if (ans !== undefined) {
              if (isExamRunning) {
                pillClass = "bg-[#EFF6FF] text-[#1E40AF] border-blue-300";
              } else {
                pillClass =
                  ans === q.correctIndex
                    ? "bg-emerald-100 text-[#16A34A] border-emerald-300"
                    : "bg-red-100 text-[#DC2626] border-red-300";
              }
            }
            if (isCurrent) {
              pillClass += " ring-2 ring-[#2563EB] ring-offset-1";
            }

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => navigateToQuestion(idx)}
                aria-label={`رفتن به سوال ${idx + 1}`}
                className={`w-9 h-9 rounded-lg border text-xs font-bold transition-all ${pillClass}`}
              >
                {toPersianNumber(idx + 1)}
              </button>
            );
          })}
        </div>
      </div>

      {reportingQuestionId && (
        <QuestionReportModal
          questionId={reportingQuestionId}
          packageId={packageId}
          onClose={() => setReportingQuestionId(null)}
        />
      )}

      <ConfirmModal
        open={confirmSubmitOpen}
        onClose={() => {
          if (!isSubmitting) setConfirmSubmitOpen(false);
        }}
        onConfirm={() => finalizeExam(false)}
        loading={isSubmitting}
        title="ثبت نهایی آزمون"
        confirmLabel="ثبت نهایی و مشاهده کارنامه"
        cancelLabel="ادامه آزمون"
        description={
          <div className="space-y-2.5">
            <p>
              آیا از ثبت نهایی پاسخ‌ها و پایان آزمون مطمئن هستید؟ پس از ثبت نهایی امکان تغییر پاسخ‌ها وجود ندارد و درصد با احتساب نمره منفی یک‌سوم محاسبه می‌شود.
            </p>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 grid grid-cols-2 gap-2 text-xs text-slate-700">
              <span>پاسخ‌داده‌شده: {toPersianNumber(answeredCount)} سؤال</span>
              <span>بی‌پاسخ: {toPersianNumber(remainingCount)} سؤال</span>
              <span className="col-span-2">
                زمان باقی‌مانده:{" "}
                <strong dir="ltr" className="inline-block tabular-nums">
                  {formatCountdownClock(remainingSeconds)}
                </strong>
              </span>
            </div>
          </div>
        }
      />
    </div>
  );
}
