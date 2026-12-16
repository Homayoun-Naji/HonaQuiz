import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type {
  Grade,
  Question,
  QuestionImage,
  QuestionTextbookSource,
  QuestionType,
  SubjectSlug,
  ValidationStatus,
} from "../types/quiz";
import {
  isSafeQuestionImageSrc,
  isSafeStaticImageSrc,
  isSafeUploadedImageSrc,
  STATIC_QUESTION_IMAGE_PREFIX,
} from "./image-assets.ts";
import {
  canonicalizeTextbookSource,
  validateAndNormalizeTextbookSource,
} from "./textbook-source.ts";

export const QUESTION_BANK_ARCHIVE_FORMAT = "honaquiz-question-bank" as const;
export const QUESTION_BANK_ARCHIVE_SCHEMA_VERSION = 1 as const;
export const MAX_COMPRESSED_ARCHIVE_BYTES = 25 * 1024 * 1024;
export const MAX_DECOMPRESSED_ARCHIVE_BYTES = 100 * 1024 * 1024;

export interface TextbookSourceMetadata {
  categoryId: string;
  titleFa: string;
  textbookTitle: string;
  textbookCode: string;
  textbookUrl: string;
}

export interface KonkurArchiveMetadata {
  examId: string;
  year: number;
  title: string;
  sessionCode: "single" | "s1" | "s2";
  sessionLabel: string;
  sourceUrl: string;
}

export interface ExportedPackageRecord {
  packageId: string;
  kind: "practice" | "konkur";
  title: string;
  subject?: SubjectSlug;
  grade?: Grade;
  packageNumber?: number;
  textbook?: TextbookSourceMetadata;
  konkur?: KonkurArchiveMetadata;
  questions: Question[];
}

export interface QuestionBankArchiveSummary {
  packageCount: number;
  questionCount: number;
  imageReferenceCount: number;
  uniqueImageAssetCount: number;
}

export interface QuestionBankArchive {
  format: typeof QUESTION_BANK_ARCHIVE_FORMAT;
  schemaVersion: typeof QUESTION_BANK_ARCHIVE_SCHEMA_VERSION;
  exportedAt: string;
  summary: QuestionBankArchiveSummary;
  packages: ExportedPackageRecord[];
}

export interface ArchiveValidationOptions {
  registeredPackageIds: readonly string[];
  validSubjects: ReadonlySet<string>;
  validGrades: ReadonlySet<number>;
  publicDir?: string;
  requireAllRegisteredPackages?: boolean;
}

export type ArchiveValidationResult =
  | { ok: true; archive: QuestionBankArchive }
  | { ok: false; error: string; errors: string[] };

export interface QuestionRecordDiff {
  packageId: string;
  id: string;
  action: "upsert" | "delete";
  question?: Question;
}

const VALID_IMAGE_PLACEMENTS = new Set(["question", "explanation"]);
const VALID_KONKUR_SESSIONS = new Set(["single", "s1", "s2"]);
const MAX_COLLECTED_ERRORS = 50;
const UTF8_FATAL_DECODER = new TextDecoder("utf-8", { fatal: true });

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function pushError(errors: string[], message: string): void {
  if (errors.length < MAX_COLLECTED_ERRORS) {
    errors.push(message);
  }
}

export function canonicalizeQuestionImage(img: QuestionImage): QuestionImage {
  return {
    src: img.src,
    alt: img.alt,
    width: img.width,
    height: img.height,
    placement: img.placement === "explanation" ? "explanation" : "question",
  };
}

export function canonicalizeQuestion(q: Question): Question {
  const images =
    Array.isArray(q.images) && q.images.length > 0
      ? q.images.map(canonicalizeQuestionImage)
      : undefined;
  const textbookSource = canonicalizeTextbookSource(q.textbookSource);

  return {
    id: q.id,
    subject: q.subject,
    grade: q.grade,
    chapter: q.chapter,
    topic: q.topic,
    type: q.type,
    ...(q.examYear !== undefined ? { examYear: q.examYear } : {}),
    ...(q.examSession ? { examSession: q.examSession } : {}),
    source: q.source,
    ...(textbookSource ? { textbookSource } : {}),
    text: q.text,
    ...(images ? { images } : {}),
    options: [q.options[0], q.options[1], q.options[2], q.options[3]],
    correctIndex: q.correctIndex,
    explanation: q.explanation,
    validationStatus: q.validationStatus,
  };
}

