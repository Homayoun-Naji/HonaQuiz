"use client";

import { useId } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Clock,
  GraduationCap,
  PlayCircle,
  ShieldCheck,
} from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import { PackageOfflineBadge } from "@/components/PackageOfflineBadge";
import {
  clampExamDurationSeconds,
  formatDurationFa,
  getExamDurationBounds,
} from "@/lib/quiz-session";

interface QuizModeSelectorProps {
  packageId?: string;
  packageTitle: string;
  categoryTitle: string;
  backHref: string;
  questionCount: number;
  isConfiguringExam: boolean;
  durationSeconds: number;
  onOpenExamConfig: () => void;
  onCloseExamConfig: () => void;
  onDurationChange: (durationSeconds: number) => void;
  onStartPractice: () => void;
  onStartExam: (durationSeconds: number) => void;
}

export function QuizModeSelector({
  packageId,
  packageTitle,
  categoryTitle,
  backHref,
  questionCount,
  isConfiguringExam,
  durationSeconds,
  onOpenExamConfig,
  onCloseExamConfig,
  onDurationChange,
  onStartPractice,
  onStartExam,
}: QuizModeSelectorProps) {
  const sliderId = useId();
  const bounds = getExamDurationBounds(questionCount);
  const safeDuration = clampExamDurationSeconds(durationSeconds, questionCount);
  const secondsPerQuestion = Math.round(safeDuration / Math.max(1, questionCount));

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#2563EB] hover:underline"
        >
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          بازگشت به فهرست آزمون‌ها
        </Link>
      </div>

      {/* Package Context Card */}
      <div className="card-surface p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#2563EB]">{categoryTitle}</p>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F172A]">
            {packageTitle}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {packageId && <PackageOfflineBadge packageId={packageId} />}
          <div className="inline-flex items-center gap-2 rounded-xl bg-[#EFF6FF] border border-blue-200 px-3.5 py-2 text-xs sm:text-sm font-bold text-[#1E40AF]">
            <span>{toPersianNumber(questionCount)} سؤال چهارگزینه‌ای</span>
          </div>
        </div>
      </div>

      {/* Mode Selection Cards */}
      <section aria-labelledby="quiz-mode-heading" className="space-y-3">
        <h2
          id="quiz-mode-heading"
          className="text-sm sm:text-base font-bold text-[#0F172A]"
        >
          حالت اجرای آزمون را انتخاب کنید:
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Practice Mode */}
          <button
            type="button"
            onClick={onStartPractice}
            className="group text-right card-surface p-5 sm:p-6 hover:border-[#2563EB] hover:shadow-md transition-all flex flex-col justify-between gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
                    <BookOpen className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A] group-hover:text-[#2563EB] transition-colors">
                    تمرین
                  </h3>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700">
                  بدون زمان‌بندی
                </span>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                پس از پاسخ به هر سؤال، درستی پاسخ و توضیحات آن را مشاهده کنید.
              </p>

              <ul className="space-y-1 text-[11px] sm:text-xs text-slate-500">
                <li>• ارزیابی فوری و نمایش پاسخ تشریحی</li>
                <li>• بدون محدودیت زمانی و بدون نمره منفی</li>
              </ul>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs sm:text-sm font-bold text-[#2563EB]">
              <span>شروع حالت تمرین</span>
              <PlayCircle
                className="w-4 h-4 transition-transform group-hover:-translate-x-0.5"
                aria-hidden="true"
              />
            </div>
          </button>

          {/* Exam Mode */}
          <button
            type="button"
            aria-pressed={isConfiguringExam}
            onClick={onOpenExamConfig}
            className={`group text-right rounded-2xl border p-5 sm:p-6 transition-all flex flex-col justify-between gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
              isConfiguringExam
                ? "border-[#2563EB] bg-[#EFF6FF]/40 ring-2 ring-[#2563EB]/20 shadow-md"
                : "border-slate-200/80 bg-white shadow-sm hover:border-[#2563EB] hover:shadow-md"
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-[#1E40AF] flex items-center justify-center shrink-0">
                    <GraduationCap className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A] group-hover:text-[#1E40AF] transition-colors">
                    آزمون
                  </h3>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  نمره منفی یک‌سوم
                </span>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                در شرایط آزمون پاسخ دهید؛ نتیجه و پاسخ‌های صحیح پس از ثبت نهایی نمایش داده می‌شوند.
              </p>

              <ul className="space-y-1 text-[11px] sm:text-xs text-slate-500">
                <li>• امکان تغییر پاسخ یا بی‌پاسخ گذاشتن تا ثبت نهایی</li>
                <li>• تایمر شمارش معکوس قابل تنظیم برای این آزمون</li>
              </ul>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs sm:text-sm font-bold text-[#1E40AF]">
              <span>{isConfiguringExam ? "تنظیم زمان در بخش پایین" : "انتخاب و تنظیم زمان آزمون"}</span>
              <Clock className="w-4 h-4" aria-hidden="true" />
            </div>
          </button>
        </div>
      </section>

      {/* Per-Exam Duration Configuration */}
      {isConfiguringExam && (
        <section
          aria-labelledby="exam-config-heading"
          className="card-surface p-5 sm:p-7 space-y-5 border-[#2563EB]/40"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h3
                  id="exam-config-heading"
                  className="text-sm sm:text-base font-bold text-[#0F172A]"
                >
                  تنظیم مدت‌زمان آزمون
                </h3>
                <p className="text-xs text-slate-500">
                  این تنظیم فقط برای همین نوبت آزمون اعمال می‌شود.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#EFF6FF] border border-blue-200 px-3.5 py-2 text-center">
              <p className="text-[11px] text-[#1E40AF] font-medium">مدت انتخاب‌شده</p>
              <p className="text-sm sm:text-base font-extrabold text-[#1E40AF]">
                {formatDurationFa(safeDuration)}
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={sliderId}
                className="text-xs sm:text-sm font-semibold text-[#0F172A]"
              >
                زمان کل آزمون ({toPersianNumber(questionCount)} سؤال):
              </label>
              <span className="text-xs text-slate-600">
                میانگین {formatDurationFa(secondsPerQuestion)} به ازای هر سؤال
              </span>
            </div>

            <input
              id={sliderId}
              type="range"
              min={bounds.minSeconds}
              max={bounds.maxSeconds}
              step={bounds.stepSeconds}
              value={safeDuration}
              aria-valuetext={formatDurationFa(safeDuration)}
              onChange={(e) => {
                onDurationChange(
                  clampExamDurationSeconds(Number(e.target.value), questionCount)
                );
              }}
              className="w-full h-2.5 rounded-lg bg-slate-200 accent-[#2563EB] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
            />

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[11px] sm:text-xs text-slate-500">
              <span className="whitespace-nowrap">حداقل: {formatDurationFa(bounds.minSeconds)}</span>
              <button
                type="button"
                onClick={() => onDurationChange(bounds.defaultSeconds)}
                className="text-[#2563EB] hover:underline font-medium whitespace-nowrap"
              >
                پیش‌فرض ({formatDurationFa(bounds.defaultSeconds)})
              </button>
              <span className="whitespace-nowrap">حداکثر: {formatDurationFa(bounds.maxSeconds)}</span>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
            <ShieldCheck
              className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p>
              بازه مجاز بر اساس تعداد سؤالات این بسته (۳۰ تا ۱۲۰ ثانیه برای هر سؤال) محاسبه شده است.
              پیشنهاد پیش‌فرض برابر با ۶۰ ثانیه به ازای هر سؤال است.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onStartExam(safeDuration)}
              className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-bold py-3 px-5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <span>شروع آزمون ({formatDurationFa(safeDuration)})</span>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onCloseExamConfig}
              className="w-full sm:w-auto rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium py-3 px-5 text-sm transition-colors"
            >
              بازگشت
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
