import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, BookMarked } from "lucide-react";
import {
  GRADE_LABELS,
  SUBJECTS,
  SUBJECT_GRADE_CATEGORIES,
  getSubjectBySlug,
  toPersianNumber,
} from "@/data/curriculum";

export function generateStaticParams() {
  return SUBJECTS.map((s) => ({ subject: s.slug }));
}

export default async function SubjectDetailPage({
  params,
}: {
  params: Promise<{ subject: string }>;
}) {
  const { subject: subjectSlug } = await params;
  const subject = getSubjectBySlug(subjectSlug);
  if (!subject) notFound();

  const categories = SUBJECT_GRADE_CATEGORIES.filter(
    (c) => c.subject === subject.slug
  );

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link
          href="/subjects"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#2563EB] hover:underline"
        >
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          بازگشت به فهرست دروس
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
              {subject.nameFa}
            </h1>
            <p className="text-sm text-slate-600 mt-1">{subject.description}</p>
          </div>
          <span className="px-3.5 py-1.5 rounded-full text-sm font-bold bg-[#EFF6FF] text-[#1E40AF]">
            ضریب کنکور: {toPersianNumber(subject.coefficient)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {categories.map((cat) => (
          <Link
            key={cat.id}
            href={`/subjects/${cat.subject}/${cat.grade}`}
            className="group card-surface p-6 hover:border-[#2563EB] hover:shadow-md transition-all flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-lg bg-[#EFF6FF] text-[#1E40AF] text-xs font-bold">
                  پایه {GRADE_LABELS[cat.grade]}
                </span>
                <BookMarked className="w-5 h-5 text-slate-400 group-hover:text-[#2563EB]" aria-hidden="true" />
              </div>
              <h2 className="font-bold text-lg text-[#0F172A] group-hover:text-[#2563EB] transition-colors">
                {cat.titleFa}
              </h2>
              <p className="text-xs text-slate-500">
                منبع: {cat.textbookTitle} (کد {toPersianNumber(cat.textbookCode)})
              </p>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs font-semibold text-[#2563EB]">
              <span>
                {toPersianNumber(cat.packageCount)} بسته تمرینی ({toPersianNumber(cat.readyPackages.length)} آماده)
              </span>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
