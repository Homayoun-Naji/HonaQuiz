import {
  GRADE_LABELS,
  SUBJECTS,
  toPersianNumber,
} from "../data/curriculum.ts";
import type {
  Grade,
  Question,
  QuestionImage,
  QuestionTextbookSource,
  QuestionType,
  SubjectSlug,
} from "../types/quiz";
import {
  buildDualSearchForms,
  containsNormalizedPhrase,
  isPerQuestionOfficialChapter,
  matchesDualSearchQuery,
  matchesExactNormalizedValue,
  normalizeDigitsToAscii,
  parseSearchQuery,
  type DualNormalizedText,
  type ParsedSearchQuery,
} from "./persian-search.ts";

export interface RawPackageQuestionEntry {
  packageId: string;
  question: Question;
  isCustomOrEdited?: boolean;
}

export type KonkurSessionFilter = "s1" | "s2" | "single";

export interface QuestionSearchFilters {
  q: string;
  subject: SubjectSlug | "";
  grade: Grade | null;
  chapter: string;
  topic: string;
  type: QuestionType | "";
  examYear: number | null;
  examSession: string;
  hasImage: boolean | null;
  page: number;
  limit: number;
}

export interface PublicSearchQuestion {
  id: string;
  subject: SubjectSlug;
  grade: Grade;
  grades: Grade[];
  chapter: string;
  topic: string;
  type: QuestionType;
  examYear?: number;
  examSession?: string;
  source: string;
  text: string;
  images?: QuestionImage[];
  options: [string, string, string, string];
  primaryPackageId: string;
  packageIds: string[];
}

export interface QuestionAttemptReveal {
  questionId: string;
  selectedIndex: 0 | 1 | 2 | 3;
  correctIndex: 0 | 1 | 2 | 3;
  isCorrect: boolean;
  explanation: string;
  textbookSource?: QuestionTextbookSource;
  explanationImages: QuestionImage[];
}

export interface QuestionSearchFacets {
  grades: Grade[];
  chapters: string[];
  topics: string[];
  examYears: number[];
  examSessions: KonkurSessionFilter[];
}

