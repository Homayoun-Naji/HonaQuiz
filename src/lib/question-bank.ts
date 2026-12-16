import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ensureSchema } from "@/lib/db";
import { classifyUnexpectedError } from "@/lib/app-errors";
import { logError, logWarn } from "@/lib/logger";
import {
  resolveKonkurPackageMeta,
  SUBJECTS,
  SUBJECT_GRADE_CATEGORIES,
  toPersianNumber,
} from "@/data/curriculum";
import { getRegisteredPackageIds, loadPackageQuestions } from "@/data/registry";
import {
  buildQuestionBankArchive,
  computeOverrideDiff,
  parseAndValidateGzipArchive,
  serializeArchiveToGzip,
  type ExportedPackageRecord,
  type QuestionBankArchive,
} from "@/lib/question-bank-archive";
import {
  LibsqlQuestionBankRepository,
  type QuestionBankBackupMeta,
  type QuestionBankRepository,
  type QuestionRecordRow,
} from "@/lib/question-bank-repository";
import { validateQuestionPayloadCore } from "@/lib/question-validation";
import type {
  Question,
} from "@/types/quiz";

export interface ManagedQuestion extends Question {
  packageId: string;
  isCustomOrEdited?: boolean;
}

export interface ExportArchiveOutput {
  archive: QuestionBankArchive;
  buffer: Buffer;
  sha256: string;
  uncompressedBytes: number;
  compressedBytes: number;
  filename: string;
}

export type ImportArchiveResult =
  | {
      ok: true;
      importedPackages: number;
      importedQuestions: number;
      overridesApplied: {
        upserts: number;
        deletes: number;
      };
      backup: {
        id: string;
        checksumSha256: string;
        compressedBytes: number;
        packageCount: number;
        questionCount: number;
      };
    }
  | {
      ok: false;
      error: string;
      errors: string[];
      status: 400 | 500 | 503 | 504;
      operationStatus?: "failed" | "rolled_back";
      backupId?: string;
    };

const VALID_SUBJECTS = new Set<string>(SUBJECTS.map((s) => s.slug));
const VALID_GRADES = new Set<number>([10, 11, 12]);

const defaultRepository: QuestionBankRepository = new LibsqlQuestionBankRepository(
  ensureSchema
);

let cachedBaseByPackage: Map<string, Question[]> | null = null;
let cachedBaseQuestions: ManagedQuestion[] | null = null;

async function loadBaseByPackage(): Promise<Map<string, Question[]>> {
  if (cachedBaseByPackage) return cachedBaseByPackage;

  const packageIds = getRegisteredPackageIds();
  const entries = await Promise.all(
    packageIds.map(async (packageId) => {
      const items = await loadPackageQuestions(packageId);
      return [packageId, items ?? []] as const;
    })
  );

  cachedBaseByPackage = new Map(entries);
  return cachedBaseByPackage;
}

export async function loadAllBaseQuestions(): Promise<ManagedQuestion[]> {
  if (cachedBaseQuestions) return cachedBaseQuestions;

  const baseByPackage = await loadBaseByPackage();
  const all: ManagedQuestion[] = [];
  for (const packageId of getRegisteredPackageIds()) {
    const items = baseByPackage.get(packageId) ?? [];
    for (const q of items) {
      all.push({ ...q, packageId });
    }
  }

  cachedBaseQuestions = all;
  return cachedBaseQuestions;
}

export function mergeBaseQuestionsWithRecords(
  base: ManagedQuestion[],
  records: QuestionRecordRow[]
): ManagedQuestion[] {
  return applyRecords(base, records);
}

