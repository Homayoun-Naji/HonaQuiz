"use client";

import { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, Flag } from "lucide-react";
import { Modal, ModalBody, ModalHeader } from "@/components/ui/Modal";
import { useStudentAccount } from "@/components/StudentAuthProvider";
import { REPORT_CATEGORIES, type ReportCategory } from "@/lib/reports";
import {
  createClientRequestId,
  enqueueOfflineReport,
} from "@/lib/offline-outbox";
import { getOrCreateVisitorToken, getStoredFirstName } from "@/lib/storage";
import { fetchWithTimeout, parseApiErrorResponse } from "@/lib/client-api";

interface QuestionReportModalProps {
  questionId: string;
  packageId: string;
  onClose: () => void;
}

export function QuestionReportModal({
  questionId,
  packageId,
  onClose,
}: QuestionReportModalProps) {
  const { effectiveStorageOwnerId } = useStudentAccount();
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [description, setDescription] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [queuedOffline, setQueuedOffline] = useState(false);
  const clientReportIdRef = useRef<string>(createClientRequestId());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setValidationError(null);
    setSubmitError(null);

    if (!category) {
      setValidationError("لطفاً یکی از گزینه‌های گزارش را انتخاب کنید.");
      return;
    }

    if (category === "other" && description.trim().length === 0) {
      setValidationError("لطفاً برای گزینه «غیره»، توضیح مشکل را بنویسید.");
      return;
    }

    setSubmitting(true);
    const payload = {
      clientReportId: clientReportIdRef.current,
      questionId,
      packageId,
      category,
      description: category === "other" ? description.trim() : undefined,
      reporterName: getStoredFirstName() ?? undefined,
      visitorToken: getOrCreateVisitorToken() || undefined,
    };

    const outboxOwnerId = effectiveStorageOwnerId ?? "guest";

    async function queueOfflineSafely(fallbackMessage?: string): Promise<boolean> {
      try {
        await enqueueOfflineReport(payload, outboxOwnerId);
        setQueuedOffline(true);
        setSubmitted(true);
        return true;
      } catch (queueError) {
        const msg =
          queueError instanceof Error && queueError.message
            ? queueError.message
            : fallbackMessage ||
              "امکان ارسال آنلاین گزارش یا ذخیره در صف آفلاین این مرورگر وجود ندارد.";
        setSubmitError(msg);
        return false;
      }
    }

    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        await queueOfflineSafely();
        return;
      }

      const res = await fetchWithTimeout("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        timeoutMs: 15_000,
      });

      if (res.status >= 500) {
        await queueOfflineSafely(
          "سرور موقتاً در دسترس نیست و ذخیره گزارش در صف آفلاین مرورگر نیز ناموفق بود."
        );
        return;
      }

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "ثبت گزارش با خطا مواجه شد."
        );
        setSubmitError(parsed.message);
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
      };

      if (!data.ok) {
        setSubmitError("پاسخ سرور برای ثبت گزارش معتبر نبود. لطفاً دوباره تلاش کنید.");
        return;
      }

      setQueuedOffline(false);
      setSubmitted(true);
    } catch {
      await queueOfflineSafely();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      ariaLabelledBy="report-dialog-title"
    >
      <ModalHeader
        title="گزارش خطای سؤال"
        subtitle="کمک شما باعث بهبود کیفیت بانک تست می‌شود"
        titleId="report-dialog-title"
        onClose={onClose}
        closeLabel="بستن پنجره گزارش"
        icon={
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Flag className="w-4 h-4" aria-hidden="true" />
          </div>
        }
      />

      <ModalBody>
        {submitted ? (
          <div className="space-y-4 text-center py-2">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                queuedOffline
                  ? "bg-amber-50 text-amber-700"
                  : "bg-emerald-50 text-[#16A34A]"
              }`}
            >
              {queuedOffline ? (
                <Clock className="w-6 h-6" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-[#0F172A]">
                {queuedOffline
                  ? "گزارش شما در صف آفلاین ذخیره شد"
                  : "گزارش شما با موفقیت ثبت شد"}
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {queuedOffline
                  ? "به محض برقراری اتصال اینترنت، این گزارش به‌صورت خودکار و بدون نیاز به اقدام مجدد ارسال خواهد شد."
                  : "ممنون از دقت شما! تیم مدیریت گزارش را بررسی خواهد کرد."}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold py-2.5 px-4 text-sm transition-colors"
            >
              بستن
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <fieldset className="space-y-2.5">
              <legend className="text-xs font-semibold text-slate-700 mb-1">
                نوع مشکل را انتخاب کنید:
              </legend>
              {REPORT_CATEGORIES.map((opt) => {
                const selected = category === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer transition-colors text-sm ${
                      selected
                        ? "border-[#2563EB] bg-[#EFF6FF] text-[#1E40AF] font-semibold"
                        : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="report-category"
                      value={opt.value}
                      checked={selected}
                      onChange={() => {
                        setCategory(opt.value);
                        setValidationError(null);
                        setSubmitError(null);
                      }}
                      className="w-4 h-4 text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </fieldset>

            {category === "other" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="report-other-description"
                  className="block text-xs font-semibold text-slate-700"
                >
                  توضیحات مشکل <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  id="report-other-description"
                  rows={3}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (e.target.value.trim().length > 0) {
                      setValidationError(null);
                    }
                  }}
                  placeholder="لطفاً مشکل سؤال یا پاسخ را دقیق بنویسید..."
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:ring-2 ${
                    validationError && description.trim().length === 0
                      ? "border-[#DC2626] focus:ring-[#DC2626]"
                      : "border-slate-300 focus:ring-[#2563EB]"
                  }`}
                />
              </div>
            )}

            {(validationError || submitError) && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-[#DC2626]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{validationError || submitError}</span>
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold py-2.5 px-4 text-sm transition-colors"
              >
                {submitting ? "در حال ارسال..." : "ارسال گزارش"}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors"
              >
                انصراف
              </button>
            </div>
          </form>
        )}
      </ModalBody>
    </Modal>
  );
}