export interface QuestionSearchResult {
  items: PublicSearchQuestion[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  facets: QuestionSearchFacets;
}

interface PrivateAnswerPayload {
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  textbookSource?: QuestionTextbookSource;
  explanationImages: QuestionImage[];
}

export interface IndexedQuestionRecord {
  publicQuestion: PublicSearchQuestion;
  answerPayload: PrivateAnswerPayload;
  hasImage: boolean;
  isRealChapter: boolean;
  chapterForms: DualNormalizedText;
  topicForms: DualNormalizedText;
  sessionCode: KonkurSessionFilter | null;
  sessionForms: DualNormalizedText;
  textForms: DualNormalizedText;
  optionsForms: DualNormalizedText;
  chapterTopicForms: DualNormalizedText;
  metadataForms: DualNormalizedText;
  combinedForms: DualNormalizedText;
}

export interface QuestionSearchIndex {
  records: IndexedQuestionRecord[];
  byId: Map<string, IndexedQuestionRecord>;
}

export const DEFAULT_SEARCH_LIMIT = 12;
export const MAX_SEARCH_LIMIT = 25;
export const MAX_SEARCH_QUERY_LENGTH = 200;

const VALID_SUBJECTS = new Set<string>(SUBJECTS.map((s) => s.slug));
const SUBJECT_NAME_MAP = new Map<string, string>(
  SUBJECTS.map((s) => [s.slug, s.nameFa])
);
const VALID_GRADES = new Set<number>([10, 11, 12]);

export function createDefaultSearchFilters(): QuestionSearchFilters {
  return {
    q: "",
    subject: "",
    grade: null,
    chapter: "",
    topic: "",
    type: "",
    examYear: null,
    examSession: "",
    hasImage: null,
    page: 1,
    limit: DEFAULT_SEARCH_LIMIT,
  };
}

function readSingleParam(
  raw: URLSearchParams | Record<string, string | string[] | undefined>,
  key: string
): string {
  if (raw instanceof URLSearchParams) {
    return (raw.get(key) ?? "").trim();
  }
  const value = raw[key];
  if (Array.isArray(value)) {
    return (value[0] ?? "").trim();
  }
  return typeof value === "string" ? value.trim() : "";
}

export function validateSearchQueryParams(
  raw: URLSearchParams | Record<string, string | string[] | undefined>
): { ok: true; filters: QuestionSearchFilters } | { ok: false; error: string } {
  const q = readSingleParam(raw, "q");
  if (q.length > MAX_SEARCH_QUERY_LENGTH) {
    return {
      ok: false,
      error: "عبارت جستجو نباید بیشتر از ۲۰۰ کاراکتر باشد.",
    };
  }

  const subjectRaw = readSingleParam(raw, "subject");
  if (subjectRaw && !VALID_SUBJECTS.has(subjectRaw)) {
    return {
      ok: false,
      error: "درس انتخاب‌شده معتبر نیست.",
    };
  }
  const subject = subjectRaw as SubjectSlug | "";

  const gradeRaw = normalizeDigitsToAscii(readSingleParam(raw, "grade"));
  let grade: Grade | null = null;
  if (gradeRaw) {
    const parsedGrade = Number(gradeRaw);
    if (!Number.isInteger(parsedGrade) || !VALID_GRADES.has(parsedGrade)) {
      return {
        ok: false,
        error: "پایه تحصیلی باید دهم، یازدهم یا دوازدهم باشد.",
      };
    }
    grade = parsedGrade as Grade;
  }

  const chapter = readSingleParam(raw, "chapter");
  if (chapter.length > 120) {
    return {
      ok: false,
      error: "عنوان فصل بیش از حد طولانی است.",
    };
  }

  const topic = readSingleParam(raw, "topic");
  if (topic.length > 120) {
    return {
      ok: false,
      error: "عنوان مبحث بیش از حد طولانی است.",
    };
  }

  const typeRaw = readSingleParam(raw, "type");
  if (typeRaw && typeRaw !== "original" && typeRaw !== "official") {
    return {
      ok: false,
      error: "نوع سؤال باید تألیفی یا سراسری باشد.",
    };
  }
  const type = typeRaw as QuestionType | "";

  const examYearRaw = normalizeDigitsToAscii(readSingleParam(raw, "examYear"));
  let examYear: number | null = null;
  if (examYearRaw) {
    const parsedYear = Number(examYearRaw);
    if (!Number.isInteger(parsedYear) || parsedYear < 1380 || parsedYear > 1420) {
      return {
        ok: false,
        error: "سال کنکور انتخاب‌شده معتبر نیست.",
      };
    }
    examYear = parsedYear;
  }

  const examSession = readSingleParam(raw, "examSession");
  if (examSession.length > 80) {
    return {
      ok: false,
      error: "نوبت کنکور انتخاب‌شده معتبر نیست.",
    };
  }

  const hasImageRaw = readSingleParam(raw, "hasImage").toLowerCase();
  let hasImage: boolean | null = null;
  if (hasImageRaw) {
    if (hasImageRaw === "true" || hasImageRaw === "1") {
      hasImage = true;
    } else if (hasImageRaw === "false" || hasImageRaw === "0") {
      hasImage = false;
    } else {
      return {
        ok: false,
        error: "مقدار فیلتر تصویر نامعتبر است.",
      };
    }
  }

  const pageRaw = normalizeDigitsToAscii(readSingleParam(raw, "page"));
  let page = 1;
  if (pageRaw) {
    const parsedPage = Number(pageRaw);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 10000) {
      return {
        ok: false,
        error: "شماره صفحه نامعتبر است.",
      };
    }
    page = parsedPage;
  }