export function areQuestionsLogicallyEqual(a: Question, b: Question): boolean {
  const ca = canonicalizeQuestion(a);
  const cb = canonicalizeQuestion(b);
  return JSON.stringify(ca) === JSON.stringify(cb);
}

export function computeArchiveSummary(
  packages: readonly ExportedPackageRecord[]
): QuestionBankArchiveSummary {
  let questionCount = 0;
  let imageReferenceCount = 0;
  const uniqueImages = new Set<string>();

  for (const pkg of packages) {
    questionCount += pkg.questions.length;
    for (const q of pkg.questions) {
      if (Array.isArray(q.images)) {
        imageReferenceCount += q.images.length;
        for (const img of q.images) {
          uniqueImages.add(img.src);
        }
      }
    }
  }

  return {
    packageCount: packages.length,
    questionCount,
    imageReferenceCount,
    uniqueImageAssetCount: uniqueImages.size,
  };
}

export function buildQuestionBankArchive(
  packages: ExportedPackageRecord[],
  exportedAt = new Date().toISOString()
): QuestionBankArchive {
  const normalizedPackages: ExportedPackageRecord[] = packages.map((pkg) => ({
    packageId: pkg.packageId,
    kind: pkg.kind,
    title: pkg.title,
    ...(pkg.subject !== undefined ? { subject: pkg.subject } : {}),
    ...(pkg.grade !== undefined ? { grade: pkg.grade } : {}),
    ...(pkg.packageNumber !== undefined ? { packageNumber: pkg.packageNumber } : {}),
    ...(pkg.textbook ? { textbook: { ...pkg.textbook } } : {}),
    ...(pkg.konkur ? { konkur: { ...pkg.konkur } } : {}),
    questions: pkg.questions.map(canonicalizeQuestion),
  }));

  return {
    format: QUESTION_BANK_ARCHIVE_FORMAT,
    schemaVersion: QUESTION_BANK_ARCHIVE_SCHEMA_VERSION,
    exportedAt,
    summary: computeArchiveSummary(normalizedPackages),
    packages: normalizedPackages,
  };
}

export function serializeArchiveToGzip(archive: QuestionBankArchive): {
  buffer: Buffer;
  sha256: string;
  uncompressedBytes: number;
  compressedBytes: number;
} {
  const jsonUtf8 = Buffer.from(JSON.stringify(archive), "utf-8");
  const compressed = zlib.gzipSync(jsonUtf8, { level: 9 });
  const sha256 = crypto.createHash("sha256").update(compressed).digest("hex");
  return {
    buffer: compressed,
    sha256,
    uncompressedBytes: jsonUtf8.byteLength,
    compressedBytes: compressed.byteLength,
  };
}

export function isGzipBuffer(buf: Uint8Array): boolean {
  return buf.byteLength >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

function isSafeImageSrcFormat(imageSrc: string): boolean {
  return isSafeQuestionImageSrc(imageSrc);
}

function resolvePublicImagePath(publicDir: string, imageSrc: string): string | null {
  if (!isSafeStaticImageSrc(imageSrc)) return null;

  const imagesRoot = path.resolve(publicDir, "images", "questions");
  if (!fs.existsSync(imagesRoot)) return null;

  let realImagesRoot: string;
  try {
    const rootStat = fs.lstatSync(imagesRoot);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) return null;
    realImagesRoot = fs.realpathSync(imagesRoot);
  } catch {
    return null;
  }

  const relFromImages = imageSrc.slice(STATIC_QUESTION_IMAGE_PREFIX.length);
  const segments = relFromImages.split("/");
  let current = imagesRoot;

  for (let i = 0; i < segments.length; i++) {
    current = path.join(current, segments[i]);
    try {
      const st = fs.lstatSync(current);
      if (st.isSymbolicLink()) {
        return null;
      }
      if (i < segments.length - 1) {
        if (!st.isDirectory()) return null;
      } else {
        if (!st.isFile()) return null;
      }
    } catch {
      return null;
    }
  }

  try {
    const realTarget = fs.realpathSync(/*turbopackIgnore: true*/ current);
    if (!realTarget.startsWith(realImagesRoot + path.sep)) {
      return null;
    }
    return realTarget;
  } catch {
    return null;
  }
}

