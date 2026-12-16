"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, DownloadCloud, Home, PlayCircle, RefreshCw } from "lucide-react";
import { isOfflinePackageReady } from "@/lib/offline-package-helpers";
import { getStoredOfflinePackage } from "@/lib/offline-package-manager";

export default function QuizPackageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const params = useParams<{ packageId?: string }>();
  const packageId = typeof params?.packageId === "string" ? params.packageId : "";
  const [hasOfflineCopy, setHasOfflineCopy] = useState(false);

  useEffect(() => {
    let active = true;
    if (!packageId) return;
    void getStoredOfflinePackage(packageId)
      .then((pkg) => {
        if (active && isOfflinePackageReady(pkg)) {
          setHasOfflineCopy(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [packageId]);

  return (
    <div className="max-w-xl mx-auto py-8">
      <div className="card-surface p-6 sm:p-8 space-y-5 text-center border-red-200/80">
        <div className="w-14 h-14 rounded-2xl bg-red-50 text-[#DC2626] flex items-center justify-center mx-auto">
          <AlertCircle className="w-7 h-7" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A]">
            دریافت اطلاعات این آزمون با خطا مواجه شد
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            در حال حاضر دریافت اطلاعات آنلاین این بسته از سرور ممکن نشد. اگر این بسته را قبلاً دانلود کرده‌اید، می‌توانید به‌صورت آفلاین آن را اجرا کنید.
          </p>
        </div>

        {error?.digest && (
          <p className="text-[11px] text-slate-500">
            کد پیگیری:{" "}
            <code dir="ltr" className="bg-slate-100 px-2 py-0.5 rounded font-mono text-slate-700">
              {error.digest}
            </code>
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-5 py-2.5 text-xs sm:text-sm transition-colors"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>تلاش مجدد آنلاین</span>
          </button>

          {hasOfflineCopy ? (
            <Link
              href={`/offline/quiz?packageId=${encodeURIComponent(packageId)}`}
              className="inline-flex items-center gap-2 rounded-xl bg-[#16A34A] hover:bg-emerald-700 text-white font-semibold px-4 py-2.5 text-xs sm:text-sm transition-colors"
            >
              <PlayCircle className="w-4 h-4" aria-hidden="true" />
              <span>مشاهده بسته‌های آفلاین</span>
            </Link>
          ) : (
            <Link
              href="/offline"
              className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] font-semibold px-4 py-2.5 text-xs sm:text-sm transition-colors"
            >
              <DownloadCloud className="w-4 h-4" aria-hidden="true" />
              <span>مدیریت مطالعه آفلاین</span>
            </Link>
          )}

          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2.5 text-xs sm:text-sm transition-colors"
          >
            <Home className="w-4 h-4" aria-hidden="true" />
            <span>صفحه اصلی</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
