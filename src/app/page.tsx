import Link from "next/link";
import { ArrowLeft, BookOpen, CheckCircle2, GraduationCap, Search, Sparkles } from "lucide-react";
import { SUBJECTS, GRADE_LABELS, toPersianNumber } from "@/data/curriculum";
import { GreetingBanner } from "@/components/GreetingBanner";

export default function HomePage() {
  return (
    <div className="space-y-12">
      {/* Hero Section */}
      <section className="rounded-3xl bg-gradient-to-bl from-[#2563EB] to-[#1E40AF] text-white p-5 sm:p-10 lg:p-12 shadow-lg">
        <div className="max-w-3xl space-y-5">
          <GreetingBanner />

          <h1 className="text-2xl sm:text-4xl font-extrabold leading-snug">
            تمرین هوشمند و دقیق تست‌های تخصصی کنکور علوم انسانی
          </h1>

          <p className="text-blue-100 text-sm sm:text-base leading-relaxed">
            در <strong className="text-white">HonaQuiz | هُنا کوئیز</strong> بدون نیاز به ثبت‌نام و در محیطی آرام و استاندارد، درس به درس و پایه به پایه بر اساس کتاب‌های درسی رسمی آموزش و پرورش تمرین کنید و بلافاصله پاسخ تشریحی هر تست را ببینید.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/subjects"
              className="inline-flex items-center gap-2 rounded-xl bg-white text-[#1E40AF] hover:bg-blue-50 font-bold px-5 py-3 text-sm transition-colors shadow-sm"
            >
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              شروع تمرین دروس تخصصی
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/konkur"
              className="inline-flex items-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 font-semibold px-5 py-3 text-sm transition-colors"
            >
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
              سراسری ۱۰ سال اخیر
            </Link>
            <Link
              href="/explore"
              className="inline-flex items-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 font-semibold px-5 py-3 text-sm transition-colors"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
              جستجو در بانک سوالات
            </Link>
          </div>
        </div>
      </section>

      {/* Highlights */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card-surface p-5 space-y-2">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="font-bold text-base text-[#0F172A]">بازخورد فوری و تشریحی</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            بلافاصله پس از انتخاب گزینه، درستی یا نادرستی پاسخ به همراه توضیح علمی دقیق نمایش داده می‌شود.
          </p>
        </div>

        <div className="card-surface p-5 space-y-2">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <BookOpen className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="font-bold text-base text-[#0F172A]">منطبق با کتاب درسی رسمی</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            تمامی ۱۰ درس تخصصی رشته انسانی به تفکیک پایه‌های دهم، یازدهم و دوازدهم دسته‌بندی شده‌اند.
          </p>
        </div>

        <div className="card-surface p-5 space-y-2">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="font-bold text-base text-[#0F172A]">بدون ثبت‌نام و حواس‌پرتی</h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            کارنامه‌های شما فقط در مرورگر خودتان ذخیره می‌شوند و بدون حساب کاربری می‌توانید بلافاصله تست بزنید.
          </p>
        </div>
      </section>

      {/* Subjects Grid */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#0F172A]">
              دروس تخصصی رشته علوم انسانی
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              درس مورد نظر خود را انتخاب کنید تا به بسته‌های ۲۵ سوالی هر پایه دسترسی داشته باشید.
            </p>
          </div>
          <Link
            href="/subjects"
            className="text-sm font-semibold text-[#2563EB] hover:text-[#1E40AF] shrink-0"
          >
            مشاهده همه دروس
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {SUBJECTS.map((subject) => (
            <Link
              key={subject.slug}
              href={`/subjects/${subject.slug}`}
              className="group card-surface p-5 hover:border-[#2563EB] hover:shadow-md transition-all flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-base text-[#0F172A] group-hover:text-[#2563EB] transition-colors">
                    {subject.nameFa}
                  </h3>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#EFF6FF] text-[#1E40AF]">
                    ضریب {toPersianNumber(subject.coefficient)}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {subject.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <div className="flex items-center gap-1.5">
                  {subject.grades.map((g) => (
                    <span
                      key={g}
                      className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-medium"
                    >
                      {GRADE_LABELS[g]}
                    </span>
                  ))}
                </div>
                <span className="text-xs font-semibold text-[#2563EB] inline-flex items-center gap-1">
                  انتخاب پایه
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
