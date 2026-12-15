import Link from "next/link";
import { ArrowLeft, BookOpen } from "lucide-react";
import {
  GRADE_LABELS,
  SUBJECTS,
  SUBJECT_GRADE_CATEGORIES,
  toPersianNumber,
} from "@/data/curriculum";

export default function SubjectsPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
          انتخاب درس تخصصی
        </h1>
        <p className="text-sm text-slate-600">
          تمامی دروس تخصصی کنکور علوم انسانی به تفکیک پایه (دهم، یازدهم و دوازدهم) دسته‌بندی شده‌اند. ضرایب نمایش‌داده‌شده صرفاً جهت اطلاع بوده و در درصد آزمون تأثیری ندارند.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {SUBJECTS.map((subject) => {
          const categories = SUBJECT_GRADE_CATEGORIES.filter(
            (c) => c.subject === subject.slug
          );

          return (
            <div key={subject.slug} className="card-surface p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
                    <BookOpen className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="font-bold text-lg text-[#0F172A]">
                      {subject.nameFa}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {subject.description}
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#EFF6FF] text-[#1E40AF] shrink-0">
                  ضریب {toPersianNumber(subject.coefficient)}
                </span>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                {categories.map((cat) => (
                  <Link
                    key={cat.id}
                    href={`/subjects/${cat.subject}/${cat.grade}`}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-[#EFF6FF] hover:border-[#2563EB] hover:text-[#1E40AF] px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 transition-colors"
                  >
                    <span>پایه {GRADE_LABELS[cat.grade]}</span>
                    {cat.readyPackages.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-[#16A34A] text-[11px]">
                        {toPersianNumber(cat.readyPackages.length)} آماده
                      </span>
                    )}
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
