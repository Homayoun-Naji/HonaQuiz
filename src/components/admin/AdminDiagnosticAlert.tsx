"use client";

import { useState } from "react";
import { AlertCircle, ChevronDown, ChevronUp, RotateCcw, X } from "lucide-react";
import type { AdminDiagnosticInfo } from "@/lib/client-api";

interface AdminDiagnosticAlertProps {
  message: string;
  diagnostic?: AdminDiagnosticInfo | null;
  onRetry?: () => void;
  retrying?: boolean;
  onDismiss?: () => void;
  compact?: boolean;
}

const OPERATION_STATUS_LABEL_FA: Record<
  AdminDiagnosticInfo["operationStatus"],
  { label: string; badgeClass: string }
> = {
  completed: {
    label: "انجام‌شده",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  partially_completed: {
    label: "انجام ناقص",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
  },
  rolled_back: {
    label: "بازگردانی‌شده (Rollback)",
    badgeClass: "bg-blue-100 text-blue-800 border-blue-200",
  },
  failed: {
    label: "ناموفق",
    badgeClass: "bg-red-100 text-red-800 border-red-200",
  },
};

export function AdminDiagnosticAlert({
  message,
  diagnostic,
  onRetry,
  retrying = false,
  onDismiss,
  compact = false,
}: AdminDiagnosticAlertProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const statusMeta = diagnostic
    ? OPERATION_STATUS_LABEL_FA[diagnostic.operationStatus]
    : null;

  return (
    <div
      role="alert"
      className={`rounded-xl border border-red-200 bg-red-50 text-red-900 ${
        compact ? "p-3 text-xs" : "p-4 text-xs sm:text-sm"
      } space-y-2.5`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 min-w-0">
            <p className="font-semibold text-[#991B1B] leading-relaxed">{message}</p>
            {diagnostic?.recommendedAction && (
              <p className="text-[11px] sm:text-xs text-red-800 leading-relaxed">
                اقدام پیشنهادی: {diagnostic.recommendedAction}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onRetry && (diagnostic ? diagnostic.retryable !== false : true) && (
            <button
              type="button"
              disabled={retrying}
              onClick={onRetry}
              className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#DC2626] hover:bg-red-100 disabled:opacity-50"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              {retrying ? "در حال تلاش..." : "تلاش مجدد"}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="بستن پیام خطا"
              className="rounded-lg p-1 text-red-700 hover:bg-red-100"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {diagnostic && (
        <div className="border-t border-red-200/80 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              {statusMeta && (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 font-semibold ${statusMeta.badgeClass}`}
                >
                  وضعیت عملیات: {statusMeta.label}
                </span>
              )}
              <span dir="ltr" className="font-mono text-red-800 bg-white/80 rounded px-1.5 py-0.5 border border-red-200">
                ID: {diagnostic.requestId}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-800 hover:underline"
            >
              <span>{detailsOpen ? "بستن جزئیات فنی" : "جزئیات فنی و عیب‌یابی"}</span>
              {detailsOpen ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {detailsOpen && (
            <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg bg-white/80 border border-red-200/80 p-2.5 text-[11px] text-slate-700">
              <div>
                <dt className="inline font-semibold text-slate-900">عملیات: </dt>
                <dd dir="ltr" className="inline font-mono">
                  {diagnostic.operation}
                </dd>
              </div>
              <div>
                <dt className="inline font-semibold text-slate-900">دسته / کد: </dt>
                <dd dir="ltr" className="inline font-mono">
                  {diagnostic.category} / {diagnostic.code}
                </dd>
              </div>
              {diagnostic.resourceId && (
                <div>
                  <dt className="inline font-semibold text-slate-900">شناسه منبع: </dt>
                  <dd dir="ltr" className="inline font-mono">
                    {diagnostic.resourceId}
                  </dd>
                </div>
              )}
              <div>
                <dt className="inline font-semibold text-slate-900">زمان ثبت: </dt>
                <dd dir="ltr" className="inline font-mono">
                  {new Date(diagnostic.timestamp).toLocaleString("fa-IR")}
                </dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