function applyRecords(
  base: ManagedQuestion[],
  records: QuestionRecordRow[]
): ManagedQuestion[] {
  if (records.length === 0) return base;

  const recordByKey = new Map<string, QuestionRecordRow>();
  for (const r of records) {
    recordByKey.set(`${r.packageId}::${r.id}`, r);
  }

  const result: ManagedQuestion[] = [];
  const seenKeys = new Set<string>();

  for (const q of base) {
    const key = `${q.packageId}::${q.id}`;
    const rec = recordByKey.get(key);
    if (!rec) {
      result.push(q);
      seenKeys.add(key);
      continue;
    }
    if (rec.action === "delete") {
      seenKeys.add(key);
      continue;
    }
    if (rec.action === "upsert" && rec.dataJson) {
      try {
        const parsed = JSON.parse(rec.dataJson) as Question;
        result.push({
          ...parsed,
          packageId: rec.packageId,
          isCustomOrEdited: true,
        });
        seenKeys.add(key);
      } catch (parseErr) {
        logWarn("question-bank", "apply_records_corrupt_override", {
          errorCode: "DB_SCHEMA_ERROR",
          category: "database",
          retryable: false,
          resourceId: `${rec.packageId}::${rec.id}`,
          error: parseErr,
          message: "Corrupted data_json in question_records; falling back to base question.",
        });
        result.push(q);
        seenKeys.add(key);
      }
    }
  }

  // Append newly added questions that weren't in base JSON
  for (const rec of records) {
    const key = `${rec.packageId}::${rec.id}`;
    if (rec.action === "upsert" && rec.dataJson && !seenKeys.has(key)) {
      try {
        const parsed = JSON.parse(rec.dataJson) as Question;
        result.push({
          ...parsed,
          packageId: rec.packageId,
          isCustomOrEdited: true,
        });
      } catch (parseErr) {
        logWarn("question-bank", "apply_records_corrupt_custom", {
          errorCode: "DB_SCHEMA_ERROR",
          category: "database",
          retryable: false,
          resourceId: `${rec.packageId}::${rec.id}`,
          error: parseErr,
          message: "Corrupted custom question data_json in question_records; skipping record.",
        });
      }
    }
  }

  return result;
}

function stripManagedMetadata(q: ManagedQuestion): Question {
  const { packageId: _pkg, isCustomOrEdited: _edited, ...clean } = q;
  return clean;
}

function buildExportPackageMetadata(
  packageId: string,
  questions: Question[]
): ExportedPackageRecord {
  if (packageId.startsWith("konkur-")) {
    const resolved = resolveKonkurPackageMeta(packageId);
    return {
      packageId,
      kind: "konkur",
      title: resolved ? resolved.pageTitle : packageId,
      ...(resolved
        ? {
            konkur: {
              examId: resolved.exam.id,
              year: resolved.exam.year,
              title: resolved.exam.title,
              sessionCode: resolved.session.sessionCode,
              sessionLabel: resolved.session.label,
              sourceUrl: resolved.exam.sourceUrl,
            },
          }
        : {}),
      questions,
    };
  }

  const match = packageId.match(/^(.+)-pkg-(\d+)$/);
  const categoryId = match ? match[1] : "";
  const packageNumber = match ? Number(match[2]) : undefined;
  const category = SUBJECT_GRADE_CATEGORIES.find((c) => c.id === categoryId);

  return {
    packageId,
    kind: "practice",
    title:
      packageNumber !== undefined
        ? `آزمون شماره ${toPersianNumber(packageNumber)}`
        : packageId,
    ...(category
      ? {
          subject: category.subject,
          grade: category.grade,
          ...(packageNumber !== undefined ? { packageNumber } : {}),
          textbook: {
            categoryId: category.id,
            titleFa: category.titleFa,
            textbookTitle: category.textbookTitle,
            textbookCode: category.textbookCode,
            textbookUrl: category.textbookUrl,
          },
        }
      : {}),
    questions,
  };
}

export async function getPackageQuestionsWithOverrides(
  packageId: string,
  repository: QuestionBankRepository = defaultRepository
): Promise<Question[] | null> {
  const base = await loadPackageQuestions(packageId);
  if (!base) return null;

  const records = await repository.loadQuestionRecords(packageId);
  const merged = applyRecords(
    base.map((q) => ({ ...q, packageId })),
    records
  );

  return merged.map(stripManagedMetadata);
}

export async function getAllQuestionsWithOverrides(
  repository: QuestionBankRepository = defaultRepository
): Promise<ManagedQuestion[]> {
  const [base, records] = await Promise.all([
    loadAllBaseQuestions(),
    repository.loadQuestionRecords(),
  ]);
  return applyRecords(base, records);
}

