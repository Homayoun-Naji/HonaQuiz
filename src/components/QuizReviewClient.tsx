"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  Flag,
  Lock,
  MinusCircle,
  XCircle,
} from "lucide-react";
import type {
  Question,
  QuestionReviewStatus,
  ReviewFilter,
} from "@/types/quiz";
import { QuestionCardContent } from "@/components/QuestionCardContent";
import { QuestionReportModal } from "@/components/QuestionReportModal";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import {
  formatOfficialExamBadge,
  SUBJECTS,
  toPersianNumber,
} from "@/data/curriculum";
import {
  resolveQuizArrowNavigation,
  shouldHandleQuestionArrowShortcut,
} from "@/lib/keyboard-nav";
import {
  formatSignedPercentageFa,
  sanitizeRecoveredExamSession,
} from "@/lib/quiz-session";
import {
  resolveReviewPageAccess,
  type ReviewPageAccessState,
} from "@/lib/review-access";
import {
  buildReviewQuestionEntries,
  calculateDetailedQuizScore,
  countReviewEntries,
  filterReviewQuestionEntries,
} from "@/lib/scoring";
import {
  PROGRESS_UPDATED_EVENT,
  getCompletedResult,
  isAttemptFinalized,
  isForeignAuthenticatedStorage,
  readExamSessionReview,
  readStoredActiveExamSession,
} from "@/lib/storage";

interface QuizReviewClientProps {
  packageId: string;
  packageTitle: string;
  categoryTitle: string;
  backHref: string;
  questions: Question[];
}

const OPTION_LETTERS = ["۱", "۲", "۳", "۴"];

const REVIEW_FILTERS: Array<{ key: ReviewFilter; label: string }> = [
  { key: "all", label: "همه سوالات" },
  { key: "correct", label: "پاسخ‌های صحیح" },
  { key: "incorrect", label: "پاسخ‌های غلط" },
  { key: "unanswered", label: "سوالات بدون پاسخ" },
];

const SUBJECT_NAMES = new Map(SUBJECTS.map((s) => [s.slug, s.nameFa]));

function getStatusBadge(status: QuestionReviewStatus) {
  if (status === "correct") {
    return {
      label: "پاسخ صحیح",
      className: "bg-emerald-50 text-[#16A34A] border-emerald-200",
      Icon: CheckCircle2,
    };
  }
  if (status === "incorrect") {
    return {
      label: "پاسخ غلط",
      className: "bg-red-50 text-[#DC2626] border-red-200",
      Icon: XCircle,
    };
  }
  return {
    label: "بدون پاسخ",
    className: "bg-slate-100 text-slate-700 border-slate-200",
    Icon: MinusCircle,
  };
}

