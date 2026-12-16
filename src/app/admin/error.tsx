"use client";

import Link from "next/link";
import { Home, RefreshCw, ShieldAlert } from "lucide-react";

export default function AdminRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="max-w-lg mx-auto py-8">
      <div className="card-surface p-6 sm:p-8 space-y-5 border-red-200">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-[#DC2626] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg sm:text-xl font-bold text-[#0F172A]">
              خطا در بارگذاری پنل مدیریت
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              بررسی دسترسی یا بارگذاری داشبورد مدیریت با خطای غیرمنتظره مواجه شد. لطفاً وضعیت اتصال پایگاه داده و متغیرهای محیطی سرور را بررسی کرده و دوباره تلاش کنید.
            </p>
          </div>
        </div>

        {error?.digest && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
            شناسه پیگیری خطا در لاگ سرور:{" "}
            <code dir="ltr" className="font-mono font-semibold text-[#0F172A]">
              {error.digest}
            </code>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-4 py-2.5 text-xs sm:text-sm transition-colors"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>تلاش مجدد</span>
          </button>

          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2.5 text-xs sm:text-sm transition-colors"
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            <span>بازگشت به صفحه اصلی</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