  const limitRaw = normalizeDigitsToAscii(readSingleParam(raw, "limit"));
  let limit = DEFAULT_SEARCH_LIMIT;
  if (limitRaw) {
    const parsedLimit = Number(limitRaw);
    if (
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > MAX_SEARCH_LIMIT
    ) {
      return {
        ok: false,
        error: "تعداد نتایج در هر صفحه باید بین ۱ تا ۲۵ باشد.",
      };
    }
    limit = parsedLimit;
  }

  return {
    ok: true,
    filters: {
      q,
      subject,
      grade,
      chapter,
      topic,
      type,
      examYear,
      examSession,
      hasImage,
      page,
      limit,
    },
  };
}

function isValidPublicQuestion(q: Question): boolean {
  if (!q || typeof q !== "object") return false;
  if (typeof q.id !== "string" || !q.id.trim()) return false;
  if (!VALID_SUBJECTS.has(q.subject)) return false;
  if (!VALID_GRADES.has(q.grade)) return false;
  if (q.type !== "original" && q.type !== "official") return false;
  if (q.validationStatus === "pending") return false;
  if (typeof q.text !== "string" || !q.text.trim()) return false;
  if (!Array.isArray(q.options) || q.options.length !== 4) return false;
  if (q.options.some((opt) => typeof opt !== "string" || !opt.trim())) return false;
  if (![0, 1, 2, 3].includes(q.correctIndex)) return false;
  if (typeof q.explanation !== "string" || !q.explanation.trim()) return false;
  return true;
}

function classifyKonkurSession(
  question: Question,
  packageIds: readonly string[]
): KonkurSessionFilter | null {
  if (question.type !== "official") return null;

  const sessionNorm = buildDualSearchForms(question.examSession ?? "").spaced;
  if (sessionNorm.includes("نوبت اول")) return "s1";
  if (sessionNorm.includes("نوبت دوم")) return "s2";

  for (const pkgId of packageIds) {
    if (pkgId.startsWith("konkur-") && pkgId.endsWith("-s2")) return "s2";
    if (/^konkur-140[2-9]$/.test(pkgId)) return "s1";
  }

  return "single";
}

function entryPriority(entry: RawPackageQuestionEntry): number {
  let score = 0;
  if (entry.isCustomOrEdited) score += 100;
  if (entry.packageId.startsWith("konkur-")) score += 20;
  return score;
}

function sortPackageIds(packageIds: Iterable<string>): string[] {
  return Array.from(new Set(packageIds)).sort((a, b) => {
    const aKonkur = a.startsWith("konkur-") ? 0 : 1;
    const bKonkur = b.startsWith("konkur-") ? 0 : 1;
    if (aKonkur !== bKonkur) return aKonkur - bKonkur;
    return a.localeCompare(b, "en");
  });
}

