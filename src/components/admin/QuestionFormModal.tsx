"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Eye,
  ImagePlus,
  PenLine,
  RefreshCw,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  getCategory,
  SUBJECTS,
  toPersianNumber,
} from "@/data/curriculum";
import { QuestionCardContent } from "@/components/QuestionCardContent";
import { AdminDiagnosticAlert } from "@/components/admin/AdminDiagnosticAlert";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import { Modal, ModalBody, ModalHeader } from "@/components/ui/Modal";
import {
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
  type AdminDiagnosticInfo,
} from "@/lib/client-api";
import {
  validateLatexExpressions,
  type LatexValidationIssue,
} from "@/lib/math";
import { validateAndNormalizeTextbookSource } from "@/lib/textbook-source";
import type {
  Grade,
  Question,
  QuestionImage,
  QuestionImagePlacement,
  QuestionTextbookSource,
  QuestionType,
  SubjectSlug,
  TextbookSourceMappingStatus,
} from "@/types/quiz";

export interface QuestionFormState {
  id?: string;
  packageId: string;
  subject: SubjectSlug;
  grade: Grade;
  chapter: string;
  topic: string;
  type: QuestionType;
  examYear: string;
  examSession: string;
  source: string;
  text: string;
  images?: QuestionImage[];
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  validationStatus: "verified" | "pending";
  textbookSourceStatus: TextbookSourceMappingStatus;
  textbookTitle: string;
  textbookCode: string;
  textbookSubject: SubjectSlug;
  textbookGrade: Grade;
  textbookLessonTitle: string;
  textbookPageNumber: string;
}

const MAX_IMAGE_UPLOAD_BYTES = 4 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

interface QuestionFormModalProps {
  mode: "create" | "edit" | null;
  form: QuestionFormState;
  packages: string[];
  saving: boolean;
  error: string | null;
  errorDiagnostic?: AdminDiagnosticInfo | null;
  onAuthError?: (message: string) => void;
  onChange: (next: QuestionFormState) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

const GRADE_OPTIONS: DropdownOption<string>[] = [
  { value: "10", label: "دهم" },
  { value: "11", label: "یازدهم" },
  { value: "12", label: "دوازدهم" },
];

const TYPE_OPTIONS: DropdownOption<QuestionType>[] = [
  { value: "original", label: "تألیفی" },
  { value: "official", label: "سراسری" },
];

const PLACEMENT_OPTIONS: DropdownOption<QuestionImagePlacement>[] = [
  { value: "question", label: "در صورت سؤال" },
  { value: "explanation", label: "در پاسخ تشریحی" },
];

const VALID_SUBJECT_SET = new Set<string>(SUBJECTS.map((s) => s.slug));
const VALID_GRADE_SET = new Set<number>([10, 11, 12]);

export function buildTextbookSourceFromForm(
  form: QuestionFormState
): QuestionTextbookSource {
  if (form.textbookSourceStatus === "unmapped") {
    return { status: "unmapped" };
  }

  const pageStr = form.textbookPageNumber.trim();
  const parsedPage = pageStr ? Number(pageStr) : undefined;

  return {
    status: "mapped",
    ...(form.textbookTitle.trim() ? { textbookTitle: form.textbookTitle.trim() } : {}),
    ...(form.textbookCode.trim() ? { textbookCode: form.textbookCode.trim() } : {}),
    subject: form.textbookSubject,
    grade: form.textbookGrade,
    ...(form.textbookLessonTitle.trim()
      ? { lessonTitle: form.textbookLessonTitle.trim() }
      : {}),
    ...(parsedPage !== undefined && Number.isFinite(parsedPage)
      ? { pageNumber: parsedPage }
      : {}),
  };
}

interface FieldLatexDiagnostic {
  fieldLabel: string;
  issues: LatexValidationIssue[];
}

export function QuestionFormModal({
  mode,
  form,
  packages,
  saving,
  error,
  errorDiagnostic = null,
  onAuthError,
  onChange,
  onSubmit,
  onClose,
}: QuestionFormModalProps) {
  const [mobileTab, setMobileTab] = useState<"edit" | "preview">("edit");
  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageErrorDiagnostic, setImageErrorDiagnostic] =
    useState<AdminDiagnosticInfo | null>(null);
  const [localValidationError, setLocalValidationError] = useState<string | null>(null);
  const [newImagePlacement, setNewImagePlacement] =
    useState<QuestionImagePlacement>("question");
  const addImageInputRef = useRef<HTMLInputElement | null>(null);
  const replaceImageInputRef = useRef<HTMLInputElement | null>(null);
  const replaceIndexRef = useRef<number | null>(null);