export async function getQuestionById(
  questionId: string,
  packageId?: string,
  repository: QuestionBankRepository = defaultRepository
): Promise<ManagedQuestion | null> {
  if (packageId) {
    const pkgQuestions = await getPackageQuestionsWithOverrides(packageId, repository);
    if (!pkgQuestions) return null;
    const found = pkgQuestions.find((q) => q.id === questionId);
    return found ? { ...found, packageId } : null;
  }
  const all = await getAllQuestionsWithOverrides(repository);
  return all.find((q) => q.id === questionId) ?? null;
}

export async function upsertQuestionRecord(
  packageId: string,
  question: Question,
  repository: QuestionBankRepository = defaultRepository
): Promise<void> {
  await repository.upsertQuestionRecord(packageId, question);
}

export async function deleteQuestionRecord(
  id: string,
  packageId: string,
  repository: QuestionBankRepository = defaultRepository
): Promise<void> {
  await repository.deleteQuestionRecord(id, packageId);
}

export async function exportQuestionBankArchive(
  repository: QuestionBankRepository = defaultRepository
): Promise<ExportArchiveOutput> {
  const [baseByPackage, allRecords] = await Promise.all([
    loadBaseByPackage(),
    repository.loadQuestionRecords(),
  ]);

  const recordsByPkg = new Map<string, QuestionRecordRow[]>();
  for (const rec of allRecords) {
    const list = recordsByPkg.get(rec.packageId);
    if (list) {
      list.push(rec);
    } else {
      recordsByPkg.set(rec.packageId, [rec]);
    }
  }

  const exportedPackages: ExportedPackageRecord[] = [];
  for (const packageId of getRegisteredPackageIds()) {
    const base = baseByPackage.get(packageId) ?? [];
    const pkgRecords = recordsByPkg.get(packageId) ?? [];
    const merged = applyRecords(
      base.map((q) => ({ ...q, packageId })),
      pkgRecords
    ).map(stripManagedMetadata);

    exportedPackages.push(buildExportPackageMetadata(packageId, merged));
  }

  const archive = buildQuestionBankArchive(exportedPackages);
  const serialized = serializeArchiveToGzip(archive);
  const dateStamp = archive.exportedAt.slice(0, 10);

  return {
    archive,
    ...serialized,
    filename: `honaquiz-question-bank-${dateStamp}.json.gz`,
  };
}

