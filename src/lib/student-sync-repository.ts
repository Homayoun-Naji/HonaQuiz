import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import type { CompletedPackageResult, QuizMode } from "@/types/quiz";
import type { StudentSyncSummary } from "@/types/student";
import { getRegisteredPackageIds } from "../data/registry.ts";
import { ensureSchema, withDbWriteLock } from "./db.ts";
import {
  resolvePackageProgressConflict,
  validateAndNormalizeSyncPayload,
  type StoredProgressComparison,
} from "./student-sync.ts";

let cachedAllowedPackageIds: ReadonlySet<string> | null = null;

export function getCanonicalPackageIdSet(): ReadonlySet<string> {
  if (!cachedAllowedPackageIds) {
    cachedAllowedPackageIds = new Set(getRegisteredPackageIds());
  }
  return cachedAllowedPackageIds;
}

function parseStoredPracticeAnswers(
  mode: QuizMode,
  rawJson: unknown
): Record<string, number> | undefined {
  // Never restore or emit per-question answers for Exam Mode.
  if (mode !== "practice" || typeof rawJson !== "string" || !rawJson) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return undefined;
    }
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return undefined;
  }
}

function rowToCompletedPackageResult(
  row: Record<string, unknown>
): CompletedPackageResult | null {
  if (Number(row.is_reset) === 1) {
    return null;
  }

  const mode: QuizMode = row.mode === "exam" ? "exam" : "practice";
  const completedAt = String(row.completed_at);
  const resetAt = row.reset_at ? String(row.reset_at) : null;

  if (resetAt) {
    const resetMs = Date.parse(resetAt);
    const completedMs = Date.parse(completedAt);
    if (Number.isFinite(resetMs) && (!Number.isFinite(completedMs) || completedMs <= resetMs)) {
      return null;
    }
  }

  const answers = parseStoredPracticeAnswers(mode, row.practice_answers_json);

  return {
    packageId: String(row.package_id),
    attemptId: String(row.latest_attempt_id),
    mode,
    correctCount: Number(row.correct_count),
    incorrectCount: Number(row.incorrect_count),
    unansweredCount: Number(row.unanswered_count),
    percentage: Number(row.percentage),
    ...(row.weighted_percentage !== null && row.weighted_percentage !== undefined
      ? { weightedPercentage: Number(row.weighted_percentage) }
      : {}),
    completedAt,
    ...(row.duration_seconds !== null && row.duration_seconds !== undefined
      ? { durationSeconds: Number(row.duration_seconds) }
      : {}),
    ...(row.elapsed_seconds !== null && row.elapsed_seconds !== undefined
      ? { elapsedSeconds: Number(row.elapsed_seconds) }
      : {}),
    ...(mode === "exam" && row.timed_out !== null && row.timed_out !== undefined
      ? { timedOut: Number(row.timed_out) === 1 }
      : {}),
    ...(answers ? { answers } : {}),
  };
}

