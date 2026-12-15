"use client";

import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { usePwa } from "@/components/PwaProvider";
import { formatBytesFa } from "@/lib/offline-package-helpers";
import { toPersianNumber } from "@/data/curriculum";

interface PackageOfflineBadgeProps {
  packageId: string;
  compact?: boolean;
}

export function PackageOfflineBadge({
  packageId,
  compact = false,
}: PackageOfflineBadgeProps) {
  const {
    isOnline,
    capabilities,
    downloadedPackages,
    activeDownloads,
    downloadErrors,
    startPackageDownload,
    cancelPackageDownload,
    removeDownloadedPackage,
  } = usePwa();

  const stored = downloadedPackages[packageId];
  const progress = activeDownloads[packageId];
  const error = downloadErrors[packageId];
  const storageSupported =
    capabilities.indexedDbSupported && capabilities.cacheStorageSupported;

  function stopEvent(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  if (progress) {
    return (
      <div
        onClick={stopEvent}
        className="flex items-center gap-2 rounded-xl border border-blue-200 bg-[#EFF6FF] px-2.5 py-1.5 text-[11px] text-[#1E40AF]"
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-[70px] space-y-1">
          <div className="flex items-center justify-between gap-1 font-semibold">
            <span>در حال دانلود</span>
            <span className="tabular-nums">{toPersianNumber(progress.percent)}٪</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-blue-200/80 overflow-hidden">
            <div
              className="h-full bg-[#2563EB] transition-all duration-200"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            stopEvent(e);
            cancelPackageDownload(packageId);
          }}
          aria-label="لغو دانلود بسته"
          title="لغو دانلود"
          className="w-6 h-6 rounded-lg hover:bg-blue-200/70 flex items-center justify-center text-[#1E40AF] shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (stored) {
    return (
      <div
        onClick={stopEvent}
        className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] text-[#16A34A]"
      >
        <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            آماده آفلاین
            {!compact && stored.byteSize > 0
              ? ` (${formatBytesFa(stored.byteSize)})`
              : ""}
          </span>
        </span>
        <button
          type="button"
          onClick={(e) => {
            stopEvent(e);
            void removeDownloadedPackage(packageId);
          }}
          aria-label="حذف نسخه آفلاین بسته"
          title="حذف از حافظه آفلاین"
          className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-red-50 hover:text-[#DC2626] transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <Trash2 className="w-3 h-3" aria-hidden="true" />
          {!compact && <span>حذف</span>}
        </button>
      </div>
    );
  }

  if (!storageSupported) {
    return (
      <div
        onClick={stopEvent}
        className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500"
      >
        ذخیره‌سازی آفلاین در این مرورگر پشتیبانی نمی‌شود.
      </div>
    );
  }

  return (
    <div onClick={stopEvent} className="space-y-1">
      <button
        type="button"
        disabled={!isOnline}
        onClick={(e) => {
          stopEvent(e);
          void startPackageDownload(packageId);
        }}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-[#EFF6FF] hover:border-[#2563EB] hover:text-[#1E40AF] disabled:opacity-50 disabled:cursor-not-allowed px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{isOnline ? "دانلود برای مطالعه آفلاین" : "برای دانلود به اینترنت وصل شوید"}</span>
      </button>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-1 text-[11px] text-[#DC2626] leading-relaxed"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
