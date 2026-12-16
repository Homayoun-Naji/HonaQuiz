"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertCircle, ArrowRight, DownloadCloud, PlayCircle, WifiOff } from "lucide-react";
import { QuizReviewClient } from "@/components/QuizReviewClient";
import { QuizRunner } from "@/components/QuizRunner";
import { usePwa } from "@/components/PwaProvider";
import { resolveQuizPackageMetadata, toPersianNumber } from "@/data/curriculum";
import {
  isOfflinePackageReady,
  parseQuizRoutePathname,
} from "@/lib/offline-package-helpers";
import {
  getStoredOfflinePackage,
  verifyOfflinePackageIntegrity,
} from "@/lib/offline-package-manager";
import type { StoredOfflinePackage } from "@/lib/offline-types";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; pkg: StoredOfflinePackage; isReview: boolean }
  | { status: "unavailable"; packageId: string | null; reason: string };

export function OfflineQuizShellClient() {
  const pathnameFromHook = usePathname();
  const { downloadedPackages } = usePwa();
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const currentPathname =
          typeof window !== "undefined"
            ? window.location.pathname
            : pathnameFromHook || "";
        const parsed = parseQuizRoutePathname(currentPathname);

        if (!parsed) {
          if (active) {
            setLoadState({
              status: "unavailable",
              packageId: null,
              reason:
                "مسیر آزمون مشخص نیست. می‌توانید یکی از بسته‌های دانلودشده خود را از مدیریت آفلاین باز کنید.",
            });
          }
          return;
        }

        const stored = await getStoredOfflinePackage(parsed.packageId);
        if (!isOfflinePackageReady(stored)) {
          if (active) {
            setLoadState({
              status: "unavailable",
              packageId: parsed.packageId,
              reason:
                "این بسته هنوز برای مطالعه آفلاین دانلود نشده یا دانلود آن کامل نبوده است.",
            });
          }
          return;
        }

        const integrity = await verifyOfflinePackageIntegrity(parsed.packageId);
        if (!integrity.ok) {
          if (active) {
            setLoadState({
              status: "unavailable",
              packageId: parsed.packageId,
              reason:
                integrity.reason ||
                "برخی فایل‌های مورد نیاز این بسته در حافظه آفلاین مرورگر یافت نشد.",
            });
          }
          return;
        }

        if (active) {
          setLoadState({ status: "ready", pkg: stored, isReview: parsed.isReview });
        }
      } catch {
        if (active) {
          setLoadState({
            status: "unavailable",
            packageId: null,
            reason:
              "دسترسی به حافظه آفلاین مرورگر با خطا مواجه شد. لطفاً صفحه را تازه‌سازی کنید یا وضعیت مرور خصوصی را بررسی نمایید.",
          });
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [pathnameFromHook]);

  if (loadState.status === "loading") {
    return (
      <div className="max-w-3xl mx-auto card-surface p-8 text-center text-sm text-slate-500">
        در حال بارگذاری بسته از حافظه آفلاین...
      </div>
    );
  }

  if (loadState.status === "unavailable") {
    const meta = loadState.packageId
      ? resolveQuizPackageMetadata(loadState.packageId)
      : null;
    const readyList = Object.values(downloadedPackages);

    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="card-surface p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <WifiOff className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              {meta && (
                <p className="text-xs font-medium text-[#2563EB]">
                  {meta.categoryTitle} — {meta.packageTitle}
                </p>
              )}
              <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A]">
                این بسته به‌صورت آفلاین در دسترس نیست
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed pt-1">
                {loadState.reason}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 flex items-start gap-2.5 text-xs text-slate-600">
            <AlertCircle className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              برای جلوگیری از مصرف ناخواسته حافظه، بسته‌ها به‌صورت خودکار دانلود نمی‌شوند. پس از اتصال به اینترنت می‌توانید این بسته را از صفحه مدیریت آفلاین دانلود کنید.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/offline"
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-4 py-2.5 text-xs sm:text-sm transition-colors"
            >
              <DownloadCloud className="w-4 h-4" aria-hidden="true" />
              <span>مدیریت بسته‌های آفلاین</span>
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-4 py-2.5 text-xs sm:text-sm transition-colors"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
              <span>بازگشت به صفحه اصلی</span>
            </Link>
          </div>
        </div>

        {readyList.length > 0 && (
          <div className="card-surface p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#0F172A]">
              بسته‌های آماده مطالعه آفلاین ({toPersianNumber(readyList.length)} بسته):
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {readyList.map((pkg) => (
                <Link
                  key={pkg.packageId}
                  href={`/quiz/${pkg.packageId}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-[#EFF6FF] hover:border-[#2563EB] px-3.5 py-2.5 text-xs font-semibold text-[#0F172A] transition-colors"
                >
                  <span className="truncate">
                    {pkg.categoryTitle} — {pkg.packageTitle}
                  </span>
                  <PlayCircle className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const { pkg, isReview } = loadState;

  if (isReview) {
    return (
      <QuizReviewClient
        packageId={pkg.packageId}
        packageTitle={pkg.packageTitle}
        categoryTitle={pkg.categoryTitle}
        backHref={pkg.backHref}
        questions={pkg.questions}
      />
    );
  }

  return (
    <QuizRunner
      packageId={pkg.packageId}
      packageTitle={pkg.packageTitle}
      categoryTitle={pkg.categoryTitle}
      backHref={pkg.backHref}
      questions={pkg.questions}
    />
  );
}
