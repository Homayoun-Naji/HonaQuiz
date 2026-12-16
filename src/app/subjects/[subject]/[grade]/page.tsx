import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ExternalLink } from "lucide-react";
import {
  SUBJECT_GRADE_CATEGORIES,
  getCategory,
  getPackagesForCategory,
  getSubjectBySlug,
  toPersianNumber,
} from "@/data/curriculum";

export function generateStaticParams() {
  return SUBJECT_GRADE_CATEGORIES.map((cat) => ({
    subject: cat.subject,
    grade: String(cat.grade),
  }));
}
import type { Grade, SubjectSlug } from "@/types/quiz";
import { PackageGrid } from "@/components/PackageGrid";

export default async function SubjectGradePackagesPage({
  params,
}: {
  params: Promise<{ subject: string; grade: string }>;
}) {
  const { subject: subjectSlug, grade: gradeStr } = await params;
  const gradeNum = Number(gradeStr) as Grade;
  const subject = getSubjectBySlug(subjectSlug);
  const category = subject
    ? getCategory(subjectSlug as SubjectSlug, gradeNum)
    : undefined;

  if (!subject || !category) notFound();

  const packages = getPackagesForCategory(category);

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link
          href={`/subjects/${subject.slug}`}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#2563EB] hover:underline"
        >
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
          بازگشت به {subject.nameFa}
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
              {category.titleFa}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              منبع درسی رسمی: {category.textbookTitle} (کد کتاب: {toPersianNumber(category.textbookCode)})
            </p>
          </div>

          <a
            href={category.textbookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700"
          >
            <span>پایگاه کتاب‌های درسی</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      <PackageGrid packages={packages} />
    </div>
  );
}
