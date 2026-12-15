"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, Cloud, Lock, LogIn, PlayCircle } from "lucide-react";
import type { CompletedPackageResult, PackageSummary } from "@/types/quiz";
import { PackageOfflineBadge } from "@/components/PackageOfflineBadge";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import {
  PROGRESS_UPDATED_EVENT,
  getCompletedResultsMap,
  isForeignAuthenticatedStorage,
} from "@/lib/storage";
import { formatSignedPercentageFa } from "@/lib/quiz-session";
import { toPersianNumber } from "@/data/curriculum";

interface PackageGridProps {
  packages: PackageSummary[];
}

export function PackageGrid({ packages }: PackageGridProps) {
  const { user, effectiveStorageOwnerId, status, authStorageReady, syncState, signInWithGoogle } =
    useStudentAccount();
  const [resultsMap, setResultsMap] = useState<Record<string, CompletedPackageResult>>({});

  useEffect(() => {
    function loadResults() {
      if (!authStorageReady || isForeignAuthenticatedStorage(effectiveStorageOwnerId)) {
        setResultsMap({});
        return;
      }
      setResultsMap(getCompletedResultsMap());
    }
    loadResults();
    window.addEventListener(PROGRESS_UPDATED_EVENT, loadResults);
    return () => window.removeEventListener(PROGRESS_UPDATED_EVENT, loadResults);
  }, [authStorageReady, effectiveStorageOwnerId]);

  return (
    <div className="space-y-5">
      {user ? (
        <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-emerald-900">
          <span className="inline-flex items-center gap-2">
            <Cloud className="w-4 h-4 text-[#16A34A] shrink-0" aria-hidden="true" />
            <span>
              {syncState === "syncing"
                ? "در حال همگام‌سازی پیشرفت شما با حساب گوگل..."
                : "پیشرفت شما با حساب گوگل همگام‌سازی می‌شود و در همه دستگاه‌ها در دسترس است."}
            </span>
          </span>
          <Link
            href="/profile"
            className="text-xs font-semibold text-[#1E40AF] hover:underline shrink-0"
          >
            مدیریت حساب
          </Link>
        </div>
      ) : (
        <div className="rounded-xl bg-[#EFF6FF] border border-blue-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-[#1E40AF]">
          <span>
            در حالت مهمان، اطلاعات آزمون‌ها فقط در همین مرورگر ذخیره می‌شود. برای ذخیره ابری و همگام‌سازی بین دستگاه‌ها با گوگل وارد شوید.
          </span>
          {status !== "loading" && (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-3 py-1.5 text-xs transition-colors shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ورود با گوگل</span>
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {packages.map((pkg) => {
          const completed = resultsMap[pkg.id];

          if (!pkg.isAvailable) {
            return (
              <div
                key={pkg.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/80 p-5 flex flex-col justify-between gap-4 opacity-80"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-base text-slate-700">
                      {pkg.title}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      {toPersianNumber(pkg.questionCount)} سوال چهارگزینه‌ای
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-200 text-slate-600">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    در دست آماده‌سازی
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  سوالات این بسته پس از تایید نهایی کتاب درسی و سوالات رسمی منتشر می‌شود.
                </p>
              </div>
            );
          }

          return (
            <Link
              key={pkg.id}
              href={`/quiz/${pkg.id}`}
              className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-[#2563EB] hover:shadow-md transition-all flex flex-col justify-between gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-base text-[#0F172A] group-hover:text-[#2563EB] transition-colors">
                    {pkg.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    {toPersianNumber(pkg.questionCount)} سوال استاندارد
                  </p>
                </div>

                {completed ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-[#16A34A] border border-emerald-200 whitespace-nowrap">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      تکمیل‌شده (
                      <span dir="ltr" className="inline-block tabular-nums">
                        {formatSignedPercentageFa(completed.percentage)}
                      </span>
                      )
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-[#EFF6FF] text-[#1E40AF]">
                    <Circle className="w-3.5 h-3.5" aria-hidden="true" />
                    آزمون‌داده‌نشده
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <PackageOfflineBadge packageId={pkg.id} />

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs font-semibold text-[#2563EB]">
                  <span>
                    {completed ? "مشاهده نتیجه و شروع دوباره" : "شروع آزمون"}
                  </span>
                  <PlayCircle className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