export function QuizReviewClient({
  packageId,
  packageTitle,
  categoryTitle,
  backHref,
  questions,
}: QuizReviewClientProps) {
  const { effectiveStorageOwnerId, authStorageReady } = useStudentAccount();
  const [hydrated, setHydrated] = useState(false);
  const [accessState, setAccessState] = useState<ReviewPageAccessState | null>(null);
  const [activeFilter, setActiveFilter] = useState<ReviewFilter>("all");
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(
    questions[0]?.id ?? null
  );
  const [reportingQuestionId, setReportingQuestionId] = useState<string | null>(null);
  const [trackedPackageId, setTrackedPackageId] = useState(packageId);

  if (trackedPackageId !== packageId) {
    setTrackedPackageId(packageId);
    setActiveFilter("all");
    setActiveQuestionId(questions[0]?.id ?? null);
    setReportingQuestionId(null);
  }

  const loadAccess = useCallback(() => {
    if (!authStorageReady || isForeignAuthenticatedStorage(effectiveStorageOwnerId)) {
      setHydrated(false);
      return;
    }
    const resolved = resolveReviewPageAccess(
      { packageId, questions },
      {
        readStoredActiveExamSession,
        sanitizeRecoveredExamSession,
        isAttemptFinalized,
        getCompletedResult,
        readExamSessionReview,
      }
    );
    setAccessState(resolved);
    setHydrated(true);
  }, [authStorageReady, effectiveStorageOwnerId, packageId, questions]);

  useEffect(() => {
    const timer = window.setTimeout(loadAccess, 0);
    window.addEventListener(PROGRESS_UPDATED_EVENT, loadAccess);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(PROGRESS_UPDATED_EVENT, loadAccess);
    };
  }, [loadAccess]);

  const entries = useMemo(() => {
    if (!accessState || accessState.status !== "available") return [];
    return buildReviewQuestionEntries(questions, accessState.answers);
  }, [accessState, questions]);

  const counts = useMemo(() => countReviewEntries(entries), [entries]);

  const filteredEntries = useMemo(
    () => filterReviewQuestionEntries(entries, activeFilter),
    [activeFilter, entries]
  );

  const detailedScore = useMemo(() => {
    if (!accessState || accessState.status !== "available") return null;
    return calculateDetailedQuizScore({
      questions,
      selectedAnswers: accessState.answers,
      mode: accessState.mode,
      subjects: SUBJECTS,
    });
  }, [accessState, questions]);

  const activeFilteredIndex = useMemo(() => {
    if (filteredEntries.length === 0) return -1;
    if (activeQuestionId) {
      const found = filteredEntries.findIndex(
        (entry) => entry.question.id === activeQuestionId
      );
      if (found !== -1) return found;
    }
    return 0;
  }, [activeQuestionId, filteredEntries]);

  const activeEntry =
    activeFilteredIndex >= 0 ? filteredEntries[activeFilteredIndex] : null;

  const activeFilteredIndexRef = useRef(activeFilteredIndex);
  useEffect(() => {
    activeFilteredIndexRef.current = activeFilteredIndex;
  }, [activeFilteredIndex]);

  const handleFilterChange = useCallback(
    (nextFilter: ReviewFilter) => {
      setActiveFilter(nextFilter);
      const nextEntries = filterReviewQuestionEntries(entries, nextFilter);
      if (nextEntries.length === 0) return;

      // Preserve the student's current question context if it belongs to the target filter.
      const stillVisible =
        activeQuestionId &&
        nextEntries.some((entry) => entry.question.id === activeQuestionId);
      if (!stillVisible) {
        setActiveQuestionId(nextEntries[0].question.id);
      }
    },
    [activeQuestionId, entries]
  );

  const navigateFiltered = useCallback(
    (nextFilteredIndex: number) => {
      if (filteredEntries.length === 0) return;
      const clamped = Math.max(
        0,
        Math.min(filteredEntries.length - 1, nextFilteredIndex)
      );
      setActiveQuestionId(filteredEntries[clamped].question.id);
    },
    [filteredEntries]
  );

  useEffect(() => {
    if (
      !hydrated ||
      accessState?.status !== "available" ||
      reportingQuestionId ||
      filteredEntries.length <= 1
    ) {
      return;
    }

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
        currentIndex: activeFilteredIndexRef.current,
        totalQuestions: filteredEntries.length,
      });

      if (nextIdx === null) return;

      e.preventDefault();
      navigateFiltered(nextIdx);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    accessState?.status,
    filteredEntries.length,
    hydrated,
    navigateFiltered,
    reportingQuestionId,
  ]);

  if (!hydrated || !accessState) {
    return (
      <div className="max-w-3xl mx-auto card-surface p-8 text-center text-sm text-slate-500">
        در حال بارگذاری صفحه مرور پاسخ‌ها...
      </div>
    );
  }

  if (accessState.status === "in_progress_locked") {
    return (
      <div className="max-w-2xl mx-auto card-surface p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#2563EB]">{categoryTitle}</p>
            <h1 className="text-lg sm:text-xl font-bold text-[#0F172A]">
              {packageTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pt-1">
              آزمون شما هنوز در حال اجراست و ثبت نهایی نشده است. برای جلوگیری از نمایش پاسخ‌های صحیح پیش از پایان آزمون، مرور سؤالات تنها پس از ثبت نهایی در دسترس است.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/quiz/${packageId}`}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-2.5 px-5 text-sm transition-colors"
          >
            بازگشت به آزمون فعال
          </Link>
          <Link
            href={backHref}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium py-2.5 px-5 text-sm transition-colors"
          >
            بازگشت به فهرست آزمون‌ها
          </Link>
        </div>
      </div>
    );
  }

  if (accessState.status === "exam_session_expired") {
    return (
      <div className="max-w-2xl mx-auto card-surface p-6 sm:p-8 space-y-6">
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
              در حالت آزمون، پاسخ‌های انتخاب‌شده و مرور سؤال‌به‌سؤال فقط تا پایان همان نشست مرورگر در دسترس هستند و پس از بستن نشست به‌صورت دائمی ذخیره یا بازیابی نمی‌شوند.
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/quiz/${packageId}`}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-2.5 px-5 text-sm transition-colors"
          >
            بازگشت به صفحه آزمون
          </Link>
          <Link
            href={backHref}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium py-2.5 px-5 text-sm transition-colors"
          >
            بازگشت به فهرست آزمون‌ها
          </Link>
        </div>
      </div>
    );
  }

  if (accessState.status === "legacy_no_answers") {
    return (
      <div className="max-w-2xl mx-auto card-surface p-6 sm:p-8 space-y-5">
        <div className="space-y-1 border-b border-slate-100 pb-4">
          <p className="text-xs font-medium text-[#2563EB]">{categoryTitle}</p>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A]">
            مرور پاسخ‌ها — {packageTitle}
          </h1>
        </div>

        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5 space-y-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
          <p className="font-bold text-[#0F172A]">
            جزئیات پاسخ‌های این نوبت قدیمی در حافظه مرورگر ذخیره نشده است.
          </p>
          <p>
            برای مشاهده مرور سؤال‌به‌سؤال و فیلتر پاسخ‌ها، می‌توانید به کارنامه بازگردید یا آزمون را دوباره در حالت تمرین اجرا کنید.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/quiz/${packageId}`}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-2.5 px-5 text-sm transition-colors"
          >
            بازگشت به کارنامه
          </Link>
          <Link
            href={backHref}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium py-2.5 px-5 text-sm transition-colors"
          >
            بازگشت به فهرست آزمون‌ها
          </Link>
        </div>
      </div>
    );
  }

  if (accessState.status === "not_completed") {
    return (
      <div className="max-w-2xl mx-auto card-surface p-6 sm:p-8 space-y-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#2563EB]">{categoryTitle}</p>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A]">
            {packageTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pt-1">
            هنوز نوبت تکمیل‌شده‌ای برای مرور در این بسته ثبت نشده است.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/quiz/${packageId}`}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-2.5 px-5 text-sm transition-colors"
          >
            شروع آزمون
          </Link>
          <Link
            href={backHref}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium py-2.5 px-5 text-sm transition-colors"
          >
            بازگشت به فهرست آزمون‌ها
          </Link>
        </div>
      </div>
    );
  }

  const isExamMode = accessState.mode === "exam";
  const showWeightedScore =
    Boolean(detailedScore?.isMultiSubject) &&
    detailedScore?.weightedPercentage !== null;

  const activeQuestion = activeEntry?.question ?? null;
  const statusBadge = activeEntry ? getStatusBadge(activeEntry.status) : null;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Top Review Header */}
      <div className="card-surface p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-medium text-[#2563EB]">{categoryTitle}</p>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  isExamMode
                    ? "bg-amber-50 text-amber-800 border border-amber-200"
                    : "bg-[#EFF6FF] text-[#1E40AF] border border-blue-200"
                }`}
              >
                {isExamMode ? "حالت آزمون" : "حالت تمرین"}
              </span>
            </div>
            <h1 className="text-lg sm:text-2xl font-extrabold text-[#0F172A] flex items-center gap-2">
              <Eye className="w-5 h-5 text-[#2563EB] shrink-0" aria-hidden="true" />
              <span>مرور پاسخ‌ها — {packageTitle}</span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/quiz/${packageId}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] font-semibold border border-blue-200 px-3.5 py-2 text-xs sm:text-sm transition-colors"
            >
              بازگشت به کارنامه
            </Link>
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-3.5 py-2 text-xs sm:text-sm transition-colors"
            >
              فهرست آزمون‌ها
            </Link>
          </div>
        </div>

        {/* Compact Score Summary */}
        {detailedScore && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            <div className="rounded-xl bg-[#EFF6FF] border border-blue-200 px-3 py-2.5 text-center">
              <p className="text-[11px] text-[#1E40AF] font-medium">
                {showWeightedScore
                  ? isExamMode
                    ? "درصد با ضرایب کنکور"
                    : "میانگین وزن‌دار تمرین"
                  : isExamMode
                    ? "درصد با نمره منفی"
                    : "درصد بدون نمره منفی"}
              </p>
              <p
                dir="ltr"
                className="text-base sm:text-lg font-extrabold text-[#1E40AF] tabular-nums mt-0.5"
              >
                {formatSignedPercentageFa(
                  showWeightedScore && detailedScore.weightedPercentage !== null
                    ? detailedScore.weightedPercentage
                    : detailedScore.percentage
                )}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-center">
              <p className="text-[11px] text-[#16A34A] font-medium">پاسخ صحیح</p>
              <p className="text-base sm:text-lg font-bold text-[#16A34A] mt-0.5">
                {toPersianNumber(detailedScore.correctCount)}
              </p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/70 px-3 py-2.5 text-center">
              <p className="text-[11px] text-[#DC2626] font-medium">پاسخ غلط</p>
              <p className="text-base sm:text-lg font-bold text-[#DC2626] mt-0.5">
                {toPersianNumber(detailedScore.incorrectCount)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center">
              <p className="text-[11px] text-slate-600 font-medium">بدون پاسخ</p>
              <p className="text-base sm:text-lg font-bold text-slate-700 mt-0.5">
                {toPersianNumber(detailedScore.unansweredCount)}
              </p>
            </div>
          </div>
        )}

        {accessState.isSessionScoped && (
          <p className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed">
            در حالت آزمون، مرور پاسخ‌ها فقط در همین نشست فعال مرورگر در دسترس است و پس از بستن نشست پاک می‌شود.
          </p>
        )}

        {/* Review Filters */}
        <div
          role="group"
          aria-label="فیلتر سؤالات مرور"
          className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100"
        >
          {REVIEW_FILTERS.map((filterItem) => {
            const isActive = activeFilter === filterItem.key;
            const count = counts[filterItem.key];
            return (
              <button
                key={filterItem.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleFilterChange(filterItem.key)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  isActive
                    ? "bg-[#2563EB] text-white border-[#2563EB] shadow-sm"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300"
                }`}
              >
                <span>{filterItem.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {toPersianNumber(count)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty Filter State */}
      {filteredEntries.length === 0 || !activeEntry || !activeQuestion ? (
        <div className="card-surface p-8 text-center space-y-3">
          <p className="text-sm sm:text-base font-bold text-[#0F172A]">
            هیچ سؤالی در این فیلتر وجود ندارد.
          </p>
          <p className="text-xs sm:text-sm text-slate-500">
            می‌توانید یکی دیگر از فیلترهای بالا را برای مشاهده سؤالات انتخاب کنید.
          </p>
          {activeFilter !== "all" && (
            <button
              type="button"
              onClick={() => handleFilterChange("all")}
              className="inline-flex items-center justify-center rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-4 py-2 text-xs sm:text-sm transition-colors"
            >
              نمایش همه سوالات
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Active Reviewed Question Card */}
          <QuestionCardContent
            question={activeQuestion}
            selectedOption={activeEntry.selectedIndex}
            revealFeedback={true}
            interactive={false}
            showSelectionPrefixInReview={true}
            headerSlot={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="px-2.5 py-1 rounded-lg bg-[#EFF6FF] text-[#1E40AF] font-bold">
                    سؤال {toPersianNumber(activeEntry.questionNumber)} از{" "}
                    {toPersianNumber(questions.length)}
                  </span>
                  {activeFilter !== "all" && (
                    <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 font-medium">
                      مورد {toPersianNumber(activeFilteredIndex + 1)} از{" "}
                      {toPersianNumber(filteredEntries.length)} در فیلتر
                    </span>
                  )}
                  {detailedScore?.isMultiSubject && (
                    <span className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">
                      {SUBJECT_NAMES.get(activeQuestion.subject) ?? activeQuestion.subject}
                    </span>
                  )}
                  <span>
                    {activeQuestion.chapter} • {activeQuestion.topic}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {statusBadge && (
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${statusBadge.className}`}
                    >
                      <statusBadge.Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{statusBadge.label}</span>
                    </span>
                  )}

                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      activeQuestion.type === "official"
                        ? "bg-amber-50 text-amber-800 border border-amber-200"
                        : "bg-[#EFF6FF] text-[#1E40AF] border border-blue-200"
                    }`}
                  >
                    {activeQuestion.type === "official"
                      ? formatOfficialExamBadge(
                          activeQuestion.examYear,
                          activeQuestion.examSession
                        )
                      : "تألیفی"}
                  </span>

                  <button
                    type="button"
                    onClick={() => setReportingQuestionId(activeQuestion.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-slate-600 bg-slate-100 hover:bg-amber-50 hover:text-amber-700 border border-slate-200 hover:border-amber-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                  >
                    <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>گزارش</span>
                  </button>
                </div>
              </div>
            }
            betweenGalleryAndOptionsSlot={
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5 text-xs sm:text-sm text-slate-700 flex flex-wrap items-center justify-between gap-2">
                <span>
                  پاسخ شما:{" "}
                  <strong className="text-[#0F172A]">
                    {activeEntry.selectedIndex !== undefined
                      ? `گزینه ${OPTION_LETTERS[activeEntry.selectedIndex]}`
                      : "بدون پاسخ"}
                  </strong>
                </span>
                <span>
                  پاسخ رسمی صحیح:{" "}
                  <strong className="text-[#16A34A]">
                    گزینه {OPTION_LETTERS[activeQuestion.correctIndex]}
                  </strong>
                </span>
              </div>
            }
            footerSlot={
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={activeFilteredIndex <= 0}
                  onClick={() => navigateFiltered(activeFilteredIndex - 1)}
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

                {activeFilteredIndex < filteredEntries.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => navigateFiltered(activeFilteredIndex + 1)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] px-5 py-2.5 text-sm font-semibold text-white transition-colors"
                  >
                    سوال بعدی
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                ) : (
                  <Link
                    href={`/quiz/${packageId}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] hover:bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
                  >
                    بازگشت به کارنامه
                  </Link>
                )}
              </div>
            }
          />

          {/* Filtered Question Number Navigator */}
          <div className="card-surface p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                نمای کلی سؤالات فیلترشده ({toPersianNumber(filteredEntries.length)} سؤال)
              </span>
              <Link
                href={`/quiz/${packageId}`}
                className="text-[#2563EB] hover:underline font-semibold"
              >
                بازگشت به کارنامه
              </Link>
            </div>

            <div className="flex flex-wrap gap-2">
              {filteredEntries.map((entry, idx) => {
                const isCurrent = entry.question.id === activeQuestion.id;
                let pillClass = "bg-slate-100 text-slate-600 border-slate-200";
                if (entry.status === "correct") {
                  pillClass = "bg-emerald-100 text-[#16A34A] border-emerald-300";
                } else if (entry.status === "incorrect") {
                  pillClass = "bg-red-100 text-[#DC2626] border-red-300";
                }
                if (isCurrent) {
                  pillClass += " ring-2 ring-[#2563EB] ring-offset-1";
                }

                return (
                  <button
                    key={entry.question.id}
                    type="button"
                    onClick={() => navigateFiltered(idx)}
                    aria-label={`رفتن به سؤال ${entry.questionNumber}`}
                    className={`w-9 h-9 rounded-lg border text-xs font-bold transition-all ${pillClass}`}
                  >
                    {toPersianNumber(entry.questionNumber)}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {reportingQuestionId && (
        <QuestionReportModal
          questionId={reportingQuestionId}
          packageId={packageId}
          onClose={() => setReportingQuestionId(null)}
        />
      )}
    </div>
  );
}
