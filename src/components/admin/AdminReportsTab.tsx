"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  Flag,
} from "lucide-react";
import { SUBJECTS, toPersianNumber } from "@/data/curriculum";
import {
  REPORT_CATEGORY_LABELS,
  REPORT_STATUS_LABELS,
  type ReportCategory,
  type ReportStatus,
} from "@/lib/reports";
import { ReportDetailModal } from "@/components/admin/ReportDetailModal";

export interface AdminReportRow {
  id: number;
  questionId: string;
  packageId: string;
  subject: string | null;
  grade: number | null;
  category: ReportCategory;
  description: string | null;
  reporterName: string | null;
  status: ReportStatus;
  adminNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  questionAvailable: boolean;
  questionText: string | null;
}

interface AdminReportsTabProps {
  onGoToQuestion: (questionId: string, packageId: string) => void;
  onStatsChanged: () => void;
}

function formatDateFa(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("fa-IR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function getSubjectLabel(slug: string | null): string {
  if (!slug) return "نامشخص";
  return SUBJECTS.find((s) => s.slug === slug)?.nameFa ?? slug;
}

const STATUS_BADGE: Record<ReportStatus, string> = {
  new: "bg-amber-50 text-amber-800 border-amber-200",
  reviewed: "bg-[#EFF6FF] text-[#1E40AF] border-blue-200",
  resolved: "bg-emerald-50 text-[#16A34A] border-emerald-200",
};

export function AdminReportsTab({
  onGoToQuestion,
  onStatsChanged,
}: AdminReportsTabProps) {
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | ReportStatus>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedReport, setSelectedReport] = useState<AdminReportRow | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/reports?status=${statusFilter}`);
      const data = (await res.json()) as {
        ok?: boolean;
        reports?: AdminReportRow[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || "خطا در دریافت گزارش‌ها.");
        return;
      }
      setReports(data.reports ?? []);
    } catch {
      setError("خطا در ارتباط با سرور.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void fetchReports();
  }, [fetchReports]);

  async function handleUpdateStatus(
    reportId: number,
    nextStatus: ReportStatus,
    note?: string
  ) {
    setUpdatingId(reportId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/reports/${reportId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...(note !== undefined ? { adminNote: note } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "خطا در به‌روزرسانی وضعیت گزارش.");
        return;
      }
      await fetchReports();
      onStatsChanged();
      if (selectedReport?.id === reportId) {
        setSelectedReport((prev) =>
          prev
            ? {
                ...prev,
                status: nextStatus,
                adminNote: note !== undefined ? note : prev.adminNote,
              }
            : null
        );
      }
    } catch {
      setError("خطا در ارتباط با سرور.");
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="card-surface p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Flag className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-bold text-base text-[#0F172A]">مدیریت گزارش‌های خطا</h2>
            <p className="text-xs text-slate-500">
              تیکت‌های ارسالی کاربران درباره سوالات آزمون
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: "همه" },
              { key: "new", label: "جدید" },
              { key: "reviewed", label: "بررسی‌شده" },
              { key: "resolved", label: "حل‌شده" },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setStatusFilter(item.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                statusFilter === item.key
                  ? "bg-[#2563EB] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-[#DC2626]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-slate-500">
          در حال بارگذاری گزارش‌ها...
        </div>
      ) : reports.length === 0 ? (
        <div className="card-surface p-8 text-center text-sm text-slate-500">
          گزارشی در این بخش وجود ندارد.
        </div>
      ) : (
        <div className="space-y-3">
          {reports.map((rep) => (
            <div
              key={rep.id}
              className={`card-surface p-4 sm:p-5 space-y-3 ${
                rep.status === "new" ? "border-amber-300/80" : ""
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                        STATUS_BADGE[rep.status]
                      }`}
                    >
                      {REPORT_STATUS_LABELS[rep.status]}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                      {REPORT_CATEGORY_LABELS[rep.category] ?? rep.category}
                    </span>
                    <span className="text-xs text-slate-500">
                      {getSubjectLabel(rep.subject)}
                      {rep.grade ? ` • پایه ${toPersianNumber(rep.grade)}` : ""}
                    </span>
                  </div>

                  <p className="text-xs text-slate-500">
                    شناسه سؤال:{" "}
                    <code className="bg-slate-100 px-1.5 py-0.5 rounded text-[#0F172A] break-all" dir="ltr">
                      {rep.questionId}
                    </code>{" "}
                    • گزارش‌دهنده: {rep.reporterName || "ناشناس"} •{" "}
                    {formatDateFa(rep.createdAt)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedReport(rep)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    جزئیات
                  </button>

                  <button
                    type="button"
                    onClick={() => onGoToQuestion(rep.questionId, rep.packageId)}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] px-3 py-1.5 text-xs font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    رفتن به سوال
                  </button>

                  {rep.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={updatingId === rep.id}
                      onClick={() => handleUpdateStatus(rep.id, "resolved")}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      حل شد
                    </button>
                  )}
                </div>
              </div>

              {rep.questionText ? (
                <p className="text-xs sm:text-sm text-slate-700 bg-slate-50 rounded-xl p-3 line-clamp-2">
                  {rep.questionText}
                </p>
              ) : (
                <p className="text-xs text-red-600 bg-red-50 rounded-xl p-2.5">
                  این سؤال از بانک سوالات حذف شده یا در دسترس نیست.
                </p>
              )}

              {rep.description && (
                <p className="text-xs text-slate-600 border-r-2 border-amber-400 pr-3">
                  <span className="font-semibold text-slate-800">توضیح کاربر: </span>
                  {rep.description}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      <ReportDetailModal
        report={selectedReport}
        updating={selectedReport ? updatingId === selectedReport.id : false}
        onClose={() => setSelectedReport(null)}
        onUpdateStatus={handleUpdateStatus}
        onGoToQuestion={onGoToQuestion}
      />
    </div>
  );
}
