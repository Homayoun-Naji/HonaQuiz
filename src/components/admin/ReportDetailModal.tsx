"use client";

import { useState } from "react";
import { ExternalLink, Flag } from "lucide-react";
import { toPersianNumber } from "@/data/curriculum";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/ui/Modal";
import { REPORT_CATEGORY_LABELS, type ReportStatus } from "@/lib/reports";
import type { AdminReportRow } from "@/components/admin/AdminReportsTab";
import { RichMathText } from "@/components/math/RichMathText";
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import type { AdminDiagnosticInfo } from "@/lib/client-api";

interface ReportDetailModalProps {
  report: AdminReportRow | null;
  updating: boolean;
  updateError?: string | null;
  updateDiagnostic?: AdminDiagnosticInfo | null;
  onDismissError?: () => void;
  onClose: () => void;
  onUpdateStatus: (
    reportId: number,
    nextStatus: ReportStatus,
    adminNote: string
  ) => void;
  onGoToQuestion: (questionId: string, packageId: string) => void;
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

export function ReportDetailModal({
  report,
  updating,
  updateError = null,
  updateDiagnostic = null,
  onDismissError,
  onClose,
  onUpdateStatus,
  onGoToQuestion,
}: ReportDetailModalProps) {
  const [adminNote, setAdminNote] = useState(report?.adminNote || "");

  return (
    <Modal
      open={Boolean(report)}
      onClose={onClose}
      size="lg"
      ariaLabel="جزئیات گزارش"
    >
      {report && (
        <>
          <ModalHeader
            title={`جزئیات گزارش #${toPersianNumber(report.id)}`}
            onClose={onClose}
            icon={
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <Flag className="w-4 h-4" aria-hidden="true" />
              </div>
            }
          />

          <ModalBody className="space-y-4">
            <div className="space-y-2 text-xs sm:text-sm">
              <p>
                <span className="text-slate-500">دسته‌بندی: </span>
                <span className="font-semibold text-[#0F172A]">
                  {REPORT_CATEGORY_LABELS[report.category]}
                </span>
              </p>
              <p>
                <span className="text-slate-500">گزارش‌دهنده: </span>
                <span className="font-semibold text-[#0F172A]">
                  {report.reporterName || "ناشناس"}
                </span>
              </p>
              <p>
                <span className="text-slate-500">تاریخ ثبت: </span>
                <span>{formatDateFa(report.createdAt)}</span>
              </p>
              {report.description && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-xs leading-relaxed">
                  <span className="font-bold block mb-1">توضیح کاربر:</span>
                  {report.description}
                </div>
              )}
              {report.questionText && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs leading-relaxed">
                  <span className="font-bold block mb-1">متن سؤال:</span>
                  <RichMathText text={report.questionText} layout="rtl" />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                یادداشت مدیر (اختیاری)
              </label>
              <textarea
                rows={2}
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="نتیجه بررسی یا اقدام انجام‌شده..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>

            {updateError && (
              <AdminDiagnosticAlert
                message={updateError}
                diagnostic={updateDiagnostic}
                onDismiss={onDismissError}
                compact
              />
            )}
          </ModalBody>

          <ModalFooter>
            <button
              type="button"
              disabled={updating}
              onClick={() => onUpdateStatus(report.id, "reviewed", adminNote)}
              className="rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white px-3.5 py-2 text-xs font-semibold transition-colors"
            >
              ثبت به عنوان بررسی‌شده
            </button>
            <button
              type="button"
              disabled={updating}
              onClick={() => onUpdateStatus(report.id, "resolved", adminNote)}
              className="rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-50 text-white px-3.5 py-2 text-xs font-semibold transition-colors"
            >
              علامت‌گذاری حل‌شده
            </button>
            <button
              type="button"
              onClick={() => {
                const { questionId, packageId } = report;
                onClose();
                onGoToQuestion(questionId, packageId);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 text-[#1E40AF] px-3.5 py-2 text-xs font-semibold transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              رفتن به سوال
            </button>
          </ModalFooter>
        </>
      )}
    </Modal>
  );
}
