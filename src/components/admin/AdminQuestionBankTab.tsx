"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  formatOfficialExamBadge,
  formatQuestionTextbookSource,
  GRADE_LABELS,
  SUBJECTS,
  toPersianNumber,
} from "@/data/curriculum";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Pagination } from "@/components/ui/Pagination";
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import {
  buildTextbookSourceFromForm,
  QuestionFormModal,
  type QuestionFormState,
} from "@/components/admin/QuestionFormModal";
import { RichMathText } from "@/components/math/RichMathText";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
  type AdminDiagnosticInfo,
} from "@/lib/client-api";
import { shouldUseMathLayout } from "@/lib/math";
import type { Question } from "@/types/quiz";

const MAX_ARCHIVE_IMPORT_BYTES = 25 * 1024 * 1024;

interface ManagedQuestion extends Question {
  packageId: string;
  isCustomOrEdited?: boolean;
}

interface AdminQuestionBankTabProps {
  focusedQuestion: { questionId: string; packageId?: string } | null;
  onClearFocus: () => void;
  onStatsChanged: () => void;
  onAuthError?: (message: string) => void;
}

const GRADE_FILTER_OPTIONS: DropdownOption<string>[] = [
  { value: "", label: "همه پایه‌ها" },
  { value: "10", label: "پایه دهم" },
  { value: "11", label: "پایه یازدهم" },
  { value: "12", label: "پایه دوازدهم" },
];

const TYPE_FILTER_OPTIONS: DropdownOption<string>[] = [
  { value: "", label: "همه انواع" },
  { value: "original", label: "تألیفی" },
  { value: "official", label: "سراسری" },
];

function createEmptyForm(defaultPackageId: string): QuestionFormState {
  return {
    packageId: defaultPackageId,
    subject: "logic",
    grade: 10,
    chapter: "",
    topic: "",
    type: "original",
    examYear: "1404",
    examSession: "",
    source: "تألیفی هُنا کوئیز",
    text: "",
    options: ["", "", "", ""],
    correctIndex: 0,
    explanation: "",
    validationStatus: "verified",
    textbookSourceStatus: "unmapped",
    textbookTitle: "",
    textbookCode: "",
    textbookSubject: "logic",
    textbookGrade: 10,
    textbookLessonTitle: "",
    textbookPageNumber: "",
  };
}

function questionToForm(q: ManagedQuestion): QuestionFormState {
  const tb = q.textbookSource;
  const isMapped = tb?.status === "mapped";
  return {
    id: q.id,
    packageId: q.packageId,
    subject: q.subject,
    grade: q.grade,
    chapter: q.chapter,
    topic: q.topic,
    type: q.type,
    examYear: q.examYear ? String(q.examYear) : "1404",
    examSession: q.examSession ?? "",
    source: q.source,
    text: q.text,
    images: q.images,
    options: [...q.options] as [string, string, string, string],
    correctIndex: q.correctIndex,
    explanation: q.explanation,
    validationStatus: q.validationStatus,
    textbookSourceStatus: isMapped ? "mapped" : "unmapped",
    textbookTitle: isMapped ? (tb.textbookTitle ?? "") : "",
    textbookCode: isMapped ? (tb.textbookCode ?? "") : "",
    textbookSubject: isMapped && tb.subject ? tb.subject : q.subject,
    textbookGrade: isMapped && tb.grade ? tb.grade : q.grade,
    textbookLessonTitle: isMapped ? (tb.lessonTitle ?? "") : "",
    textbookPageNumber:
      isMapped && typeof tb.pageNumber === "number" ? String(tb.pageNumber) : "",
  };
}