export async function createAndVerifyPreImportBackup(
  repository: QuestionBankRepository = defaultRepository,
  options?: { diskBackupDir?: string; publicDir?: string; reason?: string }
): Promise<{
  id: string;
  checksumSha256: string;
  compressedBytes: number;
  packageCount: number;
  questionCount: number;
}> {
  const exported = await exportQuestionBankArchive(repository);
  const id = `backup-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const createdAt = new Date().toISOString();

  await repository.saveBackup({
    id,
    createdAt,
    reason: options?.reason ?? "pre-import",
    packageCount: exported.archive.summary.packageCount,
    questionCount: exported.archive.summary.questionCount,
    checksumSha256: exported.sha256,
    compressedBytes: exported.compressedBytes,
    archiveGz: exported.buffer,
  });

  // Verify the persisted backup can be read, checksum-verified, decompressed, and validated
  const stored = await repository.getBackupById(id);
  if (!stored) {
    throw new Error("پشتیبان پیش از درون‌ریزی در پایگاه داده ذخیره نشد.");
  }

  const actualSha = crypto
    .createHash("sha256")
    .update(stored.archiveGz)
    .digest("hex");
  if (actualSha !== exported.sha256) {
    throw new Error("بررسی یکپارچگی (SHA-256) فایل پشتیبان ناموفق بود.");
  }

  const verified = parseAndValidateGzipArchive(stored.archiveGz, {
    registeredPackageIds: getRegisteredPackageIds(),
    validSubjects: VALID_SUBJECTS,
    validGrades: VALID_GRADES,
    publicDir: options?.publicDir,
    requireAllRegisteredPackages: true,
  });

  if (!verified.ok) {
    throw new Error(`بازیابی آزمایشی فایل پشتیبان ناموفق بود: ${verified.error}`);
  }

  if (
    verified.archive.summary.packageCount !== exported.archive.summary.packageCount ||
    verified.archive.summary.questionCount !== exported.archive.summary.questionCount
  ) {
    throw new Error("تعداد بسته‌ها یا سوالات در فایل پشتیبان همخوانی ندارد.");
  }

  // Best-effort local disk mirror when running on a writable filesystem
  const diskDir = options?.diskBackupDir;
  if (diskDir) {
    try {
      fs.mkdirSync(diskDir, { recursive: true });
      fs.writeFileSync(path.join(diskDir, `${id}.json.gz`), exported.buffer);
      fs.writeFileSync(
        path.join(diskDir, `${id}.manifest.json`),
        JSON.stringify(
          {
            id,
            createdAt,
            reason: options?.reason ?? "pre-import",
            checksumSha256: exported.sha256,
            compressedBytes: exported.compressedBytes,
            summary: exported.archive.summary,
          },
          null,
          2
        )
      );
    } catch {
      // Ignore read-only filesystem errors (e.g. serverless production)
    }
  }

  return {
    id,
    checksumSha256: exported.sha256,
    compressedBytes: exported.compressedBytes,
    packageCount: exported.archive.summary.packageCount,
    questionCount: exported.archive.summary.questionCount,
  };
}

export async function importQuestionBankArchive(
  compressedBuffer: Uint8Array,
  options?: {
    repository?: QuestionBankRepository;
    publicDir?: string;
    diskBackupDir?: string;
  }
): Promise<ImportArchiveResult> {
  const repository = options?.repository ?? defaultRepository;
  const publicDir = options?.publicDir ?? path.join(process.cwd(), "public");
  const diskBackupDir =
    options?.diskBackupDir ?? path.join(process.cwd(), "backups", "pre-import");

  const validation = parseAndValidateGzipArchive(compressedBuffer, {
    registeredPackageIds: getRegisteredPackageIds(),
    validSubjects: VALID_SUBJECTS,
    validGrades: VALID_GRADES,
    publicDir,
    requireAllRegisteredPackages: true,
  });

  if (!validation.ok) {
    return {
      ok: false,
      error: validation.error,
      errors: validation.errors,
      status: 400,
    };
  }

  let createdBackupId: string | undefined;
  try {
    const baseByPackage = await loadBaseByPackage();
    const diff = computeOverrideDiff(baseByPackage, validation.archive);

    const backup = await createAndVerifyPreImportBackup(repository, {
      diskBackupDir,
      publicDir,
      reason: "pre-import",
    });
    createdBackupId = backup.id;

    const applied = await repository.replaceAllQuestionRecordsAtomic(diff.records);

    return {
      ok: true,
      importedPackages: validation.archive.summary.packageCount,
      importedQuestions: validation.archive.summary.questionCount,
      overridesApplied: applied,
      backup,
    };
  } catch (err) {
    const classified = classifyUnexpectedError(err, {
      fallbackMessage: createdBackupId
        ? "جایگزینی بانک سوالات ناموفق بود و تمام تغییرات پایگاه داده به وضعیت قبلی بازگردانده شد."
        : "ایجاد نسخه پشتیبان پیش از درون‌ریزی ناموفق بود و هیچ تغییری در بانک سوالات اعمال نشد.",
      resourceId: createdBackupId,
      operationStatus: "rolled_back",
    });
    logError("question-bank", "import_archive", {
      errorCode: classified.code,
      category: classified.category,
      retryable: classified.retryable,
      operationStatus: "rolled_back",
      resourceId: createdBackupId,
      error: err,
    });
    const safeStatus: 500 | 503 | 504 =
      classified.status === 503 || classified.status === 504 ? classified.status : 500;
    const safeMsg = createdBackupId
      ? `${classified.userMessage} (پشتیبان تأییدشده: ${createdBackupId})`
      : classified.userMessage;
    return {
      ok: false,
      error: safeMsg,
      errors: [safeMsg],
      status: safeStatus,
      operationStatus: "rolled_back",
      ...(createdBackupId ? { backupId: createdBackupId } : {}),
    };
  }
}

export async function listQuestionBankBackups(
  limit = 20,
  repository: QuestionBankRepository = defaultRepository
): Promise<QuestionBankBackupMeta[]> {
  return repository.listBackups(limit);
}

export function validateQuestionPayload(
  raw: Record<string, unknown>,
  requireId = false
): { ok: true; data: { packageId: string; question: Question } } | { ok: false; error: string } {
  return validateQuestionPayloadCore(raw, getRegisteredPackageIds(), requireId);
}
