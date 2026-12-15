import crypto from "node:crypto";
import { SUBJECTS, toPersianNumber } from "../data/curriculum.ts";
import type {
  Grade,
  Question,
  QuestionImage,
  QuestionType,
  SubjectSlug,
  ValidationStatus,
} from "../types/quiz";
import { isSafeQuestionImageSrc } from "./image-assets.ts";
import { validateLatexExpressions } from "./math.ts";
import { validateAndNormalizeTextbookSource } from "./textbook-source.ts";

const VALID_SUBJECTS = new Set<string>(SUBJECTS.map((s) => s.slug));
const VALID_GRADES = new Set<number>([10, 11, 12]);

export function validateQuestionPayloadCore(
  raw: Record<string, unknown>,
  registeredPackageIds: readonly string[],
  requireId = false
): { ok: true; data: { packageId: string; question: Question } } | { ok: false; error: string } {
  const packageId = typeof raw.packageId === "string" ? raw.packageId.trim() : "";
  if (!packageId || !registeredPackageIds.includes(packageId)) {
    return { ok: false, error: "شناسه بسته آزمون معتبر نیست." };
  }

  const subject = typeof raw.subject === "string" ? raw.subject.trim() : "";
  if (!VALID_SUBJECTS.has(subject)) {
    return { ok: false, error: "درس انتخاب‌شده معتبر نیست." };
  }

  const grade = Number(raw.grade);
  if (!VALID_GRADES.has(grade)) {
    return { ok: false, error: "پایه تحصیلی باید ۱۰، ۱۱ یا ۱۲ باشد." };
  }

  const chapter = typeof raw.chapter === "string" ? raw.chapter.trim() : "";
  const topic = typeof raw.topic === "string" ? raw.topic.trim() : "";
  const source = typeof raw.source === "string" ? raw.source.trim() : "";
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  const explanation = typeof raw.explanation === "string" ? raw.explanation.trim() : "";

  if (!chapter || !topic || !source || !text || !explanation) {
    return { ok: false, error: "تمامی فیلدهای فصل، مبحث، منبع، متن سؤال و پاسخ تشریحی الزامی هستند." };
  }

  const type = raw.type === "official" ? "official" : raw.type === "original" ? "original" : null;
  if (!type) {
    return { ok: false, error: "نوع سؤال باید تألیفی یا سراسری باشد." };
  }

  let examYear: number | undefined;
  let examSession: string | undefined;
  if (type === "official") {
    const yr = Number(raw.examYear);
    if (!Number.isInteger(yr) || yr < 1380 || yr > 1420) {
      return { ok: false, error: "برای سؤال سراسری، سال آزمون معتبر (مثلاً ۱۴۰۴) الزامی است." };
    }
    examYear = yr;
    if (typeof raw.examSession === "string" && raw.examSession.trim()) {
      examSession = raw.examSession.trim();
    }
  }

  if (!Array.isArray(raw.options) || raw.options.length !== 4) {
    return { ok: false, error: "سؤال باید دقیقاً ۴ گزینه داشته باشد." };
  }
  const cleanOptions = raw.options.map((o) => (typeof o === "string" ? o.trim() : ""));
  if (cleanOptions.some((o) => o.length === 0)) {
    return { ok: false, error: "هیچ‌یک از ۴ گزینه نمی‌تواند خالی باشد." };
  }

  const correctIndex = Number(raw.correctIndex);
  if (![0, 1, 2, 3].includes(correctIndex)) {
    return { ok: false, error: "گزینه صحیح باید بین ۱ تا ۴ انتخاب شود." };
  }

  const validationStatus: ValidationStatus =
    raw.validationStatus === "pending" ? "pending" : "verified";

  const textIssues = validateLatexExpressions(text);
  if (textIssues.length > 0) {
    return {
      ok: false,
      error: `خطای فرمول ریاضی (LaTeX) در صورت سؤال: ${textIssues[0].message}`,
    };
  }

  for (let i = 0; i < cleanOptions.length; i++) {
    const optIssues = validateLatexExpressions(cleanOptions[i]);
    if (optIssues.length > 0) {
      return {
        ok: false,
        error: `خطای فرمول ریاضی (LaTeX) در گزینه ${toPersianNumber(i + 1)}: ${optIssues[0].message}`,
      };
    }
  }

  const explIssues = validateLatexExpressions(explanation);
  if (explIssues.length > 0) {
    return {
      ok: false,
      error: `خطای فرمول ریاضی (LaTeX) در پاسخ تشریحی: ${explIssues[0].message}`,
    };
  }

  const textbookValidation = validateAndNormalizeTextbookSource(raw.textbookSource, {
    validSubjects: VALID_SUBJECTS,
    validGrades: VALID_GRADES,
  });
  if (!textbookValidation.ok) {
    return { ok: false, error: textbookValidation.error };
  }

  let id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (requireId && !id) {
    return { ok: false, error: "شناسه سؤال الزامی است." };
  }
  if (!id) {
    id = `${packageId}-custom-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
  }

  let images: QuestionImage[] | undefined;
  if (raw.images !== undefined && raw.images !== null) {
    if (!Array.isArray(raw.images)) {
      return { ok: false, error: "فهرست تصاویر باید یک آرایه معتبر باشد." };
    }
    if (raw.images.length > 0) {
      const validImgs: QuestionImage[] = [];
      for (let idx = 0; idx < raw.images.length; idx++) {
        const item = raw.images[idx];
        if (!item || typeof item !== "object") {
          return {
            ok: false,
            error: `مشخصات تصویر شماره ${toPersianNumber(idx + 1)} نامعتبر است.`,
          };
        }
        const img = item as Partial<QuestionImage>;
        const src = typeof img.src === "string" ? img.src.trim() : "";
        if (!isSafeQuestionImageSrc(src)) {
          return {
            ok: false,
            error: `مسیر تصویر شماره ${toPersianNumber(idx + 1)} معتبر نیست.`,
          };
        }
        const alt = typeof img.alt === "string" ? img.alt.trim() : "";
        if (!alt) {
          return {
            ok: false,
            error: `متن جایگزین (alt) برای تصویر شماره ${toPersianNumber(idx + 1)} الزامی است.`,
          };
        }
        const width = Number(img.width);
        const height = Number(img.height);
        if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
          return {
            ok: false,
            error: `ابعاد تصویر شماره ${toPersianNumber(idx + 1)} باید عدد صحیح مثبت باشد.`,
          };
        }
        validImgs.push({
          src,
          alt,
          width,
          height,
          placement: img.placement === "explanation" ? "explanation" : "question",
        });
      }
      if (validImgs.length > 0) images = validImgs;
    }
  }

  const question: Question = {
    id,
    subject: subject as SubjectSlug,
    grade: grade as Grade,
    chapter,
    topic,
    type: type as QuestionType,
    ...(examYear !== undefined ? { examYear } : {}),
    ...(examSession ? { examSession } : {}),
    source,
    ...(textbookValidation.value ? { textbookSource: textbookValidation.value } : {}),
    text,
    ...(images ? { images } : {}),
    options: cleanOptions as [string, string, string, string],
    correctIndex: correctIndex as 0 | 1 | 2 | 3,
    explanation,
    validationStatus,
  };

  return { ok: true, data: { packageId, question } };
}
