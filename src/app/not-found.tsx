import Link from "next/link";
import { BookOpen, Home, Search } from "lucide-react";

export default function NotFound() {
  return (
    <div className="max-w-xl mx-auto py-10">
      <div className="card-surface p-6 sm:p-8 text-center space-y-5">
        <div className="inline-flex items-center justify-center px-4 py-1.5 rounded-full bg-[#EFF6FF] text-[#1E40AF] text-sm font-extrabold">
          ۴۰۴ — صفحه یافت نشد
        </div>
        <div className="space-y-2">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F172A]">
            صفحه یا بسته مورد نظر پیدا نشد
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            نشانی واردشده معتبر نیست یا بسته آزمون مورد نظر جابه‌جا شده است. می‌توانید از فهرست دروس یا جستجو به تست‌های خود دسترسی پیدا کنید.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-5 py-2.5 text-xs sm:text-sm transition-colors"
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            <span>صفحه اصلی</span>
          </Link>
          <Link
            href="/subjects"
            className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] font-semibold px-4 py-2.5 text-xs sm:text-sm transition-colors"
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            <span>دروس تخصصی</span>
          </Link>
          <Link
            href="/explore"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2.5 text-xs sm:text-sm transition-colors"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
            <span>جستجوی سوالات</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