function validateQuestionItem(
  raw: unknown,
  label: string,
  options: ArchiveValidationOptions,
  errors: string[]
): Question | null {
  if (!isPlainObject(raw)) {
    pushError(errors, `${label}: سؤال باید یک شیء JSON معتبر باشد.`);
    return null;
  }

  const id = isNonEmptyString(raw.id) ? raw.id.trim() : "";
  if (!id) {
    pushError(errors, `${label}: شناسه سؤال (id) نامعتبر یا خالی است.`);
    return null;
  }

  const qLabel = `${label} (${id})`;

  const subject = isNonEmptyString(raw.subject) ? raw.subject.trim() : "";
  if (!options.validSubjects.has(subject)) {
    pushError(errors, `${qLabel}: درس «${String(raw.subject)}» معتبر نیست.`);
  }

  const grade = Number(raw.grade);
  if (!Number.isInteger(grade) || !options.validGrades.has(grade)) {
    pushError(errors, `${qLabel}: پایه تحصیلی «${String(raw.grade)}» معتبر نیست.`);
  }

  const chapter = isNonEmptyString(raw.chapter) ? raw.chapter : "";
  const topic = isNonEmptyString(raw.topic) ? raw.topic : "";
  const source = isNonEmptyString(raw.source) ? raw.source : "";
  const text = isNonEmptyString(raw.text) ? raw.text : "";
  const explanation = isNonEmptyString(raw.explanation) ? raw.explanation : "";

  if (!chapter || !topic || !source || !text || !explanation) {
    pushError(
      errors,
      `${qLabel}: فیلدهای فصل، مبحث، منبع، متن سؤال و پاسخ تشریحی الزامی هستند.`
    );
  }

  const type: QuestionType | null =
    raw.type === "official" ? "official" : raw.type === "original" ? "original" : null;
  if (!type) {
    pushError(errors, `${qLabel}: نوع سؤال باید official یا original باشد.`);
  }

  let examYear: number | undefined;
  let examSession: string | undefined;
  if (type === "official") {
    const yr = Number(raw.examYear);
    if (!Number.isInteger(yr) || yr < 1380 || yr > 1420) {
      pushError(errors, `${qLabel}: سال آزمون (examYear) نامعتبر است.`);
    } else {
      examYear = yr;
    }
    if (raw.examSession !== undefined) {
      if (typeof raw.examSession !== "string") {
        pushError(errors, `${qLabel}: examSession باید رشته باشد.`);
      } else if (raw.examSession.trim().length > 0) {
        examSession = raw.examSession;
      }
    }
  } else if (raw.examYear !== undefined) {
    const yr = Number(raw.examYear);
    if (!Number.isInteger(yr) || yr < 1380 || yr > 1420) {
      pushError(errors, `${qLabel}: examYear نامعتبر است.`);
    } else {
      examYear = yr;
    }
  }

  let cleanOptions: [string, string, string, string] = ["", "", "", ""];
  if (!Array.isArray(raw.options) || raw.options.length !== 4) {
    pushError(errors, `${qLabel}: سؤال باید دقیقاً ۴ گزینه داشته باشد.`);
  } else {
    const mapped = raw.options.map((opt) => (typeof opt === "string" ? opt : ""));
    if (mapped.some((opt) => opt.trim().length === 0)) {
      pushError(errors, `${qLabel}: هیچ‌یک از ۴ گزینه نمی‌تواند خالی باشد.`);
    } else {
      cleanOptions = [mapped[0], mapped[1], mapped[2], mapped[3]];
    }
  }

  const correctIndex = Number(raw.correctIndex);
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    pushError(errors, `${qLabel}: correctIndex باید بین ۰ تا ۳ باشد.`);
  }

  const validationStatus: ValidationStatus | null =
    raw.validationStatus === "verified"
      ? "verified"
      : raw.validationStatus === "pending"
        ? "pending"
        : null;
  if (!validationStatus) {
    pushError(
      errors,
      `${qLabel}: validationStatus باید verified یا pending باشد.`
    );
  }

  let images: QuestionImage[] | undefined;
  if (raw.images !== undefined) {
    if (!Array.isArray(raw.images) || raw.images.length === 0) {
      pushError(errors, `${qLabel}: فیلد images در صورت وجود نباید خالی باشد.`);
    } else {
      const validImgs: QuestionImage[] = [];
      for (let idx = 0; idx < raw.images.length; idx++) {
        const img = raw.images[idx];
        if (!isPlainObject(img)) {
          pushError(errors, `${qLabel}: تصویر شماره ${idx + 1} معتبر نیست.`);
          continue;
        }
        const src = isNonEmptyString(img.src) ? img.src.trim() : "";
        if (!isSafeImageSrcFormat(src)) {
          pushError(errors, `${qLabel}: مسیر تصویر «${src}» معتبر نیست.`);
          continue;
        }
        if (options.publicDir && !isSafeUploadedImageSrc(src)) {
          const diskPath = resolvePublicImagePath(options.publicDir, src);
          if (!diskPath) {
            pushError(errors, `${qLabel}: فایل تصویر «${src}» روی سرور یافت نشد یا مسیر آن غیرمجاز است.`);
            continue;
          }
        }
        if (!isNonEmptyString(img.alt)) {
          pushError(errors, `${qLabel}: متن جایگزین تصویر (alt) خالی است.`);
          continue;
        }
        if (
          !Number.isInteger(img.width) ||
          Number(img.width) <= 0 ||
          !Number.isInteger(img.height) ||
          Number(img.height) <= 0
        ) {
          pushError(errors, `${qLabel}: ابعاد تصویر باید عدد صحیح مثبت باشد.`);
          continue;
        }
        if (
          img.placement !== undefined &&
          (typeof img.placement !== "string" || !VALID_IMAGE_PLACEMENTS.has(img.placement))
        ) {
          pushError(errors, `${qLabel}: مقدار placement تصویر نامعتبر است.`);
          continue;
        }
        validImgs.push({
          src,
          alt: String(img.alt),
          width: Number(img.width),
          height: Number(img.height),
          placement: img.placement === "explanation" ? "explanation" : "question",
        });
      }
      if (validImgs.length > 0) {
        images = validImgs;
      }
    }
  }

  let textbookSource: QuestionTextbookSource | undefined;
  if (raw.textbookSource !== undefined) {
    const tbValidation = validateAndNormalizeTextbookSource(raw.textbookSource, {
      validSubjects: options.validSubjects,
      validGrades: options.validGrades,
    });
    if (!tbValidation.ok) {
      pushError(errors, `${qLabel}: ${tbValidation.error}`);
    } else {
      textbookSource = tbValidation.value;
    }
  }

  if (errors.length > 0) {
    // Still return canonical object only when whole validation succeeds
  }

  return canonicalizeQuestion({
    id,
    subject: subject as SubjectSlug,
    grade: grade as Grade,
    chapter,
    topic,
    type: (type ?? "original") as QuestionType,
    ...(examYear !== undefined ? { examYear } : {}),
    ...(examSession ? { examSession } : {}),
    source,
    ...(textbookSource ? { textbookSource } : {}),
    text,
    ...(images ? { images } : {}),
    options: cleanOptions,
    correctIndex: (Number.isInteger(correctIndex) ? correctIndex : 0) as 0 | 1 | 2 | 3,
    explanation,
    validationStatus: (validationStatus ?? "verified") as ValidationStatus,
  });
}