function buildIndexedRecord(
  canonical: RawPackageQuestionEntry,
  grades: Grade[],
  packageIds: string[]
): IndexedQuestionRecord {
  const q = canonical.question;
  const allImages = Array.isArray(q.images) ? q.images : [];
  const questionImages = allImages.filter((img) => img.placement !== "explanation");
  const explanationImages = allImages.filter((img) => img.placement === "explanation");

  const publicQuestion: PublicSearchQuestion = {
    id: q.id,
    subject: q.subject,
    grade: q.grade,
    grades,
    chapter: q.chapter,
    topic: q.topic,
    type: q.type,
    ...(q.examYear !== undefined ? { examYear: q.examYear } : {}),
    ...(q.examSession ? { examSession: q.examSession } : {}),
    source: q.source,
    text: q.text,
    ...(questionImages.length > 0 ? { images: questionImages } : {}),
    options: [...q.options] as [string, string, string, string],
    primaryPackageId: packageIds[0] ?? canonical.packageId,
    packageIds,
  };

  const subjectName = SUBJECT_NAME_MAP.get(q.subject) ?? q.subject;
  const gradeTexts = grades.map((g) => `پایه ${GRADE_LABELS[g]} ${g}`).join(" ");
  const yearText =
    q.examYear !== undefined
      ? `${q.examYear} ${toPersianNumber(q.examYear)} کنکور سراسری`
      : "";
  const typeText = q.type === "official" ? "سراسری کنکور" : "تألیفی";

  const textStr = q.text;
  const optionsStr = q.options.join(" ");
  const chapterTopicStr = `${q.chapter} ${q.topic} ${q.source}`;
  const metadataStr = `${subjectName} ${gradeTexts} ${yearText} ${q.examSession ?? ""} ${typeText}`;

  const textForms = buildDualSearchForms(textStr);
  const optionsForms = buildDualSearchForms(optionsStr);
  const chapterTopicForms = buildDualSearchForms(chapterTopicStr);
  const metadataForms = buildDualSearchForms(metadataStr);

  return {
    publicQuestion,
    answerPayload: {
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      ...(q.textbookSource ? { textbookSource: q.textbookSource } : {}),
      explanationImages,
    },
    hasImage: allImages.length > 0,
    isRealChapter: !isPerQuestionOfficialChapter(q.chapter),
    chapterForms: buildDualSearchForms(q.chapter),
    topicForms: buildDualSearchForms(q.topic),
    sessionCode: classifyKonkurSession(q, packageIds),
    sessionForms: buildDualSearchForms(q.examSession ?? ""),
    textForms,
    optionsForms,
    chapterTopicForms,
    metadataForms,
    combinedForms: {
      spaced: `${textForms.spaced} ${optionsForms.spaced} ${chapterTopicForms.spaced} ${metadataForms.spaced}`.trim(),
      joined: `${textForms.joined} ${optionsForms.joined} ${chapterTopicForms.joined} ${metadataForms.joined}`.trim(),
    },
  };
}

/**
 * Builds a deduplicated, normalized search index over all verified questions.
 * Official Konkur questions appearing across multiple packages share one entry
 * with aggregated grades and package references so results never duplicate IDs.
 */
export function buildQuestionSearchIndex(
  entries: readonly RawPackageQuestionEntry[]
): QuestionSearchIndex {
  const grouped = new Map<string, RawPackageQuestionEntry[]>();

  for (const entry of entries) {
    if (!entry || !entry.packageId || !isValidPublicQuestion(entry.question)) {
      continue;
    }
    const existing = grouped.get(entry.question.id);
    if (existing) {
      existing.push(entry);
    } else {
      grouped.set(entry.question.id, [entry]);
    }
  }

  const records: IndexedQuestionRecord[] = [];
  const byId = new Map<string, IndexedQuestionRecord>();

  for (const group of grouped.values()) {
    let canonical = group[0];
    let bestPriority = entryPriority(canonical);
    const gradeSet = new Set<Grade>([canonical.question.grade]);
    const packageSet = new Set<string>([canonical.packageId]);

    for (let i = 1; i < group.length; i++) {
      const candidate = group[i];
      gradeSet.add(candidate.question.grade);
      packageSet.add(candidate.packageId);

      const prio = entryPriority(candidate);
      if (
        prio > bestPriority ||
        (prio === bestPriority &&
          candidate.packageId.localeCompare(canonical.packageId, "en") < 0)
      ) {
        canonical = candidate;
        bestPriority = prio;
      }
    }

    const grades = Array.from(gradeSet).sort((a, b) => a - b);
    const packageIds = sortPackageIds(packageSet);
    const indexed = buildIndexedRecord(canonical, grades, packageIds);
    records.push(indexed);
    byId.set(indexed.publicQuestion.id, indexed);
  }

  return { records, byId };
}

function matchesSessionFilter(
  record: IndexedQuestionRecord,
  sessionFilter: string
): boolean {
  if (!sessionFilter) return true;
  if (
    sessionFilter === "s1" ||
    sessionFilter === "s2" ||
    sessionFilter === "single"
  ) {
    return record.sessionCode === sessionFilter;
  }
  return matchesExactNormalizedValue(
    record.publicQuestion.examSession ?? "",
    sessionFilter
  );
}

