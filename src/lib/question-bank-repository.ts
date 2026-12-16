import type { Client, Transaction } from "@libsql/client";
import type { Question } from "../types/quiz";
import { withDbWriteLock } from "./db.ts";
import type { QuestionRecordDiff } from "./question-bank-archive";

export interface QuestionRecordRow {
  id: string;
  packageId: string;
  action: "upsert" | "delete";
  dataJson: string | null;
  updatedAt: string;
}

export interface QuestionBankBackupMeta {
  id: string;
  createdAt: string;
  reason: string;
  packageCount: number;
  questionCount: number;
  checksumSha256: string;
  compressedBytes: number;
}

export interface QuestionBankBackupData extends QuestionBankBackupMeta {
  archiveGz: Uint8Array;
}

export interface AtomicReplaceOptions {
  /** Optional internal hook used by tests to verify rollback on mid-transaction failures. */
  beforeCommit?: () => Promise<void> | void;
}

/**
 * Database-independent persistence boundary for question overrides and backups.
 * Allows swapping libSQL/Turso for PostgreSQL or another relational store without
 * changing serialization, validation, or question-bank merge logic.
 */
export interface QuestionBankRepository {
  loadQuestionRecords(packageId?: string): Promise<QuestionRecordRow[]>;
  upsertQuestionRecord(packageId: string, question: Question): Promise<void>;
  deleteQuestionRecord(id: string, packageId: string): Promise<void>;
  replaceAllQuestionRecordsAtomic(
    diffs: readonly QuestionRecordDiff[],
    options?: AtomicReplaceOptions
  ): Promise<{ upserts: number; deletes: number }>;
  saveBackup(backup: QuestionBankBackupData): Promise<void>;
  getBackupById(id: string): Promise<QuestionBankBackupData | null>;
  listBackups(limit?: number): Promise<QuestionBankBackupMeta[]>;
}

function toUint8Array(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  return Buffer.from(String(raw ?? ""), "binary");
}

export class LibsqlQuestionBankRepository implements QuestionBankRepository {
  private readonly getDb: () => Promise<Client>;

  constructor(getDb: () => Promise<Client>) {
    this.getDb = getDb;
  }

  async loadQuestionRecords(packageId?: string): Promise<QuestionRecordRow[]> {
    const db = await this.getDb();
    const res = packageId
      ? await db.execute({
          sql: `SELECT id, package_id, action, data_json, updated_at
                FROM question_records
                WHERE package_id = ?
                ORDER BY package_id, id`,
          args: [packageId],
        })
      : await db.execute(
          `SELECT id, package_id, action, data_json, updated_at
           FROM question_records
           ORDER BY package_id, id`
        );

    return res.rows.map((row) => ({
      id: String(row.id),
      packageId: String(row.package_id),
      action: String(row.action) === "delete" ? "delete" : "upsert",
      dataJson: row.data_json ? String(row.data_json) : null,
      updatedAt: String(row.updated_at),
    }));
  }

  async upsertQuestionRecord(packageId: string, question: Question): Promise<void> {
    const db = await this.getDb();
    await withDbWriteLock(db, async () => {
      await db.execute({
        sql: `INSERT INTO question_records (id, package_id, action, data_json, updated_at)
              VALUES (?, ?, 'upsert', ?, ?)
              ON CONFLICT(package_id, id) DO UPDATE SET
                action = 'upsert',
                data_json = excluded.data_json,
                updated_at = excluded.updated_at`,
        args: [
          question.id,
          packageId,
          JSON.stringify(question),
          new Date().toISOString(),
        ],
      });
    });
  }

  async deleteQuestionRecord(id: string, packageId: string): Promise<void> {
    const db = await this.getDb();
    await withDbWriteLock(db, async () => {
      await db.execute({
        sql: `INSERT INTO question_records (id, package_id, action, data_json, updated_at)
              VALUES (?, ?, 'delete', NULL, ?)
              ON CONFLICT(package_id, id) DO UPDATE SET
                action = 'delete',
                data_json = NULL,
                updated_at = excluded.updated_at`,
        args: [id, packageId, new Date().toISOString()],
      });
    });
  }

  async replaceAllQuestionRecordsAtomic(
    diffs: readonly QuestionRecordDiff[],
    options?: AtomicReplaceOptions
  ): Promise<{ upserts: number; deletes: number }> {
    const db = await this.getDb();
    return withDbWriteLock(db, async () => {
      const tx: Transaction = await db.transaction("write");
      const now = new Date().toISOString();
      let upserts = 0;
      let deletes = 0;

      try {
        await tx.execute("DELETE FROM question_records");

        for (const diff of diffs) {
          if (diff.action === "delete") {
            await tx.execute({
              sql: `INSERT INTO question_records (id, package_id, action, data_json, updated_at)
                    VALUES (?, ?, 'delete', NULL, ?)`,
              args: [diff.id, diff.packageId, now],
            });
            deletes++;
          } else {
            if (!diff.question) {
              throw new Error(`Missing question payload for upsert ${diff.packageId}::${diff.id}`);
            }
            await tx.execute({
              sql: `INSERT INTO question_records (id, package_id, action, data_json, updated_at)
                    VALUES (?, ?, 'upsert', ?, ?)`,
              args: [diff.id, diff.packageId, JSON.stringify(diff.question), now],
            });
            upserts++;
          }
        }

        if (options?.beforeCommit) {
          await options.beforeCommit();
        }

        await tx.commit();
        return { upserts, deletes };
      } catch (err) {
        await tx.rollback().catch(() => {});
        throw err;
      }
    });
  }

  async saveBackup(backup: QuestionBankBackupData): Promise<void> {
    const db = await this.getDb();
    await withDbWriteLock(db, async () => {
      await db.execute({
        sql: `INSERT INTO question_bank_backups
              (id, created_at, reason, package_count, question_count, checksum_sha256, compressed_bytes, archive_gz)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          backup.id,
          backup.createdAt,
          backup.reason,
          backup.packageCount,
          backup.questionCount,
          backup.checksumSha256,
          backup.compressedBytes,
          Buffer.from(backup.archiveGz),
        ],
      });
    });
  }

  async getBackupById(id: string): Promise<QuestionBankBackupData | null> {
    const db = await this.getDb();
    const res = await db.execute({
      sql: `SELECT id, created_at, reason, package_count, question_count, checksum_sha256, compressed_bytes, archive_gz
            FROM question_bank_backups
            WHERE id = ?
            LIMIT 1`,
      args: [id],
    });
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      id: String(row.id),
      createdAt: String(row.created_at),
      reason: String(row.reason),
      packageCount: Number(row.package_count),
      questionCount: Number(row.question_count),
      checksumSha256: String(row.checksum_sha256),
      compressedBytes: Number(row.compressed_bytes),
      archiveGz: toUint8Array(row.archive_gz),
    };
  }

  async listBackups(limit = 20): Promise<QuestionBankBackupMeta[]> {
    const db = await this.getDb();
    const res = await db.execute({
      sql: `SELECT id, created_at, reason, package_count, question_count, checksum_sha256, compressed_bytes
            FROM question_bank_backups
            ORDER BY created_at DESC
            LIMIT ?`,
      args: [limit],
    });
    return res.rows.map((row) => ({
      id: String(row.id),
      createdAt: String(row.created_at),
      reason: String(row.reason),
      packageCount: Number(row.package_count),
      questionCount: Number(row.question_count),
      checksumSha256: String(row.checksum_sha256),
      compressedBytes: Number(row.compressed_bytes),
    }));
  }
}
