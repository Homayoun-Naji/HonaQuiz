import Link from "next/link";
import { ArrowRight, CheckCircle2, ExternalLink, GraduationCap, Lock, PlayCircle } from "lucide-react";
import { KonkurOfflineAction } from "@/components/KonkurOfflineAction";
import { KONKUR_10_YEARS, toPersianNumber } from "@/data/curriculum";

export default function Konkur10YearsPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#2563EB] hover:underline"
        >
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          بازگشت به صفحه اصلی
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
              سراسری ۱۰ سال اخیر علوم انسانی
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
              مجموعه دفترچه‌های اختصاصی کنکور سراسری رشته علوم انسانی (سال‌های ۱۳۹۵ تا ۱۴۰۴) شامل هر دو نوبت اول و دوم در سال‌های دونوبتی (۱۴۰۲ تا ۱۴۰۴) بر اساس دفترچه‌ها و کلید رسمی سازمان سنجش.
            </p>
          </div>
          <a
            href={KONKUR_10_YEARS[0].sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#1E40AF]"
          >
            <span>مشاهده آرشیو منبع در ۳گام</span>
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
          </a>
        </div>
      </div>

      <div className="rounded-2xl border border-blue-200 bg-[#EFF6FF] p-4 text-xs sm:text-sm text-[#1E40AF] leading-relaxed">
        <strong>تعهد دقت علمی:</strong> تمامی سوالات بخش سراسری مستقیماً از دفترچه‌های رسمی سازمان سنجش و کلیدهای تاییدشده استخراج شده‌اند و آزمون‌های ویژه فرهنگیان از این فهرست جدا نگه داشته شده‌اند.
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {KONKUR_10_YEARS.map((exam) => {
          const isMultiSession = exam.sessionList.length > 1;
          const badgeLabel = isMultiSession
            ? `${toPersianNumber(exam.sessionList.length)} نوبت · ${toPersianNumber(exam.questionCount)} سوال`
            : `آماده (${toPersianNumber(exam.questionCount)} سوال)`;

          if (exam.isAvailable) {
            return (
              <div
                key={exam.id}
                className="card-surface p-5 flex flex-col justify-between gap-4 hover:border-[#2563EB]/60 transition-all"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#1E40AF]">
                      <GraduationCap className="w-4 h-4" aria-hidden="true" />
                      سال {toPersianNumber(exam.year)}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {badgeLabel}
                    </span>
                  </div>

                  <h2 className="font-bold text-base text-[#0F172A]">
                    {exam.title}
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">{exam.sessions}</p>
                </div>

                {isMultiSession ? (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <p className="text-[11px] font-semibold text-slate-500">
                      انتخاب نوبت آزمون:
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {exam.sessionList.map((session) => {
                        const isSecond = session.sessionCode === "s2";
                        return (
                          <div key={session.packageId} className="space-y-1.5">
                            <Link
                              href={`/quiz/${session.packageId}`}
                              className={`group flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                                isSecond
                                  ? "border-indigo-200 bg-indigo-50/60 text-indigo-800 hover:bg-indigo-100/80 hover:border-indigo-300"
                                  : "border-blue-200 bg-blue-50/70 text-[#1E40AF] hover:bg-blue-100 hover:border-blue-300"
                              }`}
                            >
                              <div className="flex flex-col gap-0.5 text-right">
                                <span className="flex items-center gap-1.5">
                                  <span>{session.shortLabel}</span>
                                  <span className="text-[11px] font-normal opacity-80">
                                    ({session.badgeText})
                                  </span>
                                </span>
                                {session.note && (
                                  <span className="text-[10px] font-normal opacity-75">
                                    {session.note}
                                  </span>
                                )}
                              </div>
                              <span className="inline-flex items-center gap-1.5 shrink-0">
                                <span className="rounded-md bg-white/80 px-2 py-0.5 text-[11px] font-medium">
                                  {toPersianNumber(session.questionCount)} سوال
                                </span>
                                <PlayCircle className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" />
                              </span>
                            </Link>
                            <KonkurOfflineAction packageId={session.packageId} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <Link
                      href={`/quiz/${exam.id}`}
                      className="group flex items-center justify-between text-xs font-semibold text-[#2563EB] hover:text-[#1E40AF]"
                    >
                      <span>شروع آزمون رسمی</span>
                      <PlayCircle className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" />
                    </Link>
                    <KonkurOfflineAction packageId={exam.id} />
                  </div>
                )}
              </div>
            );
          }

          return (
            <div
              key={exam.id}
              className="card-surface p-5 flex flex-col justify-between gap-4 opacity-85 bg-slate-50/70"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600">
                    <GraduationCap className="w-4 h-4" aria-hidden="true" />
                    سال {toPersianNumber(exam.year)}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-200 text-slate-600">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    در انتظار استخراج PDF
                  </span>
                </div>

                <h2 className="font-bold text-base text-slate-700">
                  {exam.title}
                </h2>
                <p className="text-xs text-slate-500">{exam.sessions}</p>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>فقط دروس تخصصی</span>
                <a
                  href={exam.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#2563EB] hover:underline font-medium"
                >
                  لینک منبع
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