function matchesNonQueryFilters(
  record: IndexedQuestionRecord,
  filters: QuestionSearchFilters,
  options?: {
    ignoreGrade?: boolean;
    ignoreChapter?: boolean;
    ignoreTopic?: boolean;
    ignoreExamYear?: boolean;
    ignoreExamSession?: boolean;
    ignoreHasImage?: boolean;
  }
): boolean {
  const q = record.publicQuestion;
  if (filters.subject && q.subject !== filters.subject) return false;
  if (!options?.ignoreGrade && filters.grade && !q.grades.includes(filters.grade)) {
    return false;
  }
  if (filters.type && q.type !== filters.type) return false;
  if (
    !options?.ignoreExamYear &&
    filters.examYear &&
    q.examYear !== filters.examYear
  ) {
    return false;
  }
  if (
    !options?.ignoreExamSession &&
    filters.examSession &&
    !matchesSessionFilter(record, filters.examSession)
  ) {
    return false;
  }
  if (!options?.ignoreHasImage && filters.hasImage !== null) {
    if (record.hasImage !== filters.hasImage) return false;
  }
  if (
    !options?.ignoreChapter &&
    filters.chapter &&
    !matchesExactNormalizedValue(q.chapter, filters.chapter)
  ) {
    return false;
  }
  if (
    !options?.ignoreTopic &&
    filters.topic &&
    !matchesExactNormalizedValue(q.topic, filters.topic)
  ) {
    return false;
  }
  return true;
}

function scoreRecordForQuery(
  record: IndexedQuestionRecord,
  parsedQuery: ParsedSearchQuery
): number {
  let score = 10;
  if (containsNormalizedPhrase(record.textForms, parsedQuery)) score += 120;
  if (containsNormalizedPhrase(record.chapterTopicForms, parsedQuery)) score += 90;
  if (containsNormalizedPhrase(record.optionsForms, parsedQuery)) score += 60;
  if (matchesDualSearchQuery(record.textForms, parsedQuery)) score += 40;
  if (matchesDualSearchQuery(record.chapterTopicForms, parsedQuery)) score += 30;
  if (matchesDualSearchQuery(record.optionsForms, parsedQuery)) score += 20;
  if (matchesDualSearchQuery(record.metadataForms, parsedQuery)) score += 10;
  return score;
}

function computeFacets(
  records: readonly IndexedQuestionRecord[],
  filters: QuestionSearchFilters
): QuestionSearchFacets {
  const gradeSet = new Set<Grade>();
  const chapterMap = new Map<string, string>();
  const topicMap = new Map<string, string>();
  const examYearSet = new Set<number>();
  const examSessionSet = new Set<KonkurSessionFilter>();

  for (const rec of records) {
    const q = rec.publicQuestion;

    // Available grades for current subject/type
    if (
      matchesNonQueryFilters(rec, filters, {
        ignoreGrade: true,
        ignoreChapter: true,
        ignoreTopic: true,
        ignoreExamYear: true,
        ignoreExamSession: true,
        ignoreHasImage: true,
      })
    ) {
      for (const g of q.grades) gradeSet.add(g);
    }

    // Available examYears and examSessions for current subject/grade/type
    if (
      matchesNonQueryFilters(rec, filters, {
        ignoreChapter: true,
        ignoreTopic: true,
        ignoreExamYear: true,
        ignoreExamSession: true,
        ignoreHasImage: true,
      })
    ) {
      if (q.examYear !== undefined) {
        examYearSet.add(q.examYear);
      }
      if (
        rec.sessionCode &&
        (!filters.examYear || q.examYear === filters.examYear)
      ) {
        examSessionSet.add(rec.sessionCode);
      }
    }

    // Chapters & topics are scoped when subject is selected so dropdowns remain clean & relevant
    if (filters.subject) {
      if (
        rec.isRealChapter &&
        matchesNonQueryFilters(rec, filters, {
          ignoreChapter: true,
          ignoreTopic: true,
          ignoreHasImage: true,
        })
      ) {
        const key = rec.chapterForms.spaced;
        if (key && !chapterMap.has(key)) {
          chapterMap.set(key, q.chapter);
        }
      }

      if (
        matchesNonQueryFilters(rec, filters, {
          ignoreTopic: true,
          ignoreHasImage: true,
        })
      ) {
        const key = rec.topicForms.spaced;
        if (key && !topicMap.has(key)) {
          topicMap.set(key, q.topic);
        }
      }
    }
  }

  const sessionOrder: Record<KonkurSessionFilter, number> = {
    s1: 0,
    s2: 1,
    single: 2,
  };

  return {
    grades: Array.from(gradeSet).sort((a, b) => a - b),
    chapters: Array.from(chapterMap.values()).sort((a, b) =>
      a.localeCompare(b, "fa")
    ),
    topics: Array.from(topicMap.values()).sort((a, b) =>
      a.localeCompare(b, "fa")
    ),
    examYears: Array.from(examYearSet).sort((a, b) => b - a),
    examSessions: Array.from(examSessionSet).sort(
      (a, b) => sessionOrder[a] - sessionOrder[b]
    ),
  };
}

