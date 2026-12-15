"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Filter,
  Flag,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { QuestionCardContent } from "@/components/QuestionCardContent";
import { QuestionReportModal } from "@/components/QuestionReportModal";
import { Dropdown, type DropdownOption } from "@/components/ui/Dropdown";
import {
  formatOfficialExamBadge,
  GRADE_LABELS,
  SUBJECTS,
  toPersianNumber,
} from "@/data/curriculum";
import {
  createDefaultSearchFilters,
  type KonkurSessionFilter,
  type PublicSearchQuestion,
  type QuestionAttemptReveal,
  type QuestionSearchFilters,
} from "@/lib/question-search";
import type { PublicSearchResponsePayload } from "@/lib/question-search-service";
import type { Grade, Question, QuestionType, SubjectSlug } from "@/types/quiz";

interface ExploreSearchClientProps {
  initialFilters: QuestionSearchFilters;
  initialData: PublicSearchResponsePayload;
  initialParamError?: string | null;
}

const SUBJECT_NAME_MAP = new Map(SUBJECTS.map((s) => [s.slug, s.nameFa]));

const SESSION_LABELS: Record<KonkurSessionFilter, string> = {
  s1: "نوبت اول",
  s2: "نوبت دوم",
  single: "تک‌نوبتی (سراسری)",
};

const TYPE_OPTIONS: DropdownOption<string>[] = [
  { value: "", label: "همه انواع سؤال" },
  { value: "official", label: "سراسری (کنکور)" },
  { value: "original", label: "تألیفی" },
];

function buildSearchQueryString(filters: QuestionSearchFilters): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.subject) params.set("subject", filters.subject);
  if (filters.grade !== null) params.set("grade", String(filters.grade));
  if (filters.chapter) params.set("chapter", filters.chapter);
  if (filters.topic) params.set("topic", filters.topic);
  if (filters.type) params.set("type", filters.type);
  if (filters.examYear !== null) params.set("examYear", String(filters.examYear));
  if (filters.examSession) params.set("examSession", filters.examSession);
  if (filters.hasImage === true) params.set("hasImage", "true");
  if (filters.page > 1) params.set("page", String(filters.page));
  return params.toString();
}

function formatGradesLabel(grades: readonly Grade[]): string {
  if (grades.length === 0) return "";
  return `پایه ${grades.map((g) => GRADE_LABELS[g]).join("، ")}`;
}

function buildPageNumbers(currentPage: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push("ellipsis");
  pages.push(totalPages);
  return pages;
}

