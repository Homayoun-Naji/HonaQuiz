"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import { Pagination } from "@/components/ui/Pagination";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
  type AdminDiagnosticInfo,
} from "@/lib/client-api";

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
  onAuthError?: (message: string) => void;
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
  onAuthError,
}: AdminReportsTabProps) {
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | ReportStatus>("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<AdminDiagnosticInfo | null>(null);

  const [selectedReport, setSelectedReport] = useState<AdminReportRow | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateDiagnostic, setUpdateDiagnostic] = useState<AdminDiagnosticInfo | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchReports = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const params = new URLSearchParams({
        status: statusFilter,
        page: String(page),
        limit: "20",
      });
      const res = await fetchWithTimeout(`/api/admin/reports?${params.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
        timeoutMs: 12_000,
      });
      if (controller.signal.aborted) return;

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(res, "خطا در دریافت گزارش‌ها.");
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setError(parsed.message);
        setErrorDiagnostic(parsed.diagnostic ?? null);
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        reports?: AdminReportRow[];
        total?: number;
        page?: number;
        totalPages?: number;
      } | null;
      if (controller.signal.aborted) return;

      if (!data?.ok) {
        setError("پاسخ سرور برای فهرست گزارش‌ها معتبر نبود. لطفاً دوباره تلاش کنید.");
        setErrorDiagnostic(null);
        return;
      }
      setError(null);
      setErrorDiagnostic(null);
      setReports(data.reports ?? []);
      setTotal(data.total ?? 0);
      setTotalPages(data.totalPages ?? 1);
      if (data.page && data.page !== page) {
        setPage(data.page);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(describeClientFetchException(err, "خطا در ارتباط با سرور.").message);
      setErrorDiagnostic(null);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [onAuthError, statusFilter, page]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void fetchReports();
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [fetchReports]);

  async function handleUpdateStatus(
    reportId: number,
    nextStatus: ReportStatus,
    note?: string
  ) {
    setUpdatingId(reportId);
    setError(null);
    setErrorDiagnostic(null);
    setUpdateError(null);
    setUpdateDiagnostic(null);
    try {
      const res = await fetchWithTimeout(`/api/admin/reports/${reportId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...(note !== undefined ? { adminNote: note } : {}),
        }),
        timeoutMs: 12_000,
      });

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "خطا در به‌روزرسانی وضعیت گزارش."
        );
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        if (selectedReport?.id === reportId) {
          setUpdateError(parsed.message);
          setUpdateDiagnostic(parsed.diagnostic ?? null);
        } else {
          setError(parsed.message);
          setErrorDiagnostic(parsed.diagnostic ?? null);
        }
        return;
      }

      const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!data?.ok) {
        const fallbackMsg = "پاسخ سرور برای تغییر وضعیت گزارش معتبر نبود.";
        if (selectedReport?.id === reportId) {
          setUpdateError(fallbackMsg);
        } else {
          setError(fallbackMsg);
        }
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
    } catch (err) {
      const msg = describeClientFetchException(err, "خطا در ارتباط با سرور.").message;
      if (selectedReport?.id === reportId) {
        setUpdateError(msg);
        setUpdateDiagnostic(null);
      } else {
        setError(msg);
        setErrorDiagnostic(null);
      }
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
              {toPersianNumber(total)} تیکت ارسالی کاربران درباره سوالات آزمون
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
              onClick={() => {
                setLoading(true);
                setStatusFilter(item.key);
                setPage(1);
              }}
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
        <AdminDiagnosticAlert
          message={error}
          diagnostic={errorDiagnostic}
          onRetry={() => void fetchReports()}
          retrying={loading}
          onDismiss={() => {
            setError(null);
            setErrorDiagnostic(null);
          }}
        />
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

      <Pagination
        variant="card"
        currentPage={page}
        totalPages={totalPages}
        disabled={loading}
        ariaLabel="صفحه‌بندی گزارش‌ها"
        onPageChange={(nextPage) => {
          setLoading(true);
          setPage(nextPage);
        }}
      />

      <ReportDetailModal
        key={selectedReport?.id ?? "none"}
        report={selectedReport}
        updating={selectedReport ? updatingId === selectedReport.id : false}
        updateError={updateError}
        updateDiagnostic={updateDiagnostic}
        onDismissError={() => {
          setUpdateError(null);
          setUpdateDiagnostic(null);
        }}
        onClose={() => {
          setSelectedReport(null);
          setUpdateError(null);
          setUpdateDiagnostic(null);
        }}
        onUpdateStatus={handleUpdateStatus}
        onGoToQuestion={onGoToQuestion}
      />
    </div>
  );
}