function selectPackageForFilters(
  question: PublicSearchQuestion,
  filters: QuestionSearchFilters
): PublicSearchQuestion {
  if (filters.grade && filters.type !== "official" && !filters.examYear) {
    const gradePkgPrefix = `${question.subject}-${filters.grade}-pkg-`;
    const matchingPkg = question.packageIds.find((pkgId) =>
      pkgId.startsWith(gradePkgPrefix)
    );
    if (matchingPkg && matchingPkg !== question.primaryPackageId) {
      return {
        ...question,
        primaryPackageId: matchingPkg,
      };
    }
  }
  return question;
}

export function executeQuestionSearch(
  index: QuestionSearchIndex,
  filters: QuestionSearchFilters
): QuestionSearchResult {
  const parsedQuery = parseSearchQuery(filters.q);
  const hasQuery =
    parsedQuery.spacedTokens.length > 0 || parsedQuery.joinedTokens.length > 0;

  const matched: Array<{ record: IndexedQuestionRecord; score: number }> = [];

  for (const record of index.records) {
    if (!matchesNonQueryFilters(record, filters)) continue;
    if (hasQuery && !matchesDualSearchQuery(record.combinedForms, parsedQuery)) {
      continue;
    }

    const score = hasQuery ? scoreRecordForQuery(record, parsedQuery) : 0;
    matched.push({ record, score });
  }

  if (hasQuery) {
    matched.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const yearA = a.record.publicQuestion.examYear ?? 0;
      const yearB = b.record.publicQuestion.examYear ?? 0;
      if (yearB !== yearA) return yearB - yearA;
      return a.record.publicQuestion.id.localeCompare(
        b.record.publicQuestion.id,
        "en"
      );
    });
  }

  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / filters.limit));
  const safePage = Math.min(filters.page, totalPages);
  const start = (safePage - 1) * filters.limit;
  const items = matched
    .slice(start, start + filters.limit)
    .map((entry) => selectPackageForFilters(entry.record.publicQuestion, filters));

  const facets = computeFacets(index.records, filters);

  return {
    items,
    total,
    page: safePage,
    limit: filters.limit,
    totalPages,
    facets,
  };
}

export function resolveQuestionAttempt(
  index: QuestionSearchIndex,
  questionId: string,
  selectedIndex: 0 | 1 | 2 | 3,
  packageId?: string
): QuestionAttemptReveal | null {
  const record = index.byId.get(questionId);
  if (!record) return null;

  if (
    packageId &&
    record.publicQuestion.packageIds.length > 0 &&
    !record.publicQuestion.packageIds.includes(packageId)
  ) {
    return null;
  }

  const { correctIndex, explanation, textbookSource, explanationImages } =
    record.answerPayload;

  return {
    questionId: record.publicQuestion.id,
    selectedIndex,
    correctIndex,
    isCorrect: selectedIndex === correctIndex,
    explanation,
    ...(textbookSource ? { textbookSource } : {}),
    explanationImages,
  };
}