export async function getStudentProgressMap(
  userId: string,
  getDb: () => Promise<Client> = ensureSchema
): Promise<Record<string, CompletedPackageResult>> {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT package_id, latest_attempt_id, mode, correct_count, incorrect_count,
                 unanswered_count, percentage, weighted_percentage, completed_at,
                 duration_seconds, elapsed_seconds, timed_out, practice_answers_json,
                 reset_at, is_reset
          FROM student_package_progress
          WHERE user_id = ? AND is_reset = 0`,
    args: [userId],
  });

  const map: Record<string, CompletedPackageResult> = {};
  for (const rawRow of res.rows) {
    const result = rowToCompletedPackageResult(rawRow as Record<string, unknown>);
    if (result) {
      map[result.packageId] = result;
    }
  }
  return map;
}

export interface SyncRepositoryOptions {
  allowedPackageIds?: ReadonlySet<string>;
}

export async function syncStudentProgress(
  userId: string,
  rawPayload: unknown,
  getDb: () => Promise<Client> = ensureSchema,
  options?: SyncRepositoryOptions
): Promise<
  | {
      ok: true;
      resultsMap: Record<string, CompletedPackageResult>;
      summary: StudentSyncSummary;
      syncedAt: string;
    }
  | { ok: false; status: 400 | 401 | 403; error: string }
> {
  const allowedPackageIds = options?.allowedPackageIds ?? getCanonicalPackageIdSet();
  const validated = validateAndNormalizeSyncPayload(rawPayload, {
    allowedPackageIds,
  });
  if (!validated.ok) {
    return { ok: false, status: 400, error: validated.error };
  }

  const db = await getDb();
  const now = new Date().toISOString();

  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");

    const summary: StudentSyncSummary = {
      insertedAttempts: 0,
      deduplicatedAttempts: 0,
      updatedPackages: 0,
      keptRemotePackages: 0,
      ignoredStaleResets: 0,
    };

    try {
      const userCheck = await tx.execute({
        sql: `SELECT a.id, p.user_id AS profile_user_id
              FROM student_accounts a
              LEFT JOIN student_profiles p ON p.user_id = a.id
              WHERE a.id = ?
              LIMIT 1`,
        args: [userId],
      });
      if (userCheck.rows.length === 0) {
        await tx.rollback();
        return { ok: false, status: 401, error: "حساب کاربری معتبر یافت نشد." };
      }

      if (!userCheck.rows[0].profile_user_id) {
        await tx.rollback();
        return {
          ok: false,
          status: 403,
          error: "برای همگام‌سازی و انتقال پیشرفت، ابتدا باید پروفایل دانش‌آموزی خود را تکمیل کنید.",
        };
      }

      if (validated.data.visitorToken) {
        const tokenHash = crypto
          .createHash("sha256")
          .update(validated.data.visitorToken)
          .digest("hex");
        await tx.execute({
          sql: `INSERT OR IGNORE INTO student_visitor_links (user_id, visitor_token_hash, migrated_at)
                VALUES (?, ?, ?)`,
          args: [userId, tokenHash, now],
        });
      }

      const existingRowsRes = await tx.execute({
        sql: `SELECT package_id, latest_attempt_id, mode, percentage, completed_at,
                     practice_answers_json, reset_at, is_reset
              FROM student_package_progress
              WHERE user_id = ?`,
        args: [userId],
      });

      const existingComparisonMap = new Map<string, StoredProgressComparison>();
      for (const r of existingRowsRes.rows) {
        const row = r as Record<string, unknown>;
        const mode: QuizMode = row.mode === "exam" ? "exam" : "practice";
        const hasPracticeAnswers =
          mode === "practice" &&
          typeof row.practice_answers_json === "string" &&
          row.practice_answers_json.length > 2;

        existingComparisonMap.set(String(row.package_id), {
          attemptId: String(row.latest_attempt_id),
          mode,
          completedAt: String(row.completed_at),
          percentage: Number(row.percentage),
          hasPracticeAnswers,
          resetAt: row.reset_at ? String(row.reset_at) : null,
        });
      }

      for (const item of validated.data.results) {
        const practiceAnswersJson =
          item.mode === "practice" && item.answers ? JSON.stringify(item.answers) : null;
        const timedOutInt =
          item.mode === "exam" && item.timedOut !== undefined
            ? item.timedOut
              ? 1
              : 0
            : null;

        const attemptInsert = await tx.execute({
          sql: `INSERT INTO student_completed_attempts (
                  user_id, attempt_id, package_id, mode, correct_count, incorrect_count,
                  unanswered_count, percentage, weighted_percentage, completed_at,
                  duration_seconds, elapsed_seconds, timed_out, practice_answers_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, attempt_id) DO NOTHING`,
          args: [
            userId,
            item.attemptId,
            item.packageId,
            item.mode,
            item.correctCount,
            item.incorrectCount,
            item.unansweredCount,
            item.percentage,
            item.weightedPercentage ?? null,
            item.completedAt,
            item.durationSeconds ?? null,
            item.elapsedSeconds ?? null,
            timedOutInt,
            practiceAnswersJson,
            now,
          ],
        });

        if (attemptInsert.rowsAffected > 0) {
          summary.insertedAttempts += 1;
        } else {
          summary.deduplicatedAttempts += 1;
        }

        const existingPkg = existingComparisonMap.get(item.packageId) ?? null;
        const decision = resolvePackageProgressConflict(item, existingPkg);

        if (decision === "accept_incoming") {
          await tx.execute({
            sql: `INSERT INTO student_package_progress (
                    user_id, package_id, latest_attempt_id, mode, correct_count,
                    incorrect_count, unanswered_count, percentage, weighted_percentage,
                    completed_at, duration_seconds, elapsed_seconds, timed_out,
                    practice_answers_json, reset_at, is_reset, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)
                  ON CONFLICT(user_id, package_id) DO UPDATE SET
                    latest_attempt_id = excluded.latest_attempt_id,
                    mode = excluded.mode,
                    correct_count = excluded.correct_count,
                    incorrect_count = excluded.incorrect_count,
                    unanswered_count = excluded.unanswered_count,
                    percentage = excluded.percentage,
                    weighted_percentage = excluded.weighted_percentage,
                    completed_at = excluded.completed_at,
                    duration_seconds = excluded.duration_seconds,
                    elapsed_seconds = excluded.elapsed_seconds,
                    timed_out = excluded.timed_out,
                    practice_answers_json = excluded.practice_answers_json,
                    reset_at = NULL,
                    is_reset = 0,
                    updated_at = excluded.updated_at`,
            args: [
              userId,
              item.packageId,
              item.attemptId,
              item.mode,
              item.correctCount,
              item.incorrectCount,
              item.unansweredCount,
              item.percentage,
              item.weightedPercentage ?? null,
              item.completedAt,
              item.durationSeconds ?? null,
              item.elapsedSeconds ?? null,
              timedOutInt,
              practiceAnswersJson,
              now,
            ],
          });

          existingComparisonMap.set(item.packageId, {
            attemptId: item.attemptId,
            mode: item.mode,
            completedAt: item.completedAt,
            percentage: item.percentage,
            hasPracticeAnswers: Boolean(practiceAnswersJson && practiceAnswersJson.length > 2),
            resetAt: null,
          });
          summary.updatedPackages += 1;
        } else if (decision === "ignore_stale_reset") {
          summary.ignoredStaleResets += 1;
        } else {
          summary.keptRemotePackages += 1;
        }
      }

      const finalRowsRes = await tx.execute({
        sql: `SELECT package_id, latest_attempt_id, mode, correct_count, incorrect_count,
                     unanswered_count, percentage, weighted_percentage, completed_at,
                     duration_seconds, elapsed_seconds, timed_out, practice_answers_json,
                     reset_at, is_reset
              FROM student_package_progress
              WHERE user_id = ? AND is_reset = 0`,
        args: [userId],
      });

      await tx.commit();

      const resultsMap: Record<string, CompletedPackageResult> = {};
      for (const r of finalRowsRes.rows) {
        const result = rowToCompletedPackageResult(r as Record<string, unknown>);
        if (result) {
          resultsMap[result.packageId] = result;
        }
      }

      return {
        ok: true,
        resultsMap,
        summary,
        syncedAt: now,
      };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}

export async function resetStudentPackageProgress(
  userId: string,
  packageId: string,
  resetAtIso = new Date().toISOString(),
  getDb: () => Promise<Client> = ensureSchema,
  options?: SyncRepositoryOptions
): Promise<
  | { ok: true; resetAt: string }
  | { ok: false; status: 400 | 401 | 403; error: string }
> {
  const cleanPkg = typeof packageId === "string" ? packageId.trim() : "";
  if (!/^[a-zA-Z0-9_-]{2,128}$/.test(cleanPkg)) {
    return { ok: false, status: 400, error: "شناسه بسته آموزشی معتبر نیست." };
  }

  const allowedPackageIds = options?.allowedPackageIds ?? getCanonicalPackageIdSet();
  if (!allowedPackageIds.has(cleanPkg)) {
    return {
      ok: false,
      status: 400,
      error: "بسته آموزشی انتخاب‌شده در بانک سؤالات وجود ندارد.",
    };
  }

  const parsedMs = Date.parse(resetAtIso);
  const safeResetAt = Number.isFinite(parsedMs)
    ? new Date(parsedMs).toISOString()
    : new Date().toISOString();

  const db = await getDb();
  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");

    try {
      const userCheck = await tx.execute({
        sql: `SELECT a.id, p.user_id AS profile_user_id
              FROM student_accounts a
              LEFT JOIN student_profiles p ON p.user_id = a.id
              WHERE a.id = ?
              LIMIT 1`,
        args: [userId],
      });
      if (userCheck.rows.length === 0) {
        await tx.rollback();
        return { ok: false, status: 401, error: "حساب کاربری معتبر یافت نشد." };
      }
      if (!userCheck.rows[0].profile_user_id) {
        await tx.rollback();
        return {
          ok: false,
          status: 403,
          error: "ابتدا باید پروفایل دانش‌آموزی خود را تکمیل کنید.",
        };
      }

      const existingRes = await tx.execute({
        sql: `SELECT completed_at, reset_at
              FROM student_package_progress
              WHERE user_id = ? AND package_id = ?
              LIMIT 1`,
        args: [userId, cleanPkg],
      });

      if (existingRes.rows.length > 0) {
        const row = existingRes.rows[0];
        const existingCompletedMs = Date.parse(String(row.completed_at));
        const nextResetMs = Date.parse(safeResetAt);
        const effectiveResetAt =
          Number.isFinite(existingCompletedMs) && existingCompletedMs >= nextResetMs
            ? new Date(existingCompletedMs + 1).toISOString()
            : safeResetAt;

        await tx.execute({
          sql: `UPDATE student_package_progress
                SET reset_at = ?, is_reset = 1, practice_answers_json = NULL, updated_at = ?
                WHERE user_id = ? AND package_id = ?`,
          args: [effectiveResetAt, safeResetAt, userId, cleanPkg],
        });
      } else {
        // Explicit tombstone row (is_reset = 1) so stale offline devices cannot
        // resurrect a cleared package and analytics queries can exclude tombstones.
        await tx.execute({
          sql: `INSERT INTO student_package_progress (
                  user_id, package_id, latest_attempt_id, mode, correct_count,
                  incorrect_count, unanswered_count, percentage, weighted_percentage,
                  completed_at, duration_seconds, elapsed_seconds, timed_out,
                  practice_answers_json, reset_at, is_reset, updated_at
                ) VALUES (?, ?, ?, 'practice', 0, 0, 0, 0, NULL, ?, NULL, NULL, NULL, NULL, ?, 1, ?)`,
          args: [userId, cleanPkg, `reset-${cleanPkg}`, safeResetAt, safeResetAt, safeResetAt],
        });
      }

      await tx.commit();
      return { ok: true, resetAt: safeResetAt };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}