export function AdminQuestionBankTab({
  focusedQuestion,
  onClearFocus,
  onStatsChanged,
  onAuthError,
}: AdminQuestionBankTabProps) {
  const [questions, setQuestions] = useState<ManagedQuestion[]>([]);
  const [packages, setPackages] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<AdminDiagnosticInfo | null>(null);
  const [focusError, setFocusError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const subjectFilterOptions: DropdownOption<string>[] = useMemo(
    () => [
      { value: "", label: "همه دروس" },
      ...SUBJECTS.map((s) => ({ value: s.slug, label: s.nameFa })),
    ],
    []
  );

  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [form, setForm] = useState<QuestionFormState>(() =>
    createEmptyForm("logic-10-pkg-01")
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [formDiagnostic, setFormDiagnostic] = useState<AdminDiagnosticInfo | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ManagedQuestion | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [lastFailedImportFile, setLastFailedImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState<{
    type: "success" | "error";
    title: string;
    details?: string[];
    diagnostic?: AdminDiagnosticInfo | null;
  } | null>(null);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) return;
    const timer = window.setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput, search]);

  const fetchQuestions = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
      });
      if (search.trim()) params.set("search", search.trim());
      if (subjectFilter) params.set("subject", subjectFilter);
      if (gradeFilter) params.set("grade", gradeFilter);
      if (typeFilter) params.set("type", typeFilter);

      const res = await fetchWithTimeout(`/api/admin/questions?${params.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
        timeoutMs: 15_000,
      });

      if (controller.signal.aborted) return;

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "خطا در بارگذاری بانک سوالات."
        );
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setError(parsed.message);
        setErrorDiagnostic(parsed.diagnostic ?? null);
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        questions?: ManagedQuestion[];
        packages?: string[];
        total?: number;
        page?: number;
        totalPages?: number;
      } | null;

      if (controller.signal.aborted) return;

      if (!data?.ok) {
        setError("پاسخ سرور برای فهرست سوالات معتبر نبود.");
        setErrorDiagnostic(null);
        return;
      }

      setError(null);
      setErrorDiagnostic(null);
      setQuestions(data.questions ?? []);
      if (data.packages) setPackages(data.packages);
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
  }, [gradeFilter, onAuthError, page, search, subjectFilter, typeFilter]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void fetchQuestions();
    });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [fetchQuestions]);

  // Handle direct navigation from Reports ("رفتن به سوال")
  useEffect(() => {
    if (!focusedQuestion) return;
    let cancelled = false;

    async function loadFocused() {
      setFocusError(null);
      try {
        const params = new URLSearchParams();
        if (focusedQuestion?.packageId) {
          params.set("packageId", focusedQuestion.packageId);
        }
        const res = await fetchWithTimeout(
          `/api/admin/questions/${encodeURIComponent(
            focusedQuestion!.questionId
          )}?${params.toString()}`,
          { timeoutMs: 12_000 }
        );
        if (cancelled) return;

        if (!res.ok) {
          const parsed = await parseApiErrorResponse(
            res,
            "سؤال مورد نظر در بانک سوالات یافت نشد یا حذف شده است."
          );
          if (parsed.isAuthError) {
            onAuthError?.(parsed.message);
          }
          setFocusError(parsed.message);
          onClearFocus();
          return;
        }

        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          question?: ManagedQuestion;
        } | null;
        if (cancelled) return;

        if (!data?.ok || !data.question) {
          setFocusError("سؤال مورد نظر در بانک سوالات یافت نشد یا حذف شده است.");
          onClearFocus();
          return;
        }

        setSearchInput(data.question.id);
        setSearch(data.question.id);
        setPage(1);
        setForm(questionToForm(data.question));
        setFormError(null);
        setFormDiagnostic(null);
        setModalMode("edit");
        onClearFocus();
      } catch (err) {
        if (!cancelled) {
          setFocusError(
            describeClientFetchException(
              err,
              "خطا در دریافت اطلاعات سؤال ارجاع‌شده."
            ).message
          );
          onClearFocus();
        }
      }
    }

    void loadFocused();
    return () => {
      cancelled = true;
    };
  }, [focusedQuestion, onAuthError, onClearFocus]);

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormDiagnostic(null);
    setSaving(true);

    try {
      const payload = {
        id: form.id,
        packageId: form.packageId,
        subject: form.subject,
        grade: form.grade,
        chapter: form.chapter,
        topic: form.topic,
        type: form.type,
        examYear: form.type === "official" ? Number(form.examYear) : undefined,
        examSession:
          form.type === "official" && form.examSession.trim()
            ? form.examSession.trim()
            : undefined,
        source: form.source,
        textbookSource: buildTextbookSourceFromForm(form),
        text: form.text,
        images: form.images,
        options: form.options,
        correctIndex: form.correctIndex,
        explanation: form.explanation,
        validationStatus: form.validationStatus,
      };

      const isEdit = modalMode === "edit" && form.id;
      const url = isEdit
        ? `/api/admin/questions/${encodeURIComponent(form.id!)}`
        : "/api/admin/questions";
      const method = isEdit ? "PATCH" : "POST";

      const res = await fetchWithTimeout(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        timeoutMs: 20_000,
      });

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(res, "خطا در ذخیره سؤال.");
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setFormError(parsed.message);
        setFormDiagnostic(parsed.diagnostic ?? null);
        return;
      }

      const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!data?.ok) {
        setFormError("پاسخ سرور برای ذخیره سؤال معتبر نبود.");
        return;
      }

      setModalMode(null);
      await fetchQuestions();
      onStatsChanged();
    } catch (err) {
      setFormError(describeClientFetchException(err, "خطا در ارتباط با سرور.").message);
      setFormDiagnostic(null);
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const deletedId = deleteTarget.id;
    setDeleting(true);
    setError(null);
    setErrorDiagnostic(null);
    try {
      const res = await fetchWithTimeout(
        `/api/admin/questions/${encodeURIComponent(
          deleteTarget.id
        )}?packageId=${encodeURIComponent(deleteTarget.packageId)}`,
        { method: "DELETE", timeoutMs: 15_000 }
      );

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(res, "خطا در حذف سؤال.");
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setError(parsed.message);
        setErrorDiagnostic(parsed.diagnostic ?? null);
        setDeleteTarget(null);
        return;
      }

      const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!data?.ok) {
        setError("پاسخ سرور هنگام حذف سؤال معتبر نبود.");
        setDeleteTarget(null);
        return;
      }

      setDeleteTarget(null);
      setArchiveNotice({
        type: "success",
        title: `سؤال «${deletedId}» با موفقیت حذف شد.`,
      });
      await fetchQuestions();
      onStatsChanged();
    } catch (err) {
      setError(
        describeClientFetchException(
          err,
          "خطا در ارتباط با سرور هنگام حذف سؤال."
        ).message
      );
      setErrorDiagnostic(null);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleExportArchive() {
    setExporting(true);
    setArchiveNotice(null);
    try {
      const res = await fetchWithTimeout("/api/admin/question-bank/export", {
        timeoutMs: 60_000,
      });
      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "خطا در تهیه خروجی فشرده بانک سوالات."
        );
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setArchiveNotice({
          type: "error",
          title: parsed.message,
          diagnostic: parsed.diagnostic ?? null,
        });
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match
        ? match[1]
        : `honaquiz-question-bank-${new Date().toISOString().slice(0, 10)}.json.gz`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      const pkgCount = res.headers.get("X-HonaQuiz-Package-Count");
      const qCount = res.headers.get("X-HonaQuiz-Question-Count");
      setArchiveNotice({
        type: "success",
        title: "خروجی فشرده بانک سوالات با موفقیت دانلود شد.",
        details:
          pkgCount && qCount
            ? [
                `${toPersianNumber(pkgCount)} بسته آزمون و ${toPersianNumber(qCount)} سؤال در فایل «${filename}» ذخیره شد.`,
              ]
            : undefined,
      });
    } catch (err) {
      setArchiveNotice({
        type: "error",
        title: describeClientFetchException(
          err,
          "خطا در ارتباط با سرور هنگام دریافت خروجی فشرده."
        ).message,
      });
    } finally {
      setExporting(false);
    }
  }

  function handleSelectImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    setArchiveNotice(null);
    setLastFailedImportFile(null);

    if (file.size === 0) {
      setArchiveNotice({
        type: "error",
        title: "فایل انتخاب‌شده خالی است و محتوایی برای درون‌ریزی ندارد.",
      });
      return;
    }

    if (file.size > MAX_ARCHIVE_IMPORT_BYTES) {
      setArchiveNotice({
        type: "error",
        title: "حجم فایل آرشیو از سقف مجاز (۲۵ مگابایت) بیشتر است.",
      });
      return;
    }

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".gz")) {
      setArchiveNotice({
        type: "error",
        title: "فرمت فایل نامعتبر است. لطفاً فایل فشرده با پسوند .json.gz انتخاب کنید.",
      });
      return;
    }

    setPendingImportFile(file);
  }

  async function handleConfirmImport() {
    if (!pendingImportFile) return;
    const candidateFile = pendingImportFile;
    setImporting(true);
    setArchiveNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", candidateFile);

      const res = await fetchWithTimeout("/api/admin/question-bank/import", {
        method: "POST",
        body: formData,
        timeoutMs: 60_000,
      });

      if (!res.ok) {
        const parsed = await parseApiErrorResponse(
          res,
          "ورود آرشیو بانک سوالات ناموفق بود."
        );
        if (parsed.isAuthError) {
          onAuthError?.(parsed.message);
        }
        setLastFailedImportFile(parsed.retryable ? candidateFile : null);
        setArchiveNotice({
          type: "error",
          title: parsed.message,
          details: parsed.errors ? parsed.errors.slice(0, 10) : undefined,
          diagnostic: parsed.diagnostic ?? null,
        });
        setPendingImportFile(null);
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        importedPackages?: number;
        importedQuestions?: number;
        overridesApplied?: { upserts: number; deletes: number };
        backup?: { id: string; checksumSha256: string };
      } | null;

      if (!data?.ok) {
        setLastFailedImportFile(candidateFile);
        setArchiveNotice({
          type: "error",
          title: "پاسخ سرور برای نتیجه درون‌ریزی آرشیو کامل نبود.",
        });
        setPendingImportFile(null);
        return;
      }

      setPendingImportFile(null);
      setLastFailedImportFile(null);
      setArchiveNotice({
        type: "success",
        title: "درون‌ریزی آرشیو بانک سوالات با موفقیت انجام شد.",
        details: [
          `تعداد بسته‌های واردشده: ${toPersianNumber(data.importedPackages ?? 0)} | تعداد سوالات: ${toPersianNumber(data.importedQuestions ?? 0)}`,
          `تغییرات پایگاه داده نسبت به منبع پایه: ${toPersianNumber(data.overridesApplied?.upserts ?? 0)} ویرایش/افزودن، ${toPersianNumber(data.overridesApplied?.deletes ?? 0)} حذف`,
          ...(data.backup
            ? [`شناسه پشتیبان تأییدشده پیش از جایگزینی: ${data.backup.id}`]
            : []),
        ],
      });
      setPage(1);
      await fetchQuestions();
      onStatsChanged();
    } catch (err) {
      setLastFailedImportFile(candidateFile);
      setArchiveNotice({
        type: "error",
        title: describeClientFetchException(
          err,
          "خطا در ارتباط با سرور هنگام ارسال فایل آرشیو."
        ).message,
      });
      setPendingImportFile(null);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="card-surface p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
              <BookOpen className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-bold text-base text-[#0F172A]">بانک سوالات</h2>
              <p className="text-xs text-slate-500">
                {toPersianNumber(total)} سؤال در نتایج فیلتر
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".gz,.json.gz,application/gzip"
              onChange={handleSelectImportFile}
              className="hidden"
              aria-label="انتخاب فایل آرشیو فشرده بانک سوالات"
            />
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportArchive()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-semibold px-3.5 py-2 text-xs sm:text-sm transition-colors"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              {exporting ? "در حال آماده‌سازی..." : "خروجی فشرده (.json.gz)"}
            </button>

            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-[#EFF6FF] hover:bg-blue-100 disabled:opacity-50 text-[#1E40AF] font-semibold px-3.5 py-2 text-xs sm:text-sm transition-colors"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              ورود آرشیو (.json.gz)
            </button>

            <button
              type="button"
              onClick={() => {
                setForm(createEmptyForm(packages[0] || "logic-10-pkg-01"));
                setFormError(null);
                setFormDiagnostic(null);
                setModalMode("create");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-4 py-2 text-xs sm:text-sm transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              افزودن سؤال جدید
            </button>
          </div>
        </div>

        <p className="text-[11px] sm:text-xs text-slate-500 leading-relaxed">
          توجه: فایل فشرده{" "}
          <code className="bg-slate-100 px-1 py-0.5 rounded" dir="ltr">
            .json.gz
          </code>{" "}
          شامل متن سوالات، گزینه‌ها، کلید پاسخ، پاسخ تشریحی، متادیتای کتاب درسی و{" "}
          <strong>نشانی ارجاع تصاویر</strong> است و فایل باینری تصاویر را دربرنمی‌گیرد؛
          هنگام درون‌ریزی، فایل‌های تصویر ارجاع‌شده باید از قبل در پوشه{" "}
          <code className="bg-slate-100 px-1 py-0.5 rounded" dir="ltr">
            public/images/questions/
          </code>{" "}
          سرور موجود باشند.
        </p>

        {/* Search and Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="جستجو در متن، شناسه، مبحث..."
              aria-label="جستجو در بانک سوالات"
              className="search-input-custom-clear w-full rounded-xl border border-slate-300 pr-9 pl-9 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setSearch("");
                  setPage(1);
                }}
                aria-label="پاک کردن جستجو"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <Dropdown
            options={subjectFilterOptions}
            value={subjectFilter}
            onChange={(val) => {
              setSubjectFilter(val);
              setPage(1);
            }}
            ariaLabel="فیلتر درس"
          />

          <Dropdown
            options={GRADE_FILTER_OPTIONS}
            value={gradeFilter}
            onChange={(val) => {
              setGradeFilter(val);
              setPage(1);
            }}
            ariaLabel="فیلتر پایه"
          />

          <Dropdown
            options={TYPE_FILTER_OPTIONS}
            value={typeFilter}
            onChange={(val) => {
              setTypeFilter(val);
              setPage(1);
            }}
            ariaLabel="فیلتر نوع سؤال"
          />
        </div>
      </div>

      {archiveNotice &&
        (archiveNotice.type === "success" ? (
          <div className="flex items-start justify-between gap-3 p-4 rounded-xl border text-xs sm:text-sm bg-emerald-50 border-emerald-200 text-emerald-900">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
                <span>{archiveNotice.title}</span>
              </div>
              {archiveNotice.details && archiveNotice.details.length > 0 && (
                <ul className="list-disc pr-5 space-y-0.5 text-xs opacity-90">
                  {archiveNotice.details.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
            <button
              type="button"
              onClick={() => setArchiveNotice(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              بستن
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <AdminDiagnosticAlert
              message={archiveNotice.title}
              diagnostic={archiveNotice.diagnostic}
              onRetry={
                lastFailedImportFile
                  ? () => setPendingImportFile(lastFailedImportFile)
                  : undefined
              }
              onDismiss={() => {
                setArchiveNotice(null);
                setLastFailedImportFile(null);
              }}
            />
            {archiveNotice.details && archiveNotice.details.length > 0 && (
              <ul className="rounded-xl border border-red-200 bg-red-50/70 list-disc pr-8 pl-4 py-2.5 space-y-1 text-xs text-red-900">
                {archiveNotice.details.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        ))}

      {focusError && (
        <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>{focusError}</span>
          </div>
          <button
            type="button"
            onClick={() => setFocusError(null)}
            className="text-xs font-semibold underline"
          >
            بستن
          </button>
        </div>
      )}

      {error && (
        <AdminDiagnosticAlert
          message={error}
          diagnostic={errorDiagnostic}
          onRetry={() => void fetchQuestions()}
          retrying={loading}
          onDismiss={() => {
            setError(null);
            setErrorDiagnostic(null);
          }}
        />
      )}

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-slate-500">
          در حال بارگذاری سوالات...
        </div>
      ) : questions.length === 0 ? (
        <div className="card-surface p-8 text-center text-sm text-slate-500">
          سؤالی با این مشخصات یافت نشد.
        </div>
      ) : (
        <div className="space-y-3">
          {questions.map((q) => {
            const subjectName =
              SUBJECTS.find((s) => s.slug === q.subject)?.nameFa ?? q.subject;
            const textbookLabel = formatQuestionTextbookSource(q.textbookSource);
            return (
              <div key={`${q.packageId}-${q.id}`} className="card-surface p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#1E40AF] font-semibold">
                      {subjectName} • {GRADE_LABELS[q.grade]}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {q.type === "official"
                        ? formatOfficialExamBadge(q.examYear, q.examSession)
                        : "تألیفی"}
                    </span>
                    {textbookLabel ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#16A34A] border border-emerald-200 font-medium">
                        {textbookLabel}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-50 text-slate-500 border border-slate-200">
                        منبع درسی ثبت‌نشده
                      </span>
                    )}
                    <span className="text-slate-500">
                      {q.chapter} • {q.topic}
                    </span>
                    <code className="bg-slate-100 px-1.5 py-0.5 rounded text-[11px] break-all" dir="ltr">
                      {q.id}
                    </code>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setForm(questionToForm(q));
                        setFormError(null);
                        setModalMode("edit");
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      مشاهده / ویرایش
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(q)}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 px-3 py-1.5 text-xs font-medium text-[#DC2626]"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      حذف
                    </button>
                  </div>
                </div>

                <div className="text-sm font-semibold text-[#0F172A] leading-relaxed">
                  <RichMathText
                    text={q.text}
                    layout={shouldUseMathLayout(q.subject) ? "math" : "rtl"}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Pagination
        variant="card"
        currentPage={page}
        totalPages={totalPages}
        disabled={loading}
        ariaLabel="صفحه‌بندی بانک سوالات"
        onPageChange={(nextPage) => {
          setLoading(true);
          setPage(nextPage);
        }}
      />

      <QuestionFormModal
        mode={modalMode}
        form={form}
        packages={packages}
        saving={saving}
        error={formError}
        errorDiagnostic={formDiagnostic}
        onAuthError={onAuthError}
        onChange={setForm}
        onSubmit={handleSaveForm}
        onClose={() => {
          setModalMode(null);
          setFormError(null);
          setFormDiagnostic(null);
        }}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="تأیید حذف سؤال"
        confirmLabel="بله، حذف شود"
        loading={deleting}
        destructive
        description={
          deleteTarget ? (
            <>
              آیا از حذف سؤال{" "}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded" dir="ltr">
                {deleteTarget.id}
              </code>{" "}
              مطمئن هستید؟ این عملیات سؤال را از آزمون‌های کاربران نیز حذف می‌کند.
            </>
          ) : null
        }
      />
      <ConfirmModal
        open={Boolean(pendingImportFile)}
        onClose={() => {
          if (!importing) setPendingImportFile(null);
        }}
        onConfirm={handleConfirmImport}
        title="تأیید درون‌ریزی آرشیو بانک سوالات"
        confirmLabel="بله، جایگزینی انجام شود"
        loading={importing}
        description={
          pendingImportFile ? (
            <>
              فایل{" "}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded" dir="ltr">
                {pendingImportFile.name}
              </code>{" "}
              ابتدا به‌طور کامل اعتبارسنجی می‌شود. پیش از اعمال هر تغییری، یک نسخه پشتیبان
              از وضعیت فعلی بانک سوالات تهیه و تأیید شده و سپس داده‌های بانک به‌صورت
              اتمیک جایگزین می‌شوند. توجه داشته باشید که فایل‌های باینری تصاویر داخل آرشیو
              نیستند و تنها نشانی ارجاع آن‌ها بررسی و بازیابی می‌شود.
            </>
          ) : null
        }
      />
    </div>
  );
}
