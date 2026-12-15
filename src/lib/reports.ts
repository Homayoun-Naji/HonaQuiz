export type ReportCategory =
  | "wrong_question"
  | "wrong_answer"
  | "duplicate"
  | "other";

export type ReportStatus = "new" | "reviewed" | "resolved";

export const REPORT_CATEGORIES: { value: ReportCategory; label: string }[] = [
  { value: "wrong_question", label: "صورت سؤال اشتباهه" },
  { value: "wrong_answer", label: "پاسخ سؤال اشتباهه" },
  { value: "duplicate", label: "سؤال تکراریه" },
  { value: "other", label: "غیره" },
];

export const REPORT_CATEGORY_LABELS: Record<ReportCategory, string> = {
  wrong_question: "صورت سؤال اشتباهه",
  wrong_answer: "پاسخ سؤال اشتباهه",
  duplicate: "سؤال تکراریه",
  other: "غیره",
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  new: "جدید",
  reviewed: "بررسی‌شده",
  resolved: "حل‌شده",
};

export function isValidReportCategory(val: unknown): val is ReportCategory {
  return (
    val === "wrong_question" ||
    val === "wrong_answer" ||
    val === "duplicate" ||
    val === "other"
  );
}

export function isValidReportStatus(val: unknown): val is ReportStatus {
  return val === "new" || val === "reviewed" || val === "resolved";
}
