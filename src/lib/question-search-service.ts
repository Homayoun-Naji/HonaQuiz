import { SUBJECTS } from "@/data/curriculum";
import { ensureSchema } from "@/lib/db";
import {
  loadAllBaseQuestions,
  mergeBaseQuestionsWithRecords,
  type ManagedQuestion,
} from "@/lib/question-bank";
import {
  LibsqlQuestionBankRepository,
  type QuestionBankRepository,
  type QuestionRecordRow,
} from "@/lib/question-bank-repository";
import {
  buildQuestionSearchIndex,
  executeQuestionSearch,
  resolveQuestionAttempt,
  type QuestionAttemptReveal,
  type QuestionSearchFilters,
  type QuestionSearchIndex,
  type QuestionSearchResult,
  type RawPackageQuestionEntry,
} from "@/lib/question-search";

export interface PublicSearchResponsePayload extends QuestionSearchResult {
  degraded: boolean;
}

const VALID_SUBJECTS = new Set<string>(SUBJECTS.map((s) => s.slug));
const VALID_GRADES = new Set<number>([10, 11, 12]);

const defaultRepository: QuestionBankRepository = new LibsqlQuestionBankRepository(
  ensureSchema
);

let cachedBaseIndex: QuestionSearchIndex | null = null;
let baseIndexPromise: Promise<QuestionSearchIndex> | null = null;
let cachedMergedIndex: { signature: string; index: QuestionSearchIndex } | null =
  null;

function toSearchEntries(
  questions: readonly ManagedQuestion[]
): RawPackageQuestionEntry[] {
  return questions.map((q) => ({
    packageId: q.packageId,
    isCustomOrEdited: q.isCustomOrEdited,
    question: q,
  }));
}

function isStructurallyValidOverrideJson(dataJson: string): boolean {
  try {
    const parsed = JSON.parse(dataJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return false;
    if (typeof parsed.id !== "string" || !parsed.id.trim()) return false;
    if (typeof parsed.subject !== "string" || !VALID_SUBJECTS.has(parsed.subject)) {
      return false;
    }
    if (!VALID_GRADES.has(Number(parsed.grade))) return false;
    if (parsed.type !== "original" && parsed.type !== "official") return false;
    if (typeof parsed.text !== "string" || !parsed.text.trim()) return false;
    if (!Array.isArray(parsed.options) || parsed.options.length !== 4) {
      return false;
    }
    if (
      parsed.options.some((opt) => typeof opt !== "string" || !opt.trim())
    ) {
      return false;
    }
    if (![0, 1, 2, 3].includes(Number(parsed.correctIndex))) return false;
    if (typeof parsed.explanation !== "string" || !parsed.explanation.trim()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function filterValidOverrideRows(
  records: readonly QuestionRecordRow[]
): QuestionRecordRow[] {
  return records.filter((rec) => {
    if (!rec || !rec.id || !rec.packageId) return false;
    if (rec.action === "delete") return true;
    if (rec.action === "upsert" && rec.dataJson) {
      return isStructurallyValidOverrideJson(rec.dataJson);
    }
    return false;
  });
}

function computeRecordsSignature(records: readonly QuestionRecordRow[]): string {
  return records
    .map((r) => `${r.packageId}::${r.id}::${r.action}::${r.updatedAt}`)
    .join("|");
}

async function getBaseSearchIndex(): Promise<QuestionSearchIndex> {
  if (cachedBaseIndex) return cachedBaseIndex;

  if (!baseIndexPromise) {
    baseIndexPromise = loadAllBaseQuestions()
      .then((baseQuestions) => {
        const idx = buildQuestionSearchIndex(toSearchEntries(baseQuestions));
        cachedBaseIndex = idx;
        return idx;
      })
      .catch((err) => {
        baseIndexPromise = null;
        throw err;
      });
  }

  return baseIndexPromise;
}

export async function getEffectivePublicSearchIndex(
  repository: QuestionBankRepository = defaultRepository
): Promise<{ index: QuestionSearchIndex; degraded: boolean }> {
  const [baseQuestions, baseIndex] = await Promise.all([
    loadAllBaseQuestions(),
    getBaseSearchIndex(),
  ]);

  let records: QuestionRecordRow[];
  try {
    records = await repository.loadQuestionRecords();
  } catch (err) {
    console.warn(
      "[question-search] Falling back to static base question bank after repository error:",
      err instanceof Error ? err.message : "unknown error"
    );
    return { index: baseIndex, degraded: true };
  }

  const validRecords = filterValidOverrideRows(records);
  if (validRecords.length === 0) {
    return { index: baseIndex, degraded: false };
  }

  const useGlobalMergedCache = repository === defaultRepository;
  const signature = computeRecordsSignature(validRecords);

  if (
    useGlobalMergedCache &&
    cachedMergedIndex &&
    cachedMergedIndex.signature === signature
  ) {
    return { index: cachedMergedIndex.index, degraded: false };
  }

  const merged = mergeBaseQuestionsWithRecords(baseQuestions, validRecords);
  const mergedIndex = buildQuestionSearchIndex(toSearchEntries(merged));

  if (useGlobalMergedCache) {
    cachedMergedIndex = { signature, index: mergedIndex };
  }

  return { index: mergedIndex, degraded: false };
}

export async function searchPublicQuestionBank(
  filters: QuestionSearchFilters,
  repository: QuestionBankRepository = defaultRepository
): Promise<PublicSearchResponsePayload> {
  const { index, degraded } = await getEffectivePublicSearchIndex(repository);
  const result = executeQuestionSearch(index, filters);
  return {
    ...result,
    degraded,
  };
}

export async function checkPublicQuestionAttempt(
  params: {
    questionId: string;
    selectedIndex: 0 | 1 | 2 | 3;
    packageId?: string;
  },
  repository: QuestionBankRepository = defaultRepository
): Promise<{ reveal: QuestionAttemptReveal | null; degraded: boolean }> {
  const { index, degraded } = await getEffectivePublicSearchIndex(repository);
  const reveal = resolveQuestionAttempt(
    index,
    params.questionId,
    params.selectedIndex,
    params.packageId
  );
  return { reveal, degraded };
}