export function validateQuestionBankArchive(
  raw: unknown,
  options: ArchiveValidationOptions
): ArchiveValidationResult {
  const errors: string[] = [];

  if (!isPlainObject(raw)) {
    return {
      ok: false,
      error: "ساختار ریشه فایل آرشیو باید یک شیء JSON معتبر باشد.",
      errors: ["ساختار ریشه فایل آرشیو باید یک شیء JSON معتبر باشد."],
    };
  }

  if (raw.format !== QUESTION_BANK_ARCHIVE_FORMAT) {
    return {
      ok: false,
      error: `فرمت آرشیو پشتیبانی نمی‌شود (انتظار: ${QUESTION_BANK_ARCHIVE_FORMAT}).`,
      errors: [`فرمت نامعتبر: ${String(raw.format ?? "نامشخص")}`],
    };
  }

  if (raw.schemaVersion !== QUESTION_BANK_ARCHIVE_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `نسخه اسکیمای آرشیو (${String(raw.schemaVersion ?? "نامشخص")}) پشتیبانی نمی‌شود.`,
      errors: [`نسخه اسکیمای نامعتبر: ${String(raw.schemaVersion ?? "نامشخص")}`],
    };
  }

  if (!isNonEmptyString(raw.exportedAt) || Number.isNaN(Date.parse(raw.exportedAt))) {
    pushError(errors, "تاریخ خروجی (exportedAt) در آرشیو معتبر نیست.");
  }

  if (!Array.isArray(raw.packages) || raw.packages.length === 0) {
    return {
      ok: false,
      error: "فهرست بسته‌های آزمون (packages) در آرشیو خالی یا نامعتبر است.",
      errors: ["فهرست بسته‌های آزمون (packages) باید آرایه‌ای غیرخالی باشد."],
    };
  }

  const registeredSet = new Set(options.registeredPackageIds);
  const seenPackages = new Set<string>();
  const seenOriginalQuestionIds = new Set<string>();
  const validatedPackages: ExportedPackageRecord[] = [];
  let totalQuestionCount = 0;

  for (let pIdx = 0; pIdx < raw.packages.length; pIdx++) {
    const pkgRaw = raw.packages[pIdx];
    const pkgLabel = `packages[${pIdx}]`;

    if (!isPlainObject(pkgRaw)) {
      pushError(errors, `${pkgLabel}: بسته آزمون باید یک شیء JSON باشد.`);
      continue;
    }

    const packageId = isNonEmptyString(pkgRaw.packageId) ? pkgRaw.packageId.trim() : "";
    if (!packageId) {
      pushError(errors, `${pkgLabel}: شناسه بسته (packageId) خالی یا نامعتبر است.`);
      continue;
    }

    if (seenPackages.has(packageId)) {
      pushError(errors, `بسته تکراری در آرشیو: ${packageId}`);
      continue;
    }
    seenPackages.add(packageId);

    if (!registeredSet.has(packageId)) {
      pushError(errors, `بسته «${packageId}» در سامانه ثبت نشده است.`);
      continue;
    }

    const kind =
      pkgRaw.kind === "practice" ? "practice" : pkgRaw.kind === "konkur" ? "konkur" : null;
    if (!kind) {
      pushError(errors, `${packageId}: نوع بسته (kind) باید practice یا konkur باشد.`);
    } else if (packageId.startsWith("konkur-") && kind !== "konkur") {
      pushError(errors, `${packageId}: بسته کنکور باید دارای نوع konkur باشد.`);
    } else if (!packageId.startsWith("konkur-") && kind !== "practice") {
      pushError(errors, `${packageId}: بسته تمرینی باید دارای نوع practice باشد.`);
    }

    const title = isNonEmptyString(pkgRaw.title) ? pkgRaw.title.trim() : "";
    if (!title) {
      pushError(errors, `${packageId}: عنوان بسته (title) الزامی است.`);
    }

    let subject: SubjectSlug | undefined;
    let grade: Grade | undefined;
    let packageNumber: number | undefined;
    let textbook: TextbookSourceMetadata | undefined;
    let konkur: KonkurArchiveMetadata | undefined;

    if (kind === "practice") {
      const pkgMatch = packageId.match(/^(.+)-(10|11|12)-pkg-(\d+)$/);
      if (!isNonEmptyString(pkgRaw.subject) || !options.validSubjects.has(pkgRaw.subject)) {
        pushError(errors, `${packageId}: درس بسته نامعتبر است.`);
      } else if (pkgMatch && pkgRaw.subject !== pkgMatch[1]) {
        pushError(errors, `${packageId}: درس بسته با شناسه بسته همخوانی ندارد.`);
      } else {
        subject = pkgRaw.subject as SubjectSlug;
      }

      const g = Number(pkgRaw.grade);
      if (!Number.isInteger(g) || !options.validGrades.has(g)) {
        pushError(errors, `${packageId}: پایه بسته نامعتبر است.`);
      } else if (pkgMatch && g !== Number(pkgMatch[2])) {
        pushError(errors, `${packageId}: پایه بسته با شناسه بسته همخوانی ندارد.`);
      } else {
        grade = g as Grade;
      }

      if (pkgRaw.packageNumber !== undefined) {
        const pn = Number(pkgRaw.packageNumber);
        if (!Number.isInteger(pn) || pn <= 0) {
          pushError(errors, `${packageId}: شماره بسته (packageNumber) نامعتبر است.`);
        } else if (pkgMatch && pn !== Number(pkgMatch[3])) {
          pushError(errors, `${packageId}: شماره بسته با شناسه بسته همخوانی ندارد.`);
        } else {
          packageNumber = pn;
        }
      }

      if (pkgRaw.textbook !== undefined) {
        if (
          !isPlainObject(pkgRaw.textbook) ||
          !isNonEmptyString(pkgRaw.textbook.categoryId) ||
          !isNonEmptyString(pkgRaw.textbook.titleFa) ||
          !isNonEmptyString(pkgRaw.textbook.textbookTitle) ||
          !isNonEmptyString(pkgRaw.textbook.textbookCode) ||
          !isNonEmptyString(pkgRaw.textbook.textbookUrl)
        ) {
          pushError(errors, `${packageId}: اطلاعات منبع کتاب درسی (textbook) ناقص است.`);
        } else {
          textbook = {
            categoryId: pkgRaw.textbook.categoryId.trim(),
            titleFa: pkgRaw.textbook.titleFa.trim(),
            textbookTitle: pkgRaw.textbook.textbookTitle.trim(),
            textbookCode: pkgRaw.textbook.textbookCode.trim(),
            textbookUrl: pkgRaw.textbook.textbookUrl.trim(),
          };
        }
      }
    } else if (kind === "konkur" && pkgRaw.konkur !== undefined) {
      if (
        !isPlainObject(pkgRaw.konkur) ||
        !isNonEmptyString(pkgRaw.konkur.examId) ||
        !Number.isInteger(Number(pkgRaw.konkur.year)) ||
        !isNonEmptyString(pkgRaw.konkur.title) ||
        typeof pkgRaw.konkur.sessionCode !== "string" ||
        !VALID_KONKUR_SESSIONS.has(pkgRaw.konkur.sessionCode) ||
        !isNonEmptyString(pkgRaw.konkur.sessionLabel) ||
        !isNonEmptyString(pkgRaw.konkur.sourceUrl)
      ) {
        pushError(errors, `${packageId}: اطلاعات آزمون سراسری (konkur) ناقص است.`);
      } else {
        konkur = {
          examId: pkgRaw.konkur.examId.trim(),
          year: Number(pkgRaw.konkur.year),
          title: pkgRaw.konkur.title.trim(),
          sessionCode: pkgRaw.konkur.sessionCode as "single" | "s1" | "s2",
          sessionLabel: pkgRaw.konkur.sessionLabel.trim(),
          sourceUrl: pkgRaw.konkur.sourceUrl.trim(),
        };
      }
    }

    if (!Array.isArray(pkgRaw.questions)) {
      pushError(errors, `${packageId}: فیلد questions باید آرایه باشد.`);
      continue;
    }

    const seenInPackage = new Set<string>();
    const validatedQuestions: Question[] = [];

    for (let qIdx = 0; qIdx < pkgRaw.questions.length; qIdx++) {
      const q = validateQuestionItem(
        pkgRaw.questions[qIdx],
        `${packageId}[${qIdx}]`,
        options,
        errors
      );
      if (!q) continue;

      if (seenInPackage.has(q.id)) {
        pushError(errors, `${packageId}: شناسه سؤال تکراری درون بسته: ${q.id}`);
        continue;
      }
      seenInPackage.add(q.id);

      if (q.type === "original") {
        if (seenOriginalQuestionIds.has(q.id)) {
          pushError(errors, `${packageId}: شناسه تکراری سؤال تألیفی در کل بانک: ${q.id}`);
          continue;
        }
        seenOriginalQuestionIds.add(q.id);
      }

      validatedQuestions.push(q);
      totalQuestionCount++;
    }

    validatedPackages.push({
      packageId,
      kind: kind ?? "practice",
      title,
      ...(subject !== undefined ? { subject } : {}),
      ...(grade !== undefined ? { grade } : {}),
      ...(packageNumber !== undefined ? { packageNumber } : {}),
      ...(textbook ? { textbook } : {}),
      ...(konkur ? { konkur } : {}),
      questions: validatedQuestions,
    });
  }

  if (options.requireAllRegisteredPackages !== false) {
    for (const regId of options.registeredPackageIds) {
      if (!seenPackages.has(regId)) {
        pushError(errors, `بسته ثبت‌شده «${regId}» در آرشیو وجود ندارد (آرشیو ناقص است).`);
      }
    }
  }

  if (isPlainObject(raw.summary)) {
    if (
      typeof raw.summary.packageCount === "number" &&
      raw.summary.packageCount !== raw.packages.length
    ) {
      pushError(
        errors,
        `تعداد بسته‌ها با خلاصه آرشیو (${raw.summary.packageCount} در برابر ${raw.packages.length}) همخوانی ندارد.`
      );
    }
    if (
      typeof raw.summary.questionCount === "number" &&
      raw.summary.questionCount !== totalQuestionCount &&
      errors.length === 0
    ) {
      pushError(
        errors,
        `تعداد سوالات با خلاصه آرشیو (${raw.summary.questionCount} در برابر ${totalQuestionCount}) همخوانی ندارد.`
      );
    }
  }

  if (errors.length > 0) {
    return {
      ok: false,
      error: `اعتبارسنجی آرشیو با ${errors.length} خطا ناموفق بود.`,
      errors,
    };
  }

  return {
    ok: true,
    archive: buildQuestionBankArchive(validatedPackages, String(raw.exportedAt)),
  };
}

