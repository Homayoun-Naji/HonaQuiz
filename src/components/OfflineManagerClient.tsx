"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CloudUpload,
  Download,
  GraduationCap,
  HardDrive,
  Loader2,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { usePwa } from "@/components/PwaProvider";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import { Pagination } from "@/components/ui/Pagination";
import { paginateArray } from "@/lib/pagination";
import {
  GRADE_LABELS,
  KONKUR_10_YEARS,
  SUBJECTS,
  SUBJECT_GRADE_CATEGORIES,
  getPackagesForCategory,
  toPersianNumber,
} from "@/data/curriculum";
import { formatBytesFa } from "@/lib/offline-package-helpers";
import {
  checkAvailablePackageUpdatesWithStatus,
  getOfflineStorageEstimate,
  verifyOfflinePackageIntegrity,
} from "@/lib/offline-package-manager";
import type {
  OfflineIntegrityReport,
  OfflineStorageEstimate,
} from "@/lib/offline-types";
import { readPendingSyncState } from "@/lib/storage";

interface CatalogPackageItem {
  packageId: string;
  title: string;
  subtitle: string;
  kind: "practice" | "konkur";
  subjectSlug?: string;
  grade?: number;
  questionCount: number;
  searchText: string;
}

const SUBJECT_FILTER_OPTIONS: DropdownOption<string>[] = [
  { value: "", label: "همه دروس تخصصی" },
  ...SUBJECTS.map((s) => ({ value: s.slug, label: s.nameFa })),
];

function buildCatalogItems(): CatalogPackageItem[] {
  const items: CatalogPackageItem[] = [];

  for (const cat of SUBJECT_GRADE_CATEGORIES) {
    const pkgs = getPackagesForCategory(cat);
    for (const pkg of pkgs) {
      if (!pkg.isAvailable) continue;
      items.push({
        packageId: pkg.id,
        title: `${cat.titleFa} — ${pkg.title}`,
        subtitle: `${cat.textbookTitle} (${toPersianNumber(pkg.questionCount)} سؤال)`,
        kind: "practice",
        subjectSlug: cat.subject,
        grade: cat.grade,
        questionCount: pkg.questionCount,
        searchText: `${cat.titleFa} ${pkg.title} ${cat.textbookTitle} ${pkg.id}`.toLowerCase(),
      });
    }
  }

  for (const exam of KONKUR_10_YEARS) {
    if (!exam.isAvailable) continue;
    for (const session of exam.sessionList) {
      if (!session.isAvailable) continue;
      items.push({
        packageId: session.packageId,
        title:
          exam.sessionList.length > 1
            ? `${exam.title} — ${session.label}`
            : exam.title,
        subtitle: `کنکور سراسری سال ${toPersianNumber(exam.year)} (${toPersianNumber(session.questionCount)} سؤال)`,
        kind: "konkur",
        questionCount: session.questionCount,
        searchText: `${exam.title} ${session.label} ${exam.year} ${session.packageId}`.toLowerCase(),
      });
    }
  }

  return items;
}