  const packageOptions: DropdownOption<string>[] = useMemo(() => {
    const list = packages.length > 0 ? packages : [form.packageId];
    return list.map((pkg) => ({ value: pkg, label: pkg }));
  }, [packages, form.packageId]);

  const subjectOptions: DropdownOption<SubjectSlug>[] = useMemo(
    () => SUBJECTS.map((s) => ({ value: s.slug, label: s.nameFa })),
    []
  );

  // Live KaTeX diagnostics across stem, all 4 options, and explanation
  const latexDiagnostics = useMemo(() => {
    const byField: {
      text: LatexValidationIssue[];
      options: [
        LatexValidationIssue[],
        LatexValidationIssue[],
        LatexValidationIssue[],
        LatexValidationIssue[],
      ];
      explanation: LatexValidationIssue[];
    } = {
      text: validateLatexExpressions(form.text),
      options: [
        validateLatexExpressions(form.options[0]),
        validateLatexExpressions(form.options[1]),
        validateLatexExpressions(form.options[2]),
        validateLatexExpressions(form.options[3]),
      ],
      explanation: validateLatexExpressions(form.explanation),
    };

    const all: FieldLatexDiagnostic[] = [];
    if (byField.text.length > 0) {
      all.push({ fieldLabel: "صورت سؤال", issues: byField.text });
    }
    byField.options.forEach((issues, idx) => {
      if (issues.length > 0) {
        all.push({
          fieldLabel: `گزینه ${toPersianNumber(idx + 1)}`,
          issues,
        });
      }
    });
    if (byField.explanation.length > 0) {
      all.push({ fieldLabel: "پاسخ تشریحی", issues: byField.explanation });
    }

    const totalCount = all.reduce((sum, item) => sum + item.issues.length, 0);
    return { byField, all, totalCount };
  }, [form.text, form.options, form.explanation]);

  // Live structured textbook source validation
  const textbookValidation = useMemo(() => {
    if (form.textbookSourceStatus === "unmapped") {
      return { ok: true as const, value: { status: "unmapped" as const } };
    }
    const candidate = {
      status: "mapped",
      textbookTitle: form.textbookTitle,
      textbookCode: form.textbookCode || undefined,
      subject: form.textbookSubject,
      grade: form.textbookGrade,
      lessonTitle: form.textbookLessonTitle,
      pageNumber: form.textbookPageNumber.trim()
        ? Number(form.textbookPageNumber.trim())
        : undefined,
    };
    return validateAndNormalizeTextbookSource(candidate, {
      validSubjects: VALID_SUBJECT_SET,
      validGrades: VALID_GRADE_SET,
    });
  }, [
    form.textbookSourceStatus,
    form.textbookTitle,
    form.textbookCode,
    form.textbookSubject,
    form.textbookGrade,
    form.textbookLessonTitle,
    form.textbookPageNumber,
  ]);

  // Construct preview Question matching student-facing schema
  const previewQuestion: Question = useMemo(() => {
    const validPreviewImages = (form.images ?? []).filter(
      (img) => img.src && img.width > 0 && img.height > 0
    );
    return {
      id: form.id || "admin-live-preview",
      subject: form.subject,
      grade: form.grade,
      chapter: form.chapter.trim() || "فصل / درس",
      topic: form.topic.trim() || "مبحث سؤال",
      type: form.type,
      ...(form.type === "official" && form.examYear
        ? { examYear: Number(form.examYear) || 1404 }
        : {}),
      ...(form.type === "official" && form.examSession.trim()
        ? { examSession: form.examSession.trim() }
        : {}),
      source: form.source.trim() || "منبع سؤال",
      textbookSource: textbookValidation.ok
        ? textbookValidation.value
        : buildTextbookSourceFromForm(form),
      text: form.text || "متن صورت سؤال در این بخش نمایش داده می‌شود...",
      ...(validPreviewImages.length > 0 ? { images: validPreviewImages } : {}),
      options: [
        form.options[0] || "گزینه اول",
        form.options[1] || "گزینه دوم",
        form.options[2] || "گزینه سوم",
        form.options[3] || "گزینه چهارم",
      ],
      correctIndex: form.correctIndex,
      explanation:
        form.explanation || "متن پاسخ تشریحی در این بخش نمایش داده می‌شود...",
      validationStatus: form.validationStatus,
    };
  }, [form, textbookValidation]);

