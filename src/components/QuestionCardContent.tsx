"use client";

import type { ReactNode } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { QuestionImageGallery } from "@/components/QuestionImageGallery";
import { TextbookSourceNotice } from "@/components/TextbookSourceNotice";
import { RichMathText } from "@/components/math/RichMathText";
import { shouldUseMathLayout } from "@/lib/math";
import type { Question } from "@/types/quiz";

const OPTION_LETTERS = ["۱", "۲", "۳", "۴"];

export interface QuestionCardContentProps {
  question: Question;
  selectedOption?: number;
  revealFeedback: boolean;
  interactive?: boolean;
  isExamRunning?: boolean;
  showSelectionPrefixInReview?: boolean;
  onSelectOption?: (optionIdx: number) => void;
  headerSlot?: ReactNode;
  betweenGalleryAndOptionsSlot?: ReactNode;
  afterOptionsSlot?: ReactNode;
  footerSlot?: ReactNode;
  className?: string;
}

/**
 * Canonical student-facing question renderer shared across QuizRunner,
 * QuizReviewClient, and the Admin Question Studio live preview.
 */
export function QuestionCardContent({
  question,
  selectedOption,
  revealFeedback,
  interactive = false,
  isExamRunning = false,
  showSelectionPrefixInReview = false,
  onSelectOption,
  headerSlot,
  betweenGalleryAndOptionsSlot,
  afterOptionsSlot,
  footerSlot,
  className = "",
}: QuestionCardContentProps) {
  const isMathQuestion = shouldUseMathLayout(question.subject);
  const contentLayout = isMathQuestion ? "math" : "rtl";
  const optionsLocked = !interactive;

  return (
    <article className={`card-surface p-4 sm:p-7 space-y-5 ${className}`}>
      {headerSlot}

      <div className={isMathQuestion ? "text-left" : "text-right"}>
        <h2 className="text-base sm:text-lg font-bold text-[#0F172A] leading-loose">
          <RichMathText text={question.text} layout={contentLayout} />
        </h2>
      </div>

      <QuestionImageGallery
        questionId={question.id}
        images={question.images}
        placement="question"
        borderClassName="border-slate-200"
      />

      {betweenGalleryAndOptionsSlot}

      <div
        className="space-y-3"
        role={interactive ? "radiogroup" : "list"}
        aria-label="گزینه‌های سؤال"
      >
        {question.options.map((optionText, idx) => {
          const isSelected = selectedOption === idx;
          const isCorrect = question.correctIndex === idx;

          let containerStyle = interactive
            ? "border-slate-200 bg-white hover:border-[#2563EB] hover:bg-[#EFF6FF]/40 text-[#0F172A]"
            : "border-slate-200 bg-slate-50/70 text-slate-500";
          let badgeText: string | null = null;

          if (revealFeedback) {
            if (isCorrect && isSelected && showSelectionPrefixInReview) {
              containerStyle =
                "border-[#16A34A] bg-emerald-50 text-emerald-950 ring-1 ring-[#16A34A]";
              badgeText = "انتخاب شما · پاسخ صحیح";
            } else if (isCorrect) {
              containerStyle =
                "border-[#16A34A] bg-emerald-50 text-emerald-950 ring-1 ring-[#16A34A]";
              badgeText = "پاسخ صحیح";
            } else if (isSelected && !isCorrect) {
              containerStyle =
                "border-[#DC2626] bg-red-50 text-red-950 ring-1 ring-[#DC2626]";
              badgeText = showSelectionPrefixInReview
                ? "انتخاب شما · نادرست"
                : "پاسخ نادرست";
            } else {
              containerStyle = "border-slate-200 bg-slate-50/70 text-slate-500";
            }
          } else if (isExamRunning && isSelected) {
            containerStyle =
              "border-[#2563EB] bg-[#EFF6FF] text-[#1E40AF] ring-1 ring-[#2563EB]";
            badgeText = "انتخاب‌شده";
          }

          const inner = (
            <>
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <span
                  className={`w-7 h-7 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 mt-0.5 ${
                    isExamRunning && isSelected
                      ? "bg-[#2563EB] text-white"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {OPTION_LETTERS[idx]}
                </span>
                <div
                  className={`text-sm sm:text-base leading-relaxed flex-1 min-w-0 ${
                    isMathQuestion ? "text-left" : "text-right"
                  }`}
                >
                  <RichMathText text={optionText} layout={contentLayout} />
                </div>
              </div>

              {badgeText && (
                <span
                  dir="rtl"
                  className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 ${
                    revealFeedback
                      ? isCorrect
                        ? "text-[#16A34A]"
                        : "text-[#DC2626]"
                      : "text-[#1E40AF]"
                  }`}
                >
                  {revealFeedback ? (
                    isCorrect ? (
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-4 h-4" aria-hidden="true" />
                    )
                  ) : null}
                  <span>{badgeText}</span>
                </span>
              )}
            </>
          );

          if (interactive) {
            return (
              <button
                key={idx}
                type="button"
                disabled={optionsLocked}
                onClick={() => onSelectOption?.(idx)}
                aria-pressed={isSelected}
                dir={isMathQuestion ? "ltr" : "rtl"}
                className={`w-full rounded-xl border p-4 transition-all flex items-center justify-between gap-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  isMathQuestion ? "text-left" : "text-right"
                } ${containerStyle} ${
                  optionsLocked ? "cursor-default" : "cursor-pointer"
                }`}
              >
                {inner}
              </button>
            );
          }

          return (
            <div
              key={idx}
              role="listitem"
              dir={isMathQuestion ? "ltr" : "rtl"}
              className={`w-full rounded-xl border p-4 flex items-center justify-between gap-3 ${
                isMathQuestion ? "text-left" : "text-right"
              } ${containerStyle}`}
            >
              {inner}
            </div>
          );
        })}
      </div>

      {afterOptionsSlot}

      {revealFeedback && (
        <div className="rounded-xl bg-[#EFF6FF] border border-blue-200 p-4 text-xs sm:text-sm text-slate-700 leading-relaxed space-y-3">
          <div>
            <span className="font-bold text-[#1E40AF]">پاسخ تشریحی: </span>
            <RichMathText text={question.explanation} layout={contentLayout} />
          </div>
          <TextbookSourceNotice textbookSource={question.textbookSource} />
          <QuestionImageGallery
            questionId={question.id}
            images={question.images}
            placement="explanation"
            borderClassName="border-blue-200/80"
          />
        </div>
      )}

      {footerSlot}
    </article>
  );
}