export function parseAndValidateGzipArchive(
  compressedBuffer: Uint8Array,
  options: ArchiveValidationOptions
): ArchiveValidationResult {
  if (!compressedBuffer || compressedBuffer.byteLength === 0) {
    return {
      ok: false,
      error: "فایل ارسالی خالی است.",
      errors: ["فایل ارسالی خالی است."],
    };
  }

  if (compressedBuffer.byteLength > MAX_COMPRESSED_ARCHIVE_BYTES) {
    return {
      ok: false,
      error: "حجم فایل فشرده بیش از حد مجاز (۲۵ مگابایت) است.",
      errors: ["حجم فایل فشرده بیش از حد مجاز است."],
    };
  }

  if (!isGzipBuffer(compressedBuffer)) {
    return {
      ok: false,
      error: "فرمت فایل نامعتبر است. لطفاً یک فایل فشرده استاندارد (.json.gz) ارسال کنید.",
      errors: ["فایل دارای امضای استاندارد gzip نیست."],
    };
  }

  let decompressed: Buffer;
  try {
    decompressed = zlib.gunzipSync(compressedBuffer, {
      maxOutputLength: MAX_DECOMPRESSED_ARCHIVE_BYTES,
    });
  } catch {
    return {
      ok: false,
      error: "فایل فشرده خراب است یا حجم بازشده آن بیش از حد مجاز است.",
      errors: ["خطا در بازگشایی جریان gzip."],
    };
  }

  let decodedJson: string;
  try {
    decodedJson = UTF8_FATAL_DECODER.decode(decompressed);
  } catch {
    return {
      ok: false,
      error: "محتوای بازشده آرشیو دارای بایت‌های نامعتبر UTF-8 است.",
      errors: ["کدگذاری UTF-8 آرشیو نامعتبر است."],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodedJson);
  } catch {
    return {
      ok: false,
      error: "محتوای داخل آرشیو یک JSON معتبر UTF-8 نیست.",
      errors: ["خطا در تجزیه JSON پس از بازگشایی آرشیو."],
    };
  }

  return validateQuestionBankArchive(parsed, options);
}