  async function uploadImageFile(
    file: File
  ): Promise<{ src: string; width: number; height: number } | null> {
    setImageError(null);
    setImageErrorDiagnostic(null);

    if (file.size === 0) {
      setImageError("فایل تصویر انتخاب‌شده خالی است.");
      return null;
    }

    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      setImageError("حجم فایل تصویر نباید از ۴ مگابایت بیشتر باشد.");
      return null;
    }

    if (file.type && !ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
      setImageError("فرمت تصویر پشتیبانی نمی‌شود. لطفاً PNG، JPG یا WebP انتخاب کنید.");
      return null;
    }

    const body = new FormData();
    body.append("file", file);

    const res = await fetchWithTimeout("/api/admin/question-images", {
      method: "POST",
      body,
      timeoutMs: 25_000,
    });

    if (!res.ok) {
      const parsed = await parseApiErrorResponse(res, "بارگذاری تصویر ناموفق بود.");
      if (parsed.isAuthError) {
        onAuthError?.(parsed.message);
      }
      setImageError(parsed.message);
      setImageErrorDiagnostic(parsed.diagnostic ?? null);
      return null;
    }

    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      image?: { src: string; width: number; height: number };
    } | null;

    if (!data?.ok || !data.image) {
      setImageError("پاسخ سرور در بارگذاری تصویر معتبر نبود.");
      return null;
    }

    return data.image;
  }

  async function handleAddImageSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;

    setUploadingTarget("add");
    try {
      const uploaded = await uploadImageFile(file);
      if (!uploaded) return;

      const defaultAlt = file.name.replace(/\.[^.]+$/, "").trim() || "تصویر سؤال";
      const nextImages: QuestionImage[] = [
        ...(form.images ?? []),
        {
          src: uploaded.src,
          alt: defaultAlt,
          width: uploaded.width,
          height: uploaded.height,
          placement: newImagePlacement,
        },
      ];
      onChange({ ...form, images: nextImages });
    } catch (err) {
      setImageError(
        describeClientFetchException(
          err,
          "خطا در ارتباط با سرور هنگام بارگذاری تصویر."
        ).message
      );
      setImageErrorDiagnostic(null);
    } finally {
      setUploadingTarget(null);
    }
  }

  async function handleReplaceImageSelected(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    const targetIdx = replaceIndexRef.current;
    replaceIndexRef.current = null;
    if (!file || targetIdx === null) return;

    setUploadingTarget(`replace-${targetIdx}`);
    try {
      const uploaded = await uploadImageFile(file);
      if (!uploaded) return;

      const current = [...(form.images ?? [])];
      const existing = current[targetIdx];
      if (!existing) return;

      current[targetIdx] = {
        ...existing,
        src: uploaded.src,
        width: uploaded.width,
        height: uploaded.height,
      };
      onChange({ ...form, images: current });
    } catch (err) {
      setImageError(
        describeClientFetchException(
          err,
          "خطا در ارتباط با سرور هنگام جایگزینی تصویر."
        ).message
      );
      setImageErrorDiagnostic(null);
    } finally {
      setUploadingTarget(null);
    }
  }

  function handleUpdateImage(
    idx: number,
    patch: Partial<QuestionImage>
  ) {
    const current = [...(form.images ?? [])];
    if (!current[idx]) return;
    current[idx] = { ...current[idx], ...patch };
    onChange({ ...form, images: current });
  }

  function handleRemoveImage(idx: number) {
    const current = [...(form.images ?? [])];
    current.splice(idx, 1);
    onChange({ ...form, images: current.length > 0 ? current : undefined });
  }

  function handleFillTextbookFromSubjectGrade() {
    const cat = getCategory(form.textbookSubject, form.textbookGrade);
    if (!cat) {
      setLocalValidationError(
        "برای ترکیب درس و پایه انتخاب‌شده، کتاب درسی ثبت‌شده‌ای وجود ندارد."
      );
      return;
    }
    setLocalValidationError(null);
    onChange({
      ...form,
      textbookSourceStatus: "mapped",
      textbookTitle: cat.textbookTitle,
      textbookCode: cat.textbookCode,
    });
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalValidationError(null);

    if (latexDiagnostics.totalCount > 0) {
      setLocalValidationError(
        `پیش از ذخیره، ${toPersianNumber(latexDiagnostics.totalCount)} خطای نگارش فرمول ریاضی (LaTeX) را برطرف کنید.`
      );
      return;
    }

    if (!textbookValidation.ok) {
      setLocalValidationError(textbookValidation.error);
      return;
    }

    const imgs = form.images ?? [];
    for (let i = 0; i < imgs.length; i++) {
      if (!imgs[i].alt.trim()) {
        setLocalValidationError(
          `متن جایگزین (alt) برای تصویر شماره ${toPersianNumber(i + 1)} الزامی است.`
        );
        return;
      }
    }

    onSubmit(e);
  }

  const displayedError = localValidationError || error;

  return (
    <Modal
      open={Boolean(mode)}
      onClose={onClose}
      size="2xl"
      ariaLabel={
        mode === "create" ? "افزودن سؤال جدید" : `ویرایش سؤال (${form.id})`
      }
    >
      <ModalHeader
        title={
          mode === "create"
            ? "استودیو ایجاد سؤال جدید"
            : `استودیو ویرایش سؤال (${form.id})`
        }
        subtitle="ویرایش ساختاریافته همراه با پیش‌نمایش زنده KaTeX، تصاویر و منبع درسی"
        onClose={onClose}
      />

      <ModalBody className="p-4 sm:p-6">
        {/* Mobile/Tablet View Switcher */}
        <div
          className="lg:hidden mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1"
          role="tablist"
          aria-label="حالت نمایش ویرایشگر"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "edit"}
            onClick={() => setMobileTab("edit")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-bold transition-colors ${
              mobileTab === "edit"
                ? "bg-white text-[#0F172A] shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
            <span>فرم ویرایش</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "preview"}
            onClick={() => setMobileTab("preview")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-bold transition-colors ${
              mobileTab === "preview"
                ? "bg-white text-[#2563EB] shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>پیش‌نمایش زنده</span>
            {latexDiagnostics.totalCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red-100 text-[#DC2626] text-[10px]">
                {toPersianNumber(latexDiagnostics.totalCount)}
              </span>
            )}
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Editor Pane */}
            <div
              className={`lg:col-span-6 space-y-4 ${
                mobileTab === "edit" ? "block" : "hidden lg:block"
              }`}
            >
              {/* Package, Subject, Grade */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    بسته آزمون
                  </label>
                  <Dropdown
                    options={packageOptions}
                    value={form.packageId}
                    onChange={(val) => onChange({ ...form, packageId: val })}
                    disabled={mode === "edit"}
                    dir="ltr"
                    size="sm"
                    ariaLabel="بسته آزمون"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    درس
                  </label>
                  <Dropdown
                    options={subjectOptions}
                    value={form.subject}
                    onChange={(val) => onChange({ ...form, subject: val })}
                    size="sm"
                    ariaLabel="درس"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    پایه
                  </label>
                  <Dropdown
                    options={GRADE_OPTIONS}
                    value={String(form.grade)}
                    onChange={(val) =>
                      onChange({ ...form, grade: Number(val) as Grade })
                    }
                    size="sm"
                    ariaLabel="پایه"
                  />
                </div>
              </div>

              {/* Chapter, Topic, Source */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    فصل
                  </label>
                  <input
                    type="text"
                    required
                    value={form.chapter}
                    onChange={(e) => onChange({ ...form, chapter: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    مبحث
                  </label>
                  <input
                    type="text"
                    required
                    value={form.topic}
                    onChange={(e) => onChange({ ...form, topic: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    منبع
                  </label>
                  <input
                    type="text"
                    required
                    value={form.source}
                    onChange={(e) => onChange({ ...form, source: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
              </div>

              {/* Question Type & Konkur Exam Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    نوع سؤال
                  </label>
                  <Dropdown
                    options={TYPE_OPTIONS}
                    value={form.type}
                    onChange={(val) => onChange({ ...form, type: val })}
                    size="sm"
                    ariaLabel="نوع سؤال"
                  />
                </div>

                {form.type === "official" && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        سال آزمون
                      </label>
                      <input
                        type="number"
                        required
                        min={1380}
                        max={1420}
                        dir="ltr"
                        value={form.examYear}
                        onChange={(e) =>
                          onChange({ ...form, examYear: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-left focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        نوبت (اختیاری)
                      </label>
                      <input
                        type="text"
                        value={form.examSession}
                        onChange={(e) =>
                          onChange({ ...form, examSession: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Question Stem */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    صورت سؤال
                  </label>
                  <span className="text-[11px] text-slate-400">
                    پشتیبانی از فرمول ریاضی با <code dir="ltr">$...$</code> و{" "}
                    <code dir="ltr">$$...$$</code>
                  </span>
                </div>
                <textarea
                  rows={4}
                  required
                  value={form.text}
                  onChange={(e) => onChange({ ...form, text: e.target.value })}
                  className={`w-full rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
                    latexDiagnostics.byField.text.length > 0
                      ? "border-red-300 bg-red-50/30 focus:ring-red-400"
                      : "border-slate-300 focus:ring-[#2563EB]"
                  }`}
                />
                {latexDiagnostics.byField.text.length > 0 && (
                  <p className="mt-1 text-[11px] text-[#DC2626] flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{latexDiagnostics.byField.text[0].message}</span>
                  </p>
                )}
              </div>

              {/* Options */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  گزینه‌ها و انتخاب پاسخ صحیح
                </label>
                {([0, 1, 2, 3] as const).map((idx) => {
                  const optIssues = latexDiagnostics.byField.options[idx];
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="correct-option"
                          checked={form.correctIndex === idx}
                          onChange={() => onChange({ ...form, correctIndex: idx })}
                          aria-label={`گزینه ${idx + 1} صحیح است`}
                          className="w-4 h-4 text-[#16A34A]"
                        />
                        <span className="text-xs font-bold text-slate-500 w-5">
                          {toPersianNumber(idx + 1)}.
                        </span>
                        <input
                          type="text"
                          required
                          value={form.options[idx]}
                          onChange={(e) => {
                            const next = [...form.options] as [
                              string,
                              string,
                              string,
                              string,
                            ];
                            next[idx] = e.target.value;
                            onChange({ ...form, options: next });
                          }}
                          className={`flex-1 rounded-xl border px-3 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 ${
                            optIssues.length > 0
                              ? "border-red-300 bg-red-50/30 focus:ring-red-400"
                              : "border-slate-300 focus:ring-[#2563EB]"
                          }`}
                        />
                      </div>
                      {optIssues.length > 0 && (
                        <p className="pr-11 text-[11px] text-[#DC2626]">
                          {optIssues[0].message}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Explanation */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  پاسخ تشریحی
                </label>
                <textarea
                  rows={4}
                  required
                  value={form.explanation}
                  onChange={(e) =>
                    onChange({ ...form, explanation: e.target.value })
                  }
                  className={`w-full rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
                    latexDiagnostics.byField.explanation.length > 0
                      ? "border-red-300 bg-red-50/30 focus:ring-red-400"
                      : "border-slate-300 focus:ring-[#2563EB]"
                  }`}
                />
                {latexDiagnostics.byField.explanation.length > 0 && (
                  <p className="mt-1 text-[11px] text-[#DC2626] flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{latexDiagnostics.byField.explanation[0].message}</span>
                  </p>
                )}
              </div>

              {/* Structured Textbook Source Metadata */}
              <section
                aria-label="منبع درسی ساختاریافته"
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    <h3 className="text-xs sm:text-sm font-bold text-[#0F172A]">
                      منبع درسی سؤال (پرووننس)
                    </h3>
                  </div>

                  <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...form,
                          textbookSourceStatus: "mapped",
                          textbookTitle:
                            form.textbookTitle ||
                            getCategory(form.textbookSubject, form.textbookGrade)
                              ?.textbookTitle ||
                            "",
                          textbookCode:
                            form.textbookCode ||
                            getCategory(form.textbookSubject, form.textbookGrade)
                              ?.textbookCode ||
                            "",
                        })
                      }
                      className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                        form.textbookSourceStatus === "mapped"
                          ? "bg-[#2563EB] text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      دارای منبع درسی
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...form, textbookSourceStatus: "unmapped" })
                      }
                      className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                        form.textbookSourceStatus === "unmapped"
                          ? "bg-slate-700 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      ثبت‌نشده (Unmapped)
                    </button>
                  </div>
                </div>

                {form.textbookSourceStatus === "unmapped" ? (
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    این سؤال فعلاً بدون منبع درسی مشخص ثبت می‌شود و در رابط دانش‌آموز منبع درسی جعلی یا حدسی نمایش داده نخواهد شد.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        اطلاعات کتاب درسی، درس/فصل و شماره صفحه دقیق را وارد کنید.
                      </span>
                      <button
                        type="button"
                        onClick={handleFillTextbookFromSubjectGrade}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white hover:bg-[#EFF6FF] px-2.5 py-1 text-[11px] font-semibold text-[#1E40AF] transition-colors"
                      >
                        <Wand2 className="w-3 h-3" aria-hidden="true" />
                        تطبیق عنوان کتاب با درس و پایه
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          درس منبع درسی
                        </label>
                        <Dropdown
                          options={subjectOptions}
                          value={form.textbookSubject}
                          onChange={(val) =>
                            onChange({ ...form, textbookSubject: val })
                          }
                          size="sm"
                          ariaLabel="درس منبع درسی"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          پایه منبع درسی
                        </label>
                        <Dropdown
                          options={GRADE_OPTIONS}
                          value={String(form.textbookGrade)}
                          onChange={(val) =>
                            onChange({
                              ...form,
                              textbookGrade: Number(val) as Grade,
                            })
                          }
                          size="sm"
                          ariaLabel="پایه منبع درسی"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          عنوان کتاب درسی
                        </label>
                        <input
                          type="text"
                          value={form.textbookTitle}
                          onChange={(e) =>
                            onChange({ ...form, textbookTitle: e.target.value })
                          }
                          placeholder="مثلاً: اقتصاد"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          کد کتاب (اختیاری)
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={form.textbookCode}
                          onChange={(e) =>
                            onChange({ ...form, textbookCode: e.target.value })
                          }
                          placeholder="110221"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-left focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          عنوان درس یا فصل کتاب
                        </label>
                        <input
                          type="text"
                          value={form.textbookLessonTitle}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              textbookLessonTitle: e.target.value,
                            })
                          }
                          placeholder="مثلاً: درس ۳: اصول انتخاب درست"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          شماره صفحه کتاب
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          dir="ltr"
                          value={form.textbookPageNumber}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              textbookPageNumber: e.target.value,
                            })
                          }
                          placeholder="47"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-left focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                        />
                      </div>
                    </div>

                    {!textbookValidation.ok && (
                      <p className="text-[11px] text-[#DC2626] flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{textbookValidation.error}</span>
                      </p>
                    )}
                  </div>
                )}
              </section>

              {/* Image Management */}
              <section
                aria-label="مدیریت تصاویر سؤال"
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ImagePlus className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    <h3 className="text-xs sm:text-sm font-bold text-[#0F172A]">
                      تصاویر سؤال ({toPersianNumber((form.images ?? []).length)})
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-36">
                      <Dropdown
                        options={PLACEMENT_OPTIONS}
                        value={newImagePlacement}
                        onChange={setNewImagePlacement}
                        size="sm"
                        ariaLabel="محل درج تصویر جدید"
                      />
                    </div>
                    <input
                      ref={addImageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleAddImageSelected}
                      className="hidden"
                      aria-label="انتخاب فایل تصویر برای افزودن"
                    />
                    <input
                      ref={replaceImageInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleReplaceImageSelected}
                      className="hidden"
                      aria-label="انتخاب فایل تصویر برای جایگزینی"
                    />
                    <button
                      type="button"
                      disabled={uploadingTarget !== null}
                      onClick={() => addImageInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold px-3 py-2 text-xs transition-colors"
                    >
                      <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {uploadingTarget === "add"
                          ? "در حال آپلود..."
                          : "افزودن تصویر"}
                      </span>
                    </button>
                  </div>
                </div>

                {imageError && (
                  <AdminDiagnosticAlert
                    message={imageError}
                    diagnostic={imageErrorDiagnostic}
                    onDismiss={() => {
                      setImageError(null);
                      setImageErrorDiagnostic(null);
                    }}
                    compact
                  />
                )}

                {!form.images || form.images.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    هیچ تصویری برای این سؤال ثبت نشده است. می‌توانید تصویر جدیدی (PNG، JPG یا WebP تا ۴ مگابایت) برای صورت سؤال یا پاسخ تشریحی بارگذاری کنید.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {form.images.map((img, idx) => (
                      <div
                        key={`${img.src}-${idx}`}
                        className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-20 h-16 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={img.src}
                              alt={img.alt || "پیش‌نمایش تصویر"}
                              className="max-w-full max-h-full object-contain"
                            />
                          </div>

                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span dir="ltr" className="truncate max-w-[200px]">
                                {img.src}
                              </span>
                              <span>
                                {toPersianNumber(img.width)}×
                                {toPersianNumber(img.height)} پیکسل
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                  محل نمایش
                                </label>
                                <Dropdown
                                  options={PLACEMENT_OPTIONS}
                                  value={
                                    img.placement === "explanation"
                                      ? "explanation"
                                      : "question"
                                  }
                                  onChange={(val) =>
                                    handleUpdateImage(idx, { placement: val })
                                  }
                                  size="sm"
                                  ariaLabel={`محل نمایش تصویر ${idx + 1}`}
                                />
                              </div>

                              <div className="flex items-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={uploadingTarget !== null}
                                  onClick={() => {
                                    replaceIndexRef.current = idx;
                                    replaceImageInputRef.current?.click();
                                  }}
                                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>
                                    {uploadingTarget === `replace-${idx}`
                                      ? "در حال جایگزینی..."
                                      : "جایگزینی"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveImage(idx)}
                                  aria-label={`حذف تصویر ${idx + 1}`}
                                  className="inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 p-2 text-[#DC2626] transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            متن جایگزین (Alt Text)
                          </label>
                          <input
                            type="text"
                            required
                            value={img.alt}
                            onChange={(e) =>
                              handleUpdateImage(idx, { alt: e.target.value })
                            }
                            placeholder="توضیح دقیق تصویر برای دسترس‌پذیری..."
                            className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Live Student Preview Pane */}
            <div
              className={`lg:col-span-6 space-y-3 lg:sticky lg:top-0 ${
                mobileTab === "preview" ? "block" : "hidden lg:block"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                  <span className="text-xs sm:text-sm font-bold text-[#0F172A]">
                    پیش‌نمایش زنده (مطابق نمای دانش‌آموز)
                  </span>
                </div>

                {latexDiagnostics.totalCount === 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#16A34A]">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    KaTeX بدون خطا
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#DC2626]">
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    {toPersianNumber(latexDiagnostics.totalCount)} خطای LaTeX
                  </span>
                )}
              </div>

              {latexDiagnostics.totalCount > 0 && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-1.5 text-xs text-[#DC2626]"
                >
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>خطای نگارش فرمول ریاضی (LaTeX) شناسایی شد:</span>
                  </p>
                  <ul className="list-disc pr-5 space-y-1 text-[11px]">
                    {latexDiagnostics.all.map((diag) =>
                      diag.issues.map((issue, iIdx) => (
                        <li key={`${diag.fieldLabel}-${iIdx}`}>
                          <strong>{diag.fieldLabel}:</strong> {issue.message}{" "}
                          <code
                            dir="ltr"
                            className="inline-block bg-white/80 border border-red-200 rounded px-1 py-0.5 font-mono text-[10px]"
                          >
                            {issue.expression}
                          </code>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              )}

              <QuestionCardContent
                question={previewQuestion}
                selectedOption={form.correctIndex}
                revealFeedback={true}
                interactive={false}
                className="shadow-sm border-slate-200"
                headerSlot={
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-500">
                      {previewQuestion.chapter} • {previewQuestion.topic}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                        previewQuestion.type === "official"
                          ? "bg-amber-50 text-amber-800 border border-amber-200"
                          : "bg-[#EFF6FF] text-[#1E40AF] border border-blue-200"
                      }`}
                    >
                      {previewQuestion.type === "official"
                        ? `سراسری ${toPersianNumber(previewQuestion.examYear ?? "")}`
                        : "تألیفی"}
                    </span>
                  </div>
                }
              />
            </div>
          </div>

          {displayedError && (
            <AdminDiagnosticAlert
              message={displayedError}
              diagnostic={localValidationError ? null : errorDiagnostic}
              compact
            />
          )}

          <div className="flex items-center gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={saving || uploadingTarget !== null}
              className="flex-1 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] disabled:opacity-50 text-white font-semibold py-2.5 px-4 text-sm transition-colors"
            >
              {saving ? "در حال ذخیره..." : "ذخیره سؤال"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
            >
              انصراف
            </button>
          </div>
        </form>
      </ModalBody>
    </Modal>
  );
}