export function ExploreSearchClient({
  initialFilters,
  initialData,
  initialParamError = null,
}: ExploreSearchClientProps) {
  const [filters, setFilters] = useState<QuestionSearchFilters>(initialFilters);
  const [queryInput, setQueryInput] = useState<string>(initialFilters.q);
  const [data, setData] = useState<PublicSearchResponsePayload>(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialParamError);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [attemptsByQuestionId, setAttemptsByQuestionId] = useState<
    Record<string, QuestionAttemptReveal>
  >({});
  const [checkingQuestionId, setCheckingQuestionId] = useState<string | null>(null);
  const [attemptErrorByQuestionId, setAttemptErrorByQuestionId] = useState<
    Record<string, string>
  >({});
  const [reportingTarget, setReportingTarget] = useState<{
    questionId: string;
    packageId: string;
  } | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const isFirstRenderRef = useRef(true);
  const resultsHeaderRef = useRef<HTMLDivElement | null>(null);

  const syncUrl = useCallback((nextFilters: QuestionSearchFilters) => {
    if (typeof window === "undefined") return;
    const qs = buildSearchQueryString(nextFilters);
    const nextUrl = qs ? `/explore?${qs}` : "/explore";
    window.history.replaceState(null, "", nextUrl);
  }, []);

  const fetchSearchResults = useCallback(
    async (nextFilters: QuestionSearchFilters, options?: { scrollToResults?: boolean }) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const reqId = ++requestSeqRef.current;

      setLoading(true);
      setError(null);
      syncUrl(nextFilters);

      try {
        const params = new URLSearchParams(buildSearchQueryString(nextFilters));
        params.set("limit", String(nextFilters.limit));
        if (nextFilters.page > 1) params.set("page", String(nextFilters.page));

        const res = await fetch(`/api/questions/search?${params.toString()}`, {
          signal: controller.signal,
        });
        const payload = (await res.json().catch(() => ({}))) as Partial<
          PublicSearchResponsePayload & { ok?: boolean; error?: string }
        >;

        if (reqId !== requestSeqRef.current) return;

        if (!res.ok || !payload.ok) {
          setError(payload.error || "خطا در جستجوی بانک سوالات.");
          return;
        }

        setData({
          items: payload.items ?? [],
          total: payload.total ?? 0,
          page: payload.page ?? 1,
          limit: payload.limit ?? nextFilters.limit,
          totalPages: payload.totalPages ?? 1,
          facets: payload.facets ?? {
            grades: [10, 11, 12],
            chapters: [],
            topics: [],
            examYears: [],
            examSessions: [],
          },
          degraded: Boolean(payload.degraded),
        });

        if (options?.scrollToResults && resultsHeaderRef.current) {
          resultsHeaderRef.current.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (reqId === requestSeqRef.current) {
          setError("خطا در ارتباط با سرور. لطفاً دوباره تلاش کنید.");
        }
      } finally {
        if (reqId === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [syncUrl]
  );

  // Debounce free-text search input changes
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }

    const trimmedInput = queryInput.trim();
    if (trimmedInput === filters.q.trim()) return;

    const timer = setTimeout(() => {
      const nextFilters: QuestionSearchFilters = {
        ...filters,
        q: trimmedInput,
        page: 1,
      };
      setFilters(nextFilters);
      void fetchSearchResults(nextFilters);
    }, 320);

    return () => clearTimeout(timer);
  }, [queryInput, filters, fetchSearchResults]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  function applyFilterUpdate(
    updater: (prev: QuestionSearchFilters) => QuestionSearchFilters,
    options?: { scrollToResults?: boolean }
  ) {
    const nextFilters = updater({ ...filters, q: queryInput.trim() });
    setFilters(nextFilters);
    void fetchSearchResults(nextFilters, options);
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextFilters: QuestionSearchFilters = {
      ...filters,
      q: queryInput.trim(),
      page: 1,
    };
    setFilters(nextFilters);
    void fetchSearchResults(nextFilters);
  }

  function handleResetAllFilters() {
    const defaults = createDefaultSearchFilters();
    setQueryInput("");
    setFilters(defaults);
    void fetchSearchResults(defaults);
  }

  async function handleSelectOption(item: PublicSearchQuestion, optionIdx: number) {
    if (attemptsByQuestionId[item.id] || checkingQuestionId === item.id) return;

    setCheckingQuestionId(item.id);
    setAttemptErrorByQuestionId((prev) => {
      const copy = { ...prev };
      delete copy[item.id];
      return copy;
    });

    try {
      const res = await fetch("/api/questions/attempt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: item.id,
          packageId: item.primaryPackageId,
          selectedIndex: optionIdx,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Partial<
        QuestionAttemptReveal & { ok?: boolean; error?: string }
      >;

      if (!res.ok || !payload.ok || payload.correctIndex === undefined) {
        setAttemptErrorByQuestionId((prev) => ({
          ...prev,
          [item.id]: payload.error || "خطا در بررسی پاسخ سؤال.",
        }));
        return;
      }

      setAttemptsByQuestionId((prev) => ({
        ...prev,
        [item.id]: {
          questionId: item.id,
          selectedIndex: optionIdx as 0 | 1 | 2 | 3,
          correctIndex: payload.correctIndex as 0 | 1 | 2 | 3,
          isCorrect: Boolean(payload.isCorrect),
          explanation: payload.explanation ?? "",
          ...(payload.textbookSource ? { textbookSource: payload.textbookSource } : {}),
          explanationImages: payload.explanationImages ?? [],
        },
      }));
    } catch {
      setAttemptErrorByQuestionId((prev) => ({
        ...prev,
        [item.id]: "خطا در ارتباط با سرور برای بررسی پاسخ.",
      }));
    } finally {
      setCheckingQuestionId((prev) => (prev === item.id ? null : prev));
    }
  }

  function handleClearAttempt(questionId: string) {
    setAttemptsByQuestionId((prev) => {
      const copy = { ...prev };
      delete copy[questionId];
      return copy;
    });
    setAttemptErrorByQuestionId((prev) => {
      const copy = { ...prev };
      delete copy[questionId];
      return copy;
    });
  }

  const subjectOptions: DropdownOption<string>[] = useMemo(
    () => [
      { value: "", label: "همه دروس" },
      ...SUBJECTS.map((s) => ({ value: s.slug, label: s.nameFa })),
    ],
    []
  );

  const gradeOptions: DropdownOption<string>[] = useMemo(() => {
    const grades = data.facets.grades.length > 0 ? data.facets.grades : ([10, 11, 12] as Grade[]);
    return [
      { value: "", label: "همه پایه‌ها" },
      ...grades.map((g) => ({
        value: String(g),
        label: `پایه ${GRADE_LABELS[g]}`,
      })),
    ];
  }, [data.facets.grades]);

  const chapterOptions: DropdownOption<string>[] = useMemo(() => {
    if (!filters.subject) {
      return [{ value: "", label: "ابتدا درس را انتخاب کنید" }];
    }
    if (data.facets.chapters.length === 0) {
      return [{ value: "", label: "فصل درسی ثبت نشده است" }];
    }
    return [
      { value: "", label: "همه فصل‌ها" },
      ...data.facets.chapters.map((ch) => ({ value: ch, label: ch })),
    ];
  }, [filters.subject, data.facets.chapters]);

  const topicOptions: DropdownOption<string>[] = useMemo(() => {
    if (!filters.subject) {
      return [{ value: "", label: "ابتدا درس را انتخاب کنید" }];
    }
    if (data.facets.topics.length === 0) {
      return [{ value: "", label: "مبحثی یافت نشد" }];
    }
    return [
      { value: "", label: "همه مباحث" },
      ...data.facets.topics.map((tp) => ({ value: tp, label: tp })),
    ];
  }, [filters.subject, data.facets.topics]);

  const examYearOptions: DropdownOption<string>[] = useMemo(() => {
    if (filters.type === "original" || data.facets.examYears.length === 0) {
      return [{ value: "", label: "همه سال‌ها" }];
    }
    return [
      { value: "", label: "همه سال‌های کنکور" },
      ...data.facets.examYears.map((yr) => ({
        value: String(yr),
        label: `کنکور ${toPersianNumber(yr)}`,
      })),
    ];
  }, [filters.type, data.facets.examYears]);

  const examSessionOptions: DropdownOption<string>[] = useMemo(() => {
    if (filters.type === "original" || data.facets.examSessions.length === 0) {
      return [{ value: "", label: "همه نوبت‌ها" }];
    }
    return [
      { value: "", label: "همه نوبت‌های کنکور" },
      ...data.facets.examSessions.map((code) => ({
        value: code,
        label: SESSION_LABELS[code],
      })),
    ];
  }, [filters.type, data.facets.examSessions]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onClear: () => void }> = [];
    if (filters.q.trim()) {
      chips.push({
        key: "q",
        label: `جستجو: «${filters.q.trim()}»`,
        onClear: () => {
          setQueryInput("");
          applyFilterUpdate((prev) => ({ ...prev, q: "", page: 1 }));
        },
      });
    }
    if (filters.subject) {
      chips.push({
        key: "subject",
        label: `درس: ${SUBJECT_NAME_MAP.get(filters.subject) ?? filters.subject}`,
        onClear: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            subject: "",
            chapter: "",
            topic: "",
            page: 1,
          })),
      });
    }
    if (filters.grade !== null) {
      chips.push({
        key: "grade",
        label: `پایه ${GRADE_LABELS[filters.grade]}`,
        onClear: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            grade: null,
            chapter: "",
            topic: "",
            page: 1,
          })),
      });
    }
    if (filters.type) {
      chips.push({
        key: "type",
        label: filters.type === "official" ? "سراسری (کنکور)" : "تألیفی",
        onClear: () =>
          applyFilterUpdate((prev) => ({ ...prev, type: "", page: 1 })),
      });
    }
    if (filters.chapter) {
      chips.push({
        key: "chapter",
        label: `فصل: ${filters.chapter}`,
        onClear: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            chapter: "",
            topic: "",
            page: 1,
          })),
      });
    }
    if (filters.topic) {
      chips.push({
        key: "topic",
        label: `مبحث: ${filters.topic}`,
        onClear: () =>
          applyFilterUpdate((prev) => ({ ...prev, topic: "", page: 1 })),
      });
    }
    if (filters.examYear !== null) {
      chips.push({
        key: "examYear",
        label: `سال ${toPersianNumber(filters.examYear)}`,
        onClear: () =>
          applyFilterUpdate((prev) => ({
            ...prev,
            examYear: null,
            examSession: "",
            page: 1,
          })),
      });
    }
    if (filters.examSession) {
      const label =
        filters.examSession in SESSION_LABELS
          ? SESSION_LABELS[filters.examSession as KonkurSessionFilter]
          : filters.examSession;
      chips.push({
        key: "examSession",
        label: `نوبت: ${label}`,
        onClear: () =>
          applyFilterUpdate((prev) => ({ ...prev, examSession: "", page: 1 })),
      });
    }
    if (filters.hasImage === true) {
      chips.push({
        key: "hasImage",
        label: "دارای تصویر",
        onClear: () =>
          applyFilterUpdate((prev) => ({ ...prev, hasImage: null, page: 1 })),
      });
    }
    return chips;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const startItem = data.total === 0 ? 0 : (data.page - 1) * data.limit + 1;
  const endItem = Math.min(data.total, data.page * data.limit);
  const pageNumbers = useMemo(
    () => buildPageNumbers(data.page, data.totalPages),
    [data.page, data.totalPages]
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="card-surface p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F172A]">
              جستجو و کاوش در بانک سوالات
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-3xl">
              در میان تمامی تست‌های تخصصی کنکور سراسری (۱۰ سال اخیر) و سوالات تألیفی دروس علوم انسانی جستجو کنید، فیلترها را با هم ترکیب کنید و مستقیماً هر تست را تمرین نمایید.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#EFF6FF] text-[#1E40AF] text-xs font-semibold shrink-0">
            <span>{toPersianNumber(data.total)} سؤال مطابق با فیلتر فعلی</span>
          </div>
        </div>

        {/* Search Input Bar */}
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="جستجو در صورت سؤال، گزینه‌ها، فصل، مبحث یا سال کنکور (مثلاً: قیاس اقترانی، فعل امر، ۱۴۰۰)..."
              aria-label="جستجوی متنی در بانک سوالات"
              maxLength={200}
              className="w-full rounded-xl border border-slate-300 bg-white pr-10 pl-10 py-2.5 text-sm text-[#0F172A] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
            />
            {queryInput && (
              <button
                type="button"
                onClick={() => {
                  setQueryInput("");
                  applyFilterUpdate((prev) => ({ ...prev, q: "", page: 1 }));
                }}
                aria-label="پاک کردن عبارت جستجو"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-5 py-2.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
              <span>جستجو</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              aria-expanded={mobileFiltersOpen}
              aria-controls="explore-filters-panel"
              className="md:hidden inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-3.5 py-2.5 text-sm transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span>فیلترها</span>
              {activeFilterChips.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#EFF6FF] text-[#1E40AF] text-xs font-bold">
                  {toPersianNumber(activeFilterChips.length)}
                </span>
              )}
            </button>
          </div>
        </form>

        {/* Combined Filters Grid */}
        <div
          id="explore-filters-panel"
          className={`${mobileFiltersOpen ? "block" : "hidden"} md:block pt-2 border-t border-slate-100 space-y-4`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Filter className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
              <span>فیلترهای ترکیبی</span>
            </div>
            {activeFilterChips.length > 0 && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#DC2626] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>پاک کردن همه فیلترها</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Subject */}
            <div className="space-y-1">
              <label
                htmlFor="filter-subject"
                className="block text-xs font-medium text-slate-600"
              >
                درس تخصصی
              </label>
              <Dropdown
                id="filter-subject"
                ariaLabel="فیلتر درس تخصصی"
                options={subjectOptions}
                value={filters.subject}
                onChange={(val) => {
                  const nextSubject = val as SubjectSlug | "";
                  const subjectObj = SUBJECTS.find((s) => s.slug === nextSubject);
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    subject: nextSubject,
                    grade:
                      prev.grade &&
                      subjectObj &&
                      !subjectObj.grades.includes(prev.grade)
                        ? null
                        : prev.grade,
                    chapter: "",
                    topic: "",
                    page: 1,
                  }));
                }}
              />
            </div>

            {/* Grade */}
            <div className="space-y-1">
              <label
                htmlFor="filter-grade"
                className="block text-xs font-medium text-slate-600"
              >
                پایه تحصیلی
              </label>
              <Dropdown
                id="filter-grade"
                ariaLabel="فیلتر پایه تحصیلی"
                options={gradeOptions}
                value={filters.grade !== null ? String(filters.grade) : ""}
                onChange={(val) =>
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    grade: val ? (Number(val) as Grade) : null,
                    chapter: "",
                    topic: "",
                    page: 1,
                  }))
                }
              />
            </div>

            {/* Type */}
            <div className="space-y-1">
              <label
                htmlFor="filter-type"
                className="block text-xs font-medium text-slate-600"
              >
                نوع سؤال
              </label>
              <Dropdown
                id="filter-type"
                ariaLabel="فیلتر نوع سؤال"
                options={TYPE_OPTIONS}
                value={filters.type}
                onChange={(val) => {
                  const nextType = val as QuestionType | "";
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    type: nextType,
                    examYear: nextType === "original" ? null : prev.examYear,
                    examSession: nextType === "original" ? "" : prev.examSession,
                    page: 1,
                  }));
                }}
              />
            </div>

            {/* Chapter */}
            <div className="space-y-1">
              <label
                htmlFor="filter-chapter"
                className="block text-xs font-medium text-slate-600"
              >
                فصل / درس کتاب
              </label>
              <Dropdown
                id="filter-chapter"
                ariaLabel="فیلتر فصل کتاب درسی"
                disabled={!filters.subject || data.facets.chapters.length === 0}
                options={chapterOptions}
                value={filters.chapter}
                onChange={(val) =>
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    chapter: val,
                    topic: "",
                    page: 1,
                  }))
                }
              />
            </div>

            {/* Topic */}
            <div className="space-y-1">
              <label
                htmlFor="filter-topic"
                className="block text-xs font-medium text-slate-600"
              >
                مبحث
              </label>
              <Dropdown
                id="filter-topic"
                ariaLabel="فیلتر مبحث"
                disabled={!filters.subject || data.facets.topics.length === 0}
                options={topicOptions}
                value={filters.topic}
                onChange={(val) =>
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    topic: val,
                    page: 1,
                  }))
                }
              />
            </div>

            {/* Konkur Year */}
            <div className="space-y-1">
              <label
                htmlFor="filter-exam-year"
                className="block text-xs font-medium text-slate-600"
              >
                سال کنکور
              </label>
              <Dropdown
                id="filter-exam-year"
                ariaLabel="فیلتر سال کنکور"
                disabled={
                  filters.type === "original" || data.facets.examYears.length === 0
                }
                options={examYearOptions}
                value={filters.examYear !== null ? String(filters.examYear) : ""}
                onChange={(val) =>
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    examYear: val ? Number(val) : null,
                    page: 1,
                  }))
                }
              />
            </div>

            {/* Konkur Session */}
            <div className="space-y-1">
              <label
                htmlFor="filter-exam-session"
                className="block text-xs font-medium text-slate-600"
              >
                نوبت کنکور
              </label>
              <Dropdown
                id="filter-exam-session"
                ariaLabel="فیلتر نوبت کنکور"
                disabled={
                  filters.type === "original" ||
                  data.facets.examSessions.length === 0
                }
                options={examSessionOptions}
                value={filters.examSession}
                onChange={(val) =>
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    examSession: val,
                    page: 1,
                  }))
                }
              />
            </div>

            {/* Has Image Toggle */}
            <div className="space-y-1 flex flex-col justify-end">
              <span className="block text-xs font-medium text-slate-600">
                فیلتر تصویر
              </span>
              <button
                type="button"
                aria-pressed={filters.hasImage === true}
                onClick={() =>
                  applyFilterUpdate((prev) => ({
                    ...prev,
                    hasImage: prev.hasImage === true ? null : true,
                    page: 1,
                  }))
                }
                className={`w-full rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  filters.hasImage === true
                    ? "border-[#2563EB] bg-[#EFF6FF] text-[#1E40AF] font-semibold"
                    : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"
                }`}
              >
                <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>فقط سوالات دارای تصویر</span>
              </button>
            </div>
          </div>
        </div>

        {/* Active Filter Chips */}
        {activeFilterChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <span className="text-xs font-medium text-slate-500">
              فیلترهای فعال:
            </span>
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200 px-3 py-1 text-xs font-medium text-[#1E40AF] transition-colors"
              >
                <span>{chip.label}</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Degraded DB Fallback Banner */}
      {data.degraded && (
        <div
          role="status"
          className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900 flex items-center gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          <span>
            اتصال به پایگاه داده موقتاً در دسترس نیست؛ نتایج بر اساس بانک سوالات پایه نمایش داده می‌شوند.
          </span>
        </div>
      )}

      {/* Results Summary Bar */}
      <div
        ref={resultsHeaderRef}
        className="flex flex-wrap items-center justify-between gap-3 px-1"
      >
        <p className="text-xs sm:text-sm text-slate-600" aria-live="polite">
          {loading ? (
            <span className="inline-flex items-center gap-2 text-[#1E40AF] font-medium">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              در حال جستجو در بانک سوالات...
            </span>
          ) : data.total > 0 ? (
            <span>
              نمایش{" "}
              <strong className="text-[#0F172A]">
                {toPersianNumber(startItem)} تا {toPersianNumber(endItem)}
              </strong>{" "}
              از{" "}
              <strong className="text-[#0F172A]">
                {toPersianNumber(data.total)}
              </strong>{" "}
              سؤال
            </span>
          ) : (
            <span>هیچ سؤالی یافت نشد</span>
          )}
        </p>

        {data.totalPages > 1 && (
          <p className="text-xs text-slate-500">
            صفحه {toPersianNumber(data.page)} از {toPersianNumber(data.totalPages)}
          </p>
        )}
      </div>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="card-surface border-red-200 bg-red-50/70 p-6 text-center space-y-3"
        >
          <div className="w-11 h-11 rounded-2xl bg-red-100 text-[#DC2626] flex items-center justify-center mx-auto">
            <AlertCircle className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-red-900">{error}</p>
          <button
            type="button"
            onClick={() => void fetchSearchResults(filters)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#DC2626] hover:bg-red-700 text-white font-semibold px-4 py-2 text-xs sm:text-sm transition-colors"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            تلاش مجدد
          </button>
        </div>
      )}

      {/* Loading Skeleton State (when no results currently shown or initial fetch) */}
      {loading && data.items.length === 0 && !error && (
        <div className="space-y-4" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <div key={n} className="card-surface p-6 space-y-4 animate-pulse">
              <div className="h-4 bg-slate-200 rounded w-1/3" />
              <div className="h-5 bg-slate-200 rounded w-5/6" />
              <div className="space-y-2.5 pt-2">
                <div className="h-11 bg-slate-100 rounded-xl" />
                <div className="h-11 bg-slate-100 rounded-xl" />
                <div className="h-11 bg-slate-100 rounded-xl" />
                <div className="h-11 bg-slate-100 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && data.items.length === 0 && (
        <div className="card-surface p-8 sm:p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Search className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">
              سؤالی با این مشخصات یافت نشد
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              عبارت جستجو را کوتاه‌تر کنید یا برخی از فیلترهای درس، پایه، فصل یا سال کنکور را تغییر دهید.
            </p>
          </div>
          {activeFilterChips.length > 0 && (
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1E40AF] text-white font-semibold px-5 py-2.5 text-sm transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              پاک کردن فیلترها و نمایش همه سوالات
            </button>
          )}
        </div>
      )}

      {/* Results List */}
      {!error && data.items.length > 0 && (
        <div
          className={`space-y-5 transition-opacity ${
            loading ? "opacity-60 pointer-events-none" : "opacity-100"
          }`}
        >
          {data.items.map((item) => {
            const attempt = attemptsByQuestionId[item.id];
            const isChecking = checkingQuestionId === item.id;
            const attemptError = attemptErrorByQuestionId[item.id];
            const subjectName = SUBJECT_NAME_MAP.get(item.subject) ?? item.subject;

            const cardQuestion: Question = attempt
              ? {
                  id: item.id,
                  subject: item.subject,
                  grade: item.grade,
                  chapter: item.chapter,
                  topic: item.topic,
                  type: item.type,
                  examYear: item.examYear,
                  examSession: item.examSession,
                  source: item.source,
                  text: item.text,
                  images: [
                    ...(item.images ?? []),
                    ...attempt.explanationImages,
                  ],
                  options: item.options,
                  correctIndex: attempt.correctIndex,
                  explanation: attempt.explanation,
                  textbookSource: attempt.textbookSource,
                  validationStatus: "verified",
                }
              : {
                  id: item.id,
                  subject: item.subject,
                  grade: item.grade,
                  chapter: item.chapter,
                  topic: item.topic,
                  type: item.type,
                  examYear: item.examYear,
                  examSession: item.examSession,
                  source: item.source,
                  text: item.text,
                  images: item.images,
                  options: item.options,
                  correctIndex: 0,
                  explanation: "",
                  validationStatus: "verified",
                };

            return (
              <QuestionCardContent
                key={item.id}
                question={cardQuestion}
                selectedOption={attempt?.selectedIndex}
                revealFeedback={Boolean(attempt)}
                interactive={!attempt && !isChecking}
                onSelectOption={(idx) => void handleSelectOption(item, idx)}
                headerSlot={
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#EFF6FF] text-[#1E40AF]">
                        {subjectName}
                      </span>
                      <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                        {formatGradesLabel(item.grades)}
                      </span>
                      <span className="text-xs text-slate-500 truncate max-w-full">
                        {item.chapter} • {item.topic}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                          item.type === "official"
                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                            : "bg-emerald-50 text-[#16A34A] border border-emerald-200"
                        }`}
                      >
                        {item.type === "official"
                          ? formatOfficialExamBadge(item.examYear, item.examSession)
                          : "تألیفی"}
                      </span>

                      <button
                        type="button"
                        onClick={() =>
                          setReportingTarget({
                            questionId: item.id,
                            packageId: item.primaryPackageId,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-slate-600 bg-slate-100 hover:bg-amber-50 hover:text-amber-700 border border-slate-200 hover:border-amber-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                      >
                        <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>گزارش</span>
                      </button>
                    </div>
                  </div>
                }
                afterOptionsSlot={
                  isChecking || attemptError ? (
                    <div className="text-xs font-medium">
                      {isChecking && (
                        <span className="inline-flex items-center gap-1.5 text-[#1E40AF]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          در حال بررسی پاسخ...
                        </span>
                      )}
                      {attemptError && (
                        <span className="text-[#DC2626]">{attemptError}</span>
                      )}
                    </div>
                  ) : null
                }
                footerSlot={
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
                    <div className="flex items-center gap-2">
                      {attempt ? (
                        <button
                          type="button"
                          onClick={() => handleClearAttempt(item.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 font-medium text-slate-700 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>پاک کردن پاسخ</span>
                        </button>
                      ) : (
                        <span className="text-slate-400">
                          برای مشاهده پاسخ صحیح و تحلیل تشریحی، یکی از گزینه‌ها را انتخاب کنید.
                        </span>
                      )}
                    </div>

                    <Link
                      href={`/quiz/${item.primaryPackageId}`}
                      className="inline-flex items-center gap-1.5 font-semibold text-[#2563EB] hover:text-[#1E40AF] transition-colors"
                    >
                      <span>تمرین در بسته آزمون</span>
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                }
              />
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {!error && data.totalPages > 1 && (
        <nav
          aria-label="صفحه‌بندی نتایج جستجو"
          className="card-surface p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <button
            type="button"
            disabled={data.page <= 1 || loading}
            onClick={() =>
              applyFilterUpdate(
                (prev) => ({ ...prev, page: Math.max(1, data.page - 1) }),
                { scrollToResults: true }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 transition-colors"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
            <span>صفحه قبلی</span>
          </button>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {pageNumbers.map((pageItem, idx) =>
              pageItem === "ellipsis" ? (
                <span
                  key={`ellipsis-${idx}`}
                  className="px-2 text-xs text-slate-400 select-none"
                >
                  …
                </span>
              ) : (
                <button
                  key={pageItem}
                  type="button"
                  disabled={loading}
                  aria-current={pageItem === data.page ? "page" : undefined}
                  onClick={() => {
                    if (pageItem === data.page) return;
                    applyFilterUpdate(
                      (prev) => ({ ...prev, page: pageItem }),
                      { scrollToResults: true }
                    );
                  }}
                  className={`min-w-[36px] h-9 px-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    pageItem === data.page
                      ? "bg-[#2563EB] text-white shadow-sm"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {toPersianNumber(pageItem)}
                </button>
              )
            )}
          </div>

          <button
            type="button"
            disabled={data.page >= data.totalPages || loading}
            onClick={() =>
              applyFilterUpdate(
                (prev) => ({
                  ...prev,
                  page: Math.min(data.totalPages, data.page + 1),
                }),
                { scrollToResults: true }
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 transition-colors"
          >
            <span>صفحه بعدی</span>
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
        </nav>
      )}

      {reportingTarget && (
        <QuestionReportModal
          questionId={reportingTarget.questionId}
          packageId={reportingTarget.packageId}
          onClose={() => setReportingTarget(null)}
        />
      )}
    </div>
  );
}