export function OfflineManagerClient() {
  const {
    isOnline,
    swReady,
    swError,
    canInstall,
    isInstalled,
    capabilities,
    downloadedPackages,
    activeDownloads,
    downloadErrors,
    outboxItems,
    promptInstall,
    startPackageDownload,
    cancelPackageDownload,
    removeDownloadedPackage,
    flushOutboxNow,
    retryOutboxItem,
    dismissOutboxItem,
  } = usePwa();

  const { user, syncState, syncError, syncNow } = useStudentAccount();

  const catalog = useMemo(() => buildCatalogItems(), []);
  const [activeTab, setActiveTab] = useState<"practice" | "konkur">("practice");
  const [selectedSubject, setSelectedSubject] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [catalogPage, setCatalogPage] = useState<number>(1);
  const [downloadedPage, setDownloadedPage] = useState<number>(1);
  const catalogSectionRef = useRef<HTMLElement | null>(null);
  const [storageEstimate, setStorageEstimate] =
    useState<OfflineStorageEstimate | null>(null);
  const [updatesAvailable, setUpdatesAvailable] = useState<
    Record<string, boolean>
  >({});
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [verifyingIntegrity, setVerifyingIntegrity] = useState(false);
  const [integrityResults, setIntegrityResults] = useState<
    Record<string, OfflineIntegrityReport>
  >({});
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [installNotice, setInstallNotice] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const downloadedList = useMemo(
    () =>
      Object.values(downloadedPackages).sort((a, b) =>
        b.downloadedAt.localeCompare(a.downloadedAt)
      ),
    [downloadedPackages]
  );

  const [pendingAccountSyncCount, setPendingAccountSyncCount] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (!user?.id) {
        setPendingAccountSyncCount(0);
        return;
      }
      const state = readPendingSyncState(user.id);
      setPendingAccountSyncCount(
        Object.keys(state.results).length +
          Object.keys(state.resets).length +
          (state.hasPendingGuestMigration ? 1 : 0)
      );
    });
    return () => {
      active = false;
    };
  }, [user?.id, syncState]);

  useEffect(() => {
    let active = true;
    void getOfflineStorageEstimate().then((est) => {
      if (active) {
        setStorageEstimate(est);
      }
    });
    return () => {
      active = false;
    };
  }, [downloadedList.length]);

  const handleCheckUpdates = useCallback(async () => {
    if (!isOnline || downloadedList.length === 0) return;
    setCheckingUpdates(true);
    setActionFeedback(null);
    try {
      const result = await checkAvailablePackageUpdatesWithStatus(
        downloadedList.map((p) => p.packageId)
      );
      setUpdatesAvailable(result.updates);
      const updateCount = Object.keys(result.updates).length;
      if (result.error) {
        setActionFeedback({ type: "error", text: result.error });
      } else if (updateCount > 0) {
        setActionFeedback({
          type: "success",
          text: `برای ${toPersianNumber(updateCount)} بسته نسخه جدیدتر یافت شد.`,
        });
      } else {
        setActionFeedback({
          type: "success",
          text: "همه بسته‌های دانلودشده به‌روز هستند.",
        });
      }
    } catch {
      setActionFeedback({
        type: "error",
        text: "بررسی به‌روزرسانی بسته‌ها با خطا مواجه شد. لطفاً دوباره تلاش کنید.",
      });
    } finally {
      setCheckingUpdates(false);
    }
  }, [downloadedList, isOnline]);

  const handleVerifyIntegrity = useCallback(async () => {
    if (downloadedList.length === 0) return;
    setVerifyingIntegrity(true);
    setActionFeedback(null);
    try {
      const entries = await Promise.all(
        downloadedList.map(async (pkg) => {
          const report = await verifyOfflinePackageIntegrity(pkg.packageId);
          return [pkg.packageId, report] as const;
        })
      );
      setIntegrityResults(Object.fromEntries(entries));
      const failedCount = entries.filter(([, r]) => !r.ok).length;
      if (failedCount > 0) {
        setActionFeedback({
          type: "error",
          text: `${toPersianNumber(failedCount)} بسته دارای فایل ناقص است و نیاز به دانلود مجدد دارد.`,
        });
      } else {
        setActionFeedback({
          type: "success",
          text: "سلامت تمام بسته‌های دانلودشده تایید شد.",
        });
      }
    } catch {
      setActionFeedback({
        type: "error",
        text: "بررسی سلامت فایل‌های آفلاین با خطا مواجه شد.",
      });
    } finally {
      setVerifyingIntegrity(false);
    }
  }, [downloadedList]);

  const filteredCatalog = useMemo(() => {
    const cleanQuery = searchQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (item.kind !== activeTab) return false;
      if (activeTab === "practice" && selectedSubject && item.subjectSlug !== selectedSubject) {
        return false;
      }
      if (cleanQuery && !item.searchText.includes(cleanQuery)) {
        return false;
      }
      return true;
    });
  }, [activeTab, catalog, searchQuery, selectedSubject]);

  const paginatedCatalog = useMemo(
    () => paginateArray(filteredCatalog, catalogPage, 12),
    [filteredCatalog, catalogPage]
  );

  const paginatedDownloaded = useMemo(
    () => paginateArray(downloadedList, downloadedPage, 12),
    [downloadedList, downloadedPage]
  );

  const storageSupported =
    capabilities.indexedDbSupported && capabilities.cacheStorageSupported;

  return (
    <div className="space-y-8">
      {/* Header */}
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
              مدیریت مطالعه آفلاین و دانلود بسته‌ها
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
              بسته‌های درسی یا آزمون‌های کنکور مورد نظرتان را انتخاب و دانلود کنید تا بدون دسترسی به اینترنت، همه سؤالات، تصاویر و فرمول‌های ریاضی با سرعت کامل اجرا شوند.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                isOnline
                  ? "bg-emerald-50 text-[#16A34A] border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {isOnline ? (
                <>
                  <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>آنلاین</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>آفلاین</span>
                </>
              )}
            </span>

            {isInstalled ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#EFF6FF] text-[#1E40AF] border border-blue-200">
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>نصب‌شده روی دستگاه</span>
              </span>
            ) : canInstall ? (
              <button
                type="button"
                onClick={async () => {
                  const res = await promptInstall();
                  if (res === "accepted") {
                    setInstallNotice("برنامه با موفقیت نصب شد.");
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-3.5 py-2 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Smartphone className="w-4 h-4" aria-hidden="true" />
                <span>نصب اپلیکیشن هُنا کوئیز</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {installNotice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs sm:text-sm text-[#16A34A] font-medium">
          {installNotice}
        </div>
      )}

      {!storageSupported && (
        <div
          role="alert"
          className="rounded-2xl bg-red-50 border border-red-200 p-4 flex items-start gap-3 text-xs sm:text-sm text-[#DC2626]"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-bold">
              محدودیت مرورگر برای ذخیره‌سازی آفلاین
            </p>
            <p>
              مرورگر فعلی شما (احتمالاً به دلیل حالت مرور خصوصی / Incognito یا تنظیمات حریم خصوصی) دسترسی کامل به IndexedDB یا Cache Storage ندارد. در این حالت امکان نگهداری بسته‌ها به‌صورت آفلاین وجود ندارد.
            </p>
          </div>
        </div>
      )}

      {swError && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs sm:text-sm text-amber-900">
          {swError}
        </div>
      )}

      {actionFeedback && (
        <div
          role={actionFeedback.type === "error" ? "alert" : "status"}
          className={`flex items-center justify-between gap-2 rounded-2xl border p-4 text-xs sm:text-sm ${
            actionFeedback.type === "error"
              ? "bg-red-50 border-red-200 text-[#DC2626]"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            بستن
          </button>
        </div>
      )}

      {/* Storage & Status Summary */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card-surface p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Download className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <span>بسته‌های آماده آفلاین</span>
          </div>
          <p className="text-2xl font-extrabold text-[#0F172A]">
            {toPersianNumber(downloadedList.length)} بسته
          </p>
          <p className="text-xs text-slate-500">
            حجم بسته‌های ذخیره‌شده:{" "}
            {formatBytesFa(storageEstimate?.downloadedPackagesBytes ?? 0)}
          </p>
        </div>

        <div className="card-surface p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <HardDrive className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
            <span>فضای کل حافظه مرورگر</span>
          </div>
          <p className="text-2xl font-extrabold text-[#0F172A]">
            {storageEstimate?.supported && storageEstimate.usageBytes !== null
              ? formatBytesFa(storageEstimate.usageBytes)
              : formatBytesFa(storageEstimate?.downloadedPackagesBytes ?? 0)}
          </p>
          <p className="text-xs text-slate-500">
            {storageEstimate?.supported && storageEstimate.quotaBytes !== null
              ? `سهمیه تخمینی مرورگر: ${formatBytesFa(storageEstimate.quotaBytes)}`
              : "تخمین سهمیه کل در این مرورگر در دسترس نیست"}
          </p>
        </div>

        <div className="card-surface p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#16A34A]" aria-hidden="true" />
            <span>وضعیت اجرای آفلاین</span>
          </div>
          <p className="text-base font-bold text-[#0F172A]">
            {swReady ? "سرویس‌ورکر فعال است" : "در حال آماده‌سازی سرویس‌ورکر..."}
          </p>
          <p className="text-xs text-slate-500">
            {!canInstall && !isInstalled
              ? "برای نصب در موبایل: از منوی مرورگر گزینه «افزودن به صفحه اصلی» را بزنید."
              : "فونت‌ها، فرمول‌های KaTeX و تصاویر بسته‌های دانلودشده کاملاً آفلاین ذخیره می‌شوند."}
          </p>
        </div>
      </section>

      {/* Outbox & Sync Queue Status */}
      {(outboxItems.length > 0 || pendingAccountSyncCount > 0 || syncError) && (
        <section className="card-surface p-5 space-y-3 border-amber-200 bg-amber-50/40">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-[#0F172A] flex items-center gap-2">
                <CloudUpload className="w-4 h-4 text-amber-700" aria-hidden="true" />
                <span>صف انتظار همگام‌سازی پس از اتصال</span>
              </h2>
              <p className="text-xs text-slate-600">
                {outboxItems.filter((i) => !i.permanentlyFailed).length > 0 &&
                  `${toPersianNumber(outboxItems.filter((i) => !i.permanentlyFailed).length)} گزارش خطای سؤال در صف ارسال خودکار است (به‌صورت محلی ذخیره شده، هنوز به سرور ارسال نشده). `}
                {outboxItems.filter((i) => i.permanentlyFailed).length > 0 &&
                  `${toPersianNumber(outboxItems.filter((i) => i.permanentlyFailed).length)} گزارش با خطای دائمی متوقف شده است. `}
                {pendingAccountSyncCount > 0 &&
                  `${toPersianNumber(pendingAccountSyncCount)} تغییر پیشرفت حساب دانش‌آموز در این مرورگر ذخیره شده و منتظر همگام‌سازی با سرور است.`}
              </p>
            </div>
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => {
                void flushOutboxNow();
                if (user?.id && user.profileCompleted) {
                  void syncNow();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold px-3.5 py-2 text-xs transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isOnline ? "ارسال و همگام‌سازی اکنون" : "در انتظار اتصال اینترنت"}</span>
            </button>
          </div>

          {syncError && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-[#DC2626]"
            >
              {syncError}
            </div>
          )}

          {outboxItems.some((item) => item.lastError || item.permanentlyFailed) && (
            <div className="space-y-2 pt-1">
              {outboxItems
                .filter((item) => item.lastError || item.permanentlyFailed)
                .map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                      item.permanentlyFailed
                        ? "bg-red-50 border-red-200 text-[#DC2626]"
                        : "bg-white border-amber-200 text-slate-700"
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold">
                        گزارش سؤال{" "}
                        <code dir="ltr" className="font-mono">
                          {item.payload.questionId}
                        </code>{" "}
                        — {item.permanentlyFailed ? "ارسال متوقف‌شده" : `تلاش ${toPersianNumber(item.retryCount)}`}
                      </p>
                      {item.lastError && <p className="text-[11px]">{item.lastError}</p>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => void retryOutboxItem(item.id)}
                        className="rounded-lg border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 disabled:opacity-50 px-2.5 py-1 text-[11px] font-semibold text-[#1E40AF]"
                      >
                        تلاش مجدد
                      </button>
                      <button
                        type="button"
                        onClick={() => void dismissOutboxItem(item.id)}
                        className="rounded-lg border border-slate-200 bg-white hover:bg-red-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-[#DC2626]"
                      >
                        حذف از صف
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>
      )}

      {/* Downloaded Packages Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[#0F172A]">
              بسته‌های دانلودشده در این دستگاه
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              این بسته‌ها بدون اینترنت در حالت تمرین و حالت آزمون قابل اجرا هستند.
            </p>
          </div>

          {downloadedList.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={verifyingIntegrity}
                onClick={() => void handleVerifyIntegrity()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" />
                <span>{verifyingIntegrity ? "در حال بررسی..." : "بررسی سلامت فایل‌ها"}</span>
              </button>

              {isOnline && (
                <button
                  type="button"
                  disabled={checkingUpdates}
                  onClick={() => void handleCheckUpdates()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 px-3 py-2 text-xs font-semibold text-[#1E40AF] transition-colors"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checkingUpdates ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>{checkingUpdates ? "در حال بررسی..." : "بررسی به‌روزرسانی"}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {downloadedList.length === 0 ? (
          <div className="card-surface p-6 text-center space-y-2">
            <p className="text-sm font-bold text-[#0F172A]">
              هنوز هیچ بسته‌ای برای مطالعه آفلاین دانلود نشده است.
            </p>
            <p className="text-xs text-slate-500">
              از فهرست پایین، درس یا کنکور مورد نظرتان را انتخاب و دانلود کنید.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {paginatedDownloaded.items.map((pkg) => {
              const hasUpdate = Boolean(updatesAvailable[pkg.packageId]);
              const integrity = integrityResults[pkg.packageId];
              const isUpdating = Boolean(activeDownloads[pkg.packageId]);

              return (
                <div
                  key={pkg.packageId}
                  data-downloaded-package-id={pkg.packageId}
                  className="card-surface p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-[#2563EB]">
                          {pkg.categoryTitle}
                        </p>
                        <h3 className="font-bold text-base text-[#0F172A] mt-0.5">
                          {pkg.packageTitle}
                        </h3>
                      </div>

                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-[#16A34A] border border-emerald-200 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>آماده آفلاین</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span>{toPersianNumber(pkg.questionCount)} سؤال</span>
                      <span>·</span>
                      <span>{toPersianNumber(pkg.requiredImageUrls.length)} تصویر</span>
                      <span>·</span>
                      <span>حجم: {formatBytesFa(pkg.byteSize)}</span>
                    </div>

                    {integrity && (
                      <p
                        className={`text-xs rounded-xl px-3 py-2 border ${
                          integrity.ok
                            ? "bg-emerald-50 text-[#16A34A] border-emerald-200"
                            : "bg-red-50 text-[#DC2626] border-red-200"
                        }`}
                      >
                        {integrity.ok
                          ? "تمام فایل‌ها و تصاویر این بسته در حافظه آفلاین سالم هستند."
                          : integrity.reason}
                      </p>
                    )}

                    {hasUpdate && (
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                        <span>نسخه جدیدتری از این بسته در سرور موجود است.</span>
                        <button
                          type="button"
                          disabled={!isOnline || isUpdating}
                          onClick={() => void startPackageDownload(pkg.packageId)}
                          className="font-bold text-[#1E40AF] hover:underline shrink-0"
                        >
                          {isUpdating ? "در حال به‌روزرسانی..." : "به‌روزرسانی"}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <Link
                      href={`/quiz/${pkg.packageId}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-4 py-2 text-xs transition-colors"
                    >
                      <PlayCircle className="w-4 h-4" aria-hidden="true" />
                      <span>شروع آزمون</span>
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>

                    <div className="flex items-center gap-2">
                      {integrity && !integrity.ok && isOnline && (
                        <button
                          type="button"
                          onClick={() => void startPackageDownload(pkg.packageId)}
                          className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] font-semibold px-3 py-2 text-xs"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>دانلود مجدد</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(pkg.packageId)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-[#DC2626] text-slate-600 font-medium px-3 py-2 text-xs transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>حذف</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <Pagination
            variant="card"
            currentPage={paginatedDownloaded.page}
            totalPages={paginatedDownloaded.totalPages}
            ariaLabel="صفحه‌بندی بسته‌های دانلودشده"
            onPageChange={setDownloadedPage}
          />
          </div>
        )}
      </section>

      {/* Selective Package Browser */}
      <section ref={catalogSectionRef} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold text-[#0F172A]">
              انتخاب و دانلود بسته‌های جدید
            </h2>
            <p className="text-xs text-slate-500">
              فقط بسته‌هایی که انتخاب می‌کنید دانلود می‌شوند و هیچ بسته‌ای به‌صورت خودکار در پس‌زمینه دانلود نمی‌شود.
            </p>
          </div>
          {filteredCatalog.length > 0 && (
            <span className="text-xs font-medium text-slate-500">
              {toPersianNumber(filteredCatalog.length)} بسته موجود
              {paginatedCatalog.totalPages > 1
                ? ` · صفحه ${toPersianNumber(paginatedCatalog.page)} از ${toPersianNumber(paginatedCatalog.totalPages)}`
                : ""}
            </span>
          )}
        </div>

        <div className="card-surface p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("practice");
                  setCatalogPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                  activeTab === "practice"
                    ? "bg-white text-[#1E40AF] shadow-sm"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>بسته‌های دروس تخصصی</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("konkur");
                  setCatalogPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                  activeTab === "konkur"
                    ? "bg-white text-[#1E40AF] shadow-sm"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <GraduationCap className="w-4 h-4" aria-hidden="true" />
                <span>کنکور سراسری ۱۰ سال اخیر</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 flex-1 sm:flex-initial justify-end">
              {activeTab === "practice" && (
                <div className="w-48">
                  <Dropdown
                    value={selectedSubject}
                    onChange={(val) => {
                      setSelectedSubject(val);
                      setCatalogPage(1);
                    }}
                    options={SUBJECT_FILTER_OPTIONS}
                    ariaLabel="فیلتر بر اساس درس"
                  />
                </div>
              )}

              <div className="relative flex-1 sm:w-56 min-w-[180px]">
                <Search
                  className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCatalogPage(1);
                  }}
                  placeholder="جستجوی بسته یا سال..."
                  aria-label="جستجوی بسته"
                  className="search-input-custom-clear w-full rounded-xl border border-slate-200 bg-white pr-9 pl-9 py-2 text-xs sm:text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setCatalogPage(1);
                    }}
                    aria-label="پاک کردن جستجوی بسته"
                    className="absolute left-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {filteredCatalog.length === 0 ? (
            <p className="text-center py-6 text-xs sm:text-sm text-slate-500">
              بسته‌ای مطابق فیلتر انتخابی یافت نشد.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {paginatedCatalog.items.map((item) => {
                const stored = downloadedPackages[item.packageId];
                const progress = activeDownloads[item.packageId];
                const error = downloadErrors[item.packageId];

                return (
                  <div
                    key={item.packageId}
                    data-package-id={item.packageId}
                    className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#2563EB]">
                          {item.kind === "konkur"
                            ? "کنکور سراسری"
                            : item.grade
                              ? `پایه ${GRADE_LABELS[item.grade as 10 | 11 | 12]}`
                              : "درس تخصصی"}
                        </span>
                        {stored && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                            دانلودشده
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-sm text-[#0F172A]">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-500">{item.subtitle}</p>
                    </div>

                    {progress ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#1E40AF]">
                          <span className="inline-flex items-center gap-1">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            <span>در حال دانلود...</span>
                          </span>
                          <span className="tabular-nums">
                            {toPersianNumber(progress.percent)}٪
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-blue-100 overflow-hidden">
                          <div
                            className="h-full bg-[#2563EB] transition-all"
                            style={{ width: `${progress.percent}%` }}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => cancelPackageDownload(item.packageId)}
                          className="w-full inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 py-1.5 text-[11px] font-medium text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>توقف دانلود</span>
                        </button>
                      </div>
                    ) : stored ? (
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          href={`/quiz/${item.packageId}`}
                          className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] font-semibold py-2 px-3 text-xs"
                        >
                          <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>اجرا</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(item.packageId)}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:text-[#DC2626] px-2.5 py-2 text-xs text-slate-600"
                          aria-label={`حذف ${item.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          disabled={!isOnline || !storageSupported}
                          onClick={() => void startPackageDownload(item.packageId)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-2 px-3 text-xs transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>دانلود برای آفلاین</span>
                        </button>
                        {error && (
                          <p className="text-[11px] text-[#DC2626] leading-relaxed">
                            {error}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              </div>

              <Pagination
                variant="inline"
                currentPage={paginatedCatalog.page}
                totalPages={paginatedCatalog.totalPages}
                ariaLabel="صفحه‌بندی بسته‌های قابل دانلود"
                onPageChange={(nextPage) => {
                  setCatalogPage(nextPage);
                  catalogSectionRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                }}
              />
            </div>
          )}
        </div>
      </section>

      <ConfirmModal
        open={Boolean(confirmRemoveId)}
        onClose={() => setConfirmRemoveId(null)}
        onConfirm={() => {
          if (confirmRemoveId) {
            const targetId = confirmRemoveId;
            setConfirmRemoveId(null);
            void removeDownloadedPackage(targetId).then((res) => {
              if (!res.ok && res.error) {
                setActionFeedback({ type: "error", text: res.error });
              }
            });
          }
        }}
        title="حذف بسته از حافظه آفلاین"
        confirmLabel="حذف نسخه آفلاین"
        cancelLabel="انصراف"
        destructive
        description="آیا از حذف فایل‌های آفلاین این بسته از حافظه مرورگر مطمئن هستید؟ پیشرفت و کارنامه‌های ثبت‌شده شما در مرورگر حفظ می‌شوند."
      />
    </div>
  );
}
