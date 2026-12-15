import type {
  Grade,
  QuestionTextbookSource,
  SubjectSlug,
} from "../types/quiz";

export const MAX_TEXTBOOK_PAGE_NUMBER = 1000;

export interface TextbookSourceValidationOptions {
  validSubjects: ReadonlySet<string>;
  validGrades: ReadonlySet<number>;
}

export type TextbookSourceValidationResult =
  | { ok: true; value: QuestionTextbookSource | undefined }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Returns a canonical property-ordered copy of QuestionTextbookSource so JSON
 * export/import round-trips and equality diffs remain deterministic.
 */
export function canonicalizeTextbookSource(
  source?: QuestionTextbookSource | null
): QuestionTextbookSource | undefined {
  if (!source) return undefined;

  if (source.status === "unmapped") {
    return { status: "unmapped" };
  }

  return {
    status: "mapped",
    ...(source.textbookTitle ? { textbookTitle: source.textbookTitle.trim() } : {}),
    ...(source.textbookCode ? { textbookCode: source.textbookCode.trim() } : {}),
    ...(source.subject !== undefined ? { subject: source.subject } : {}),
    ...(source.grade !== undefined ? { grade: source.grade } : {}),
    ...(source.lessonTitle ? { lessonTitle: source.lessonTitle.trim() } : {}),
    ...(source.pageNumber !== undefined ? { pageNumber: source.pageNumber } : {}),
  };
}

/**
 * Validates and normalizes raw `textbookSource` input from API requests or archives.
 * Rejects invalid page numbers, unknown subjects/grades, and incomplete mapped records.
 */
export function validateAndNormalizeTextbookSource(
  raw: unknown,
  options: TextbookSourceValidationOptions
): TextbookSourceValidationResult {
  if (raw === undefined || raw === null) {
    return { ok: true, value: undefined };
  }

  if (!isPlainObject(raw)) {
    return { ok: false, error: "ساختار منبع درسی (textbookSource) نامعتبر است." };
  }

  const status =
    raw.status === "mapped" ? "mapped" : raw.status === "unmapped" ? "unmapped" : null;
  if (!status) {
    return {
      ok: false,
      error: "وضعیت نگاشت منبع درسی باید mapped یا unmapped باشد.",
    };
  }

  if (status === "unmapped") {
    const hasUnexpectedFields =
      (typeof raw.textbookTitle === "string" && raw.textbookTitle.trim().length > 0) ||
      (typeof raw.textbookCode === "string" && raw.textbookCode.trim().length > 0) ||
      raw.subject !== undefined ||
      raw.grade !== undefined ||
      (typeof raw.lessonTitle === "string" && raw.lessonTitle.trim().length > 0) ||
      (raw.pageNumber !== undefined && raw.pageNumber !== null && raw.pageNumber !== "");

    if (hasUnexpectedFields) {
      return {
        ok: false,
        error: "برای منبع درسی با وضعیت unmapped نباید اطلاعات کتاب یا شماره صفحه ثبت شود.",
      };
    }

    return { ok: true, value: { status: "unmapped" } };
  }

  const textbookTitle =
    typeof raw.textbookTitle === "string" ? raw.textbookTitle.trim() : "";
  if (!textbookTitle) {
    return { ok: false, error: "عنوان کتاب درسی در منبع درسی الزامی است." };
  }

  let textbookCode: string | undefined;
  if (raw.textbookCode !== undefined && raw.textbookCode !== null && raw.textbookCode !== "") {
    if (typeof raw.textbookCode !== "string" || !/^\d{3,10}$/.test(raw.textbookCode.trim())) {
      return { ok: false, error: "کد کتاب درسی باید عددی معتبر باشد." };
    }
    textbookCode = raw.textbookCode.trim();
  }

  const subject = typeof raw.subject === "string" ? raw.subject.trim() : "";
  if (!subject || !options.validSubjects.has(subject)) {
    return { ok: false, error: "درس منبع درسی معتبر نیست." };
  }

  const gradeNum = Number(raw.grade);
  if (!Number.isInteger(gradeNum) || !options.validGrades.has(gradeNum)) {
    return { ok: false, error: "پایه تحصیلی منبع درسی باید ۱۰، ۱۱ یا ۱۲ باشد." };
  }

  const lessonTitle =
    typeof raw.lessonTitle === "string" ? raw.lessonTitle.trim() : "";
  if (raw.lessonTitle !== undefined && raw.lessonTitle !== null && typeof raw.lessonTitle !== "string") {
    return { ok: false, error: "عنوان درس یا فصل منبع درسی باید متن باشد." };
  }

  let pageNumber: number | undefined;
  if (raw.pageNumber !== undefined && raw.pageNumber !== null && raw.pageNumber !== "") {
    const parsedPage = Number(raw.pageNumber);
    if (
      !Number.isInteger(parsedPage) ||
      parsedPage <= 0 ||
      parsedPage > MAX_TEXTBOOK_PAGE_NUMBER
    ) {
      return {
        ok: false,
        error: `شماره صفحه کتاب درسی باید عدد صحیح بین ۱ تا ${MAX_TEXTBOOK_PAGE_NUMBER} باشد.`,
      };
    }
    pageNumber = parsedPage;
  }

  if (!lessonTitle && pageNumber === undefined) {
    return {
      ok: false,
      error: "برای منبع درسی ثبت‌شده، حداقل عنوان درس/فصل یا شماره صفحه دقیق الزامی است.",
    };
  }

  return {
    ok: true,
    value: canonicalizeTextbookSource({
      status: "mapped",
      textbookTitle,
      ...(textbookCode ? { textbookCode } : {}),
      subject: subject as SubjectSlug,
      grade: gradeNum as Grade,
      ...(lessonTitle ? { lessonTitle } : {}),
      ...(pageNumber !== undefined ? { pageNumber } : {}),
    }),
  };
}