export function computeOverrideDiff(
  baseByPackage: ReadonlyMap<string, readonly Question[]>,
  archive: QuestionBankArchive
): {
  records: QuestionRecordDiff[];
  upserts: number;
  deletes: number;
} {
  const records: QuestionRecordDiff[] = [];
  let upserts = 0;
  let deletes = 0;

  for (const pkg of archive.packages) {
    const baseQuestions = baseByPackage.get(pkg.packageId) ?? [];
    const baseById = new Map<string, Question>();
    for (const bq of baseQuestions) {
      baseById.set(bq.id, bq);
    }

    const importedIds = new Set<string>();
    for (const q of pkg.questions) {
      importedIds.add(q.id);
      const baseQ = baseById.get(q.id);
      if (!baseQ || !areQuestionsLogicallyEqual(q, baseQ)) {
        records.push({
          packageId: pkg.packageId,
          id: q.id,
          action: "upsert",
          question: canonicalizeQuestion(q),
        });
        upserts++;
      }
    }

    for (const baseQ of baseQuestions) {
      if (!importedIds.has(baseQ.id)) {
        records.push({
          packageId: pkg.packageId,
          id: baseQ.id,
          action: "delete",
        });
        deletes++;
      }
    }
  }

  records.sort((a, b) => {
    const pkgCmp = a.packageId.localeCompare(b.packageId);
    if (pkgCmp !== 0) return pkgCmp;
    return a.id.localeCompare(b.id);
  });

  return { records, upserts, deletes };
}
