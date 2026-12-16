import { AsyncLocalStorage } from "node:async_hooks";
import { createClient, type Client } from "@libsql/client";
import { AppError, classifyDatabaseError } from "./app-errors.ts";
import { logError } from "./logger.ts";

let clientInstance: Client | null = null;
let schemaInitialized = false;
let schemaPromise: Promise<void> | null = null;

const dbWriteQueues = new WeakMap<Client, Promise<void>>();
const activeWriteLockClients = new AsyncLocalStorage<Set<Client>>();

export function isLocalFileLibsqlUrl(url?: string): boolean {
  const trimmed = (url ?? "").trim();
  return trimmed.length === 0 || trimmed.startsWith("file:") || trimmed === ":memory:";
}

/**
 * Serializes write transactions on a given libSQL Client within the current Node.js
 * process so local SQLite connections do not throw SQLITE_BUSY on overlapping
 * BEGIN IMMEDIATE transactions. Uses AsyncLocalStorage to avoid self-deadlocks
 * on nested helper calls. Note: distributed/multi-instance coordination on remote
 * Turso relies on Turso's server-side transaction concurrency.
 */
export async function withDbWriteLock<T>(
  db: Client,
  task: () => Promise<T>
): Promise<T> {
  const activeSet = activeWriteLockClients.getStore();
  if (activeSet?.has(db)) {
    return task();
  }

  const previous = dbWriteQueues.get(db) ?? Promise.resolve();
  let releaseCurrent: () => void = () => {};
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = previous.then(() => current);
  dbWriteQueues.set(db, chained);

  await previous;
  const nextSet = new Set(activeSet);
  nextSet.add(db);

  try {
    return await activeWriteLockClients.run(nextSet, task);
  } finally {
    releaseCurrent();
  }
}

export function getDbClient(): Client {
  if (!clientInstance) {
    const url = process.env.TURSO_DATABASE_URL?.trim() || "file:./honaquiz-local.db";
    const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
    if (!isLocalFileLibsqlUrl(url) && !authToken && process.env.NODE_ENV === "production") {
      const configErr = new AppError({
        code: "EXTERNAL_SERVICE_ERROR",
        category: "external_service",
        status: 503,
        userMessage: "پیکربندی اتصال به پایگاه داده روی سرور کامل نیست. لطفاً با مدیر سیستم تماس بگیرید.",
        retryable: false,
        expected: false,
        recommendedAction: "متغیر محیطی TURSO_AUTH_TOKEN را در تنظیمات سرور بررسی کنید.",
      });
      logError("db", "get_db_client_config", {
        errorCode: configErr.code,
        category: configErr.category,
        retryable: false,
        message: "Missing TURSO_AUTH_TOKEN for non-local TURSO_DATABASE_URL in production.",
      });
      throw configErr;
    }
    clientInstance = createClient({ url, authToken });
  }
  return clientInstance;
}

async function ensureColumn(
  db: Client,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  const info = await db.execute(`PRAGMA table_info(${table})`);
  const exists = info.rows.some((row) => String(row.name) === column);
  if (exists) return;

  try {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  } catch (err) {
    // Concurrent Vercel cold starts may race between PRAGMA table_info and ALTER TABLE.
    // Re-check whether the column now exists before propagating any DDL error.
    const message = err instanceof Error ? err.message : "";
    if (/duplicate column name/i.test(message)) {
      const recheck = await db.execute(`PRAGMA table_info(${table})`);
      if (recheck.rows.some((row) => String(row.name) === column)) {
        return;
      }
    }
    throw err;
  }
}

async function migrateQuestionRecordsCompositePk(db: Client): Promise<void> {
  const tableInfo = await db.execute("PRAGMA table_info(question_records)");
  const pkCols = tableInfo.rows.filter((r) => Number(r.pk) > 0);
  // Already has composite primary key (package_id, id)
  if (pkCols.length >= 2) return;

  await db.batch([
    `CREATE TABLE IF NOT EXISTS question_records_new (
      id TEXT NOT NULL,
      package_id TEXT NOT NULL,
      action TEXT NOT NULL,
      data_json TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (package_id, id)
    )`,
    `INSERT OR IGNORE INTO question_records_new (id, package_id, action, data_json, updated_at)
     SELECT id, package_id, action, data_json, updated_at FROM question_records`,
    `DROP TABLE question_records`,
    `ALTER TABLE question_records_new RENAME TO question_records`,
  ]);
}

export interface SchemaInitOptions {
  isLocalFile?: boolean;
}

export async function runSchemaInit(
  db: Client,
  options?: SchemaInitOptions
): Promise<void> {
  const isLocal =
    options?.isLocalFile ?? isLocalFileLibsqlUrl(process.env.TURSO_DATABASE_URL);

  if (isLocal) {
    await db.execute("PRAGMA foreign_keys = ON");
    await db.execute("PRAGMA busy_timeout = 5000");
  }

  await db.batch([
    `CREATE TABLE IF NOT EXISTS counters (
      key TEXT PRIMARY KEY,
      value INTEGER NOT NULL DEFAULT 0
    )`,
    `INSERT OR IGNORE INTO counters (key, value) VALUES ('unique_visitors', 0)`,
    `INSERT OR IGNORE INTO counters (key, value) VALUES ('total_visits', 0)`,
    `CREATE TABLE IF NOT EXISTS visitor_tokens (
      token_hash TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      last_activity_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS visitor_names (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      token_hash TEXT,
      last_activity_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS admin_accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      email_normalized TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN')),
      granted_by_email TEXT,
      password_hash TEXT,
      password_configured_at TEXT,
      password_updated_at TEXT,
      first_google_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS auth_rate_limits (
      bucket_key TEXT PRIMARY KEY,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      window_started_at TEXT NOT NULL,
      locked_until TEXT,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS question_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id TEXT NOT NULL,
      package_id TEXT NOT NULL,
      subject TEXT,
      grade INTEGER,
      category TEXT NOT NULL,
      description TEXT,
      reporter_name TEXT,
      reporter_token_hash TEXT,
      user_id TEXT,
      client_report_id TEXT,
      status TEXT NOT NULL DEFAULT 'new',
      admin_note TEXT,
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS question_records (
      id TEXT NOT NULL,
      package_id TEXT NOT NULL,
      action TEXT NOT NULL,
      data_json TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (package_id, id)
    )`,
    `CREATE TABLE IF NOT EXISTS question_bank_backups (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      reason TEXT NOT NULL,
      package_count INTEGER NOT NULL,
      question_count INTEGER NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      compressed_bytes INTEGER NOT NULL,
      archive_gz BLOB NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS question_image_assets (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      extension TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      data BLOB NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS student_accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      email_normalized TEXT NOT NULL UNIQUE,
      email_verified TEXT,
      google_name TEXT,
      google_given_name TEXT,
      google_family_name TEXT,
      avatar_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS student_oauth_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES student_accounts(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_account_id TEXT NOT NULL,
      type TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (provider, provider_account_id),
      UNIQUE (user_id, provider)
    )`,
    `CREATE TABLE IF NOT EXISTS student_sessions (
      session_token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES student_accounts(id) ON DELETE CASCADE,
      expires TEXT NOT NULL,
      auth_method TEXT NOT NULL DEFAULT 'google',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS student_profiles (
      user_id TEXT PRIMARY KEY REFERENCES student_accounts(id) ON DELETE CASCADE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      gender TEXT NOT NULL CHECK (gender IN ('female', 'male')),
      grade INTEGER CHECK (grade IS NULL OR grade IN (10, 11, 12)),
      birth_year INTEGER CHECK (birth_year IS NULL OR (birth_year >= 1330 AND birth_year <= 1450)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (grade IS NOT NULL OR birth_year IS NOT NULL)
    )`,
    `CREATE TABLE IF NOT EXISTS student_completed_attempts (
      user_id TEXT NOT NULL REFERENCES student_accounts(id) ON DELETE CASCADE,
      attempt_id TEXT NOT NULL,
      package_id TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('practice', 'exam')),
      correct_count INTEGER NOT NULL,
      incorrect_count INTEGER NOT NULL,
      unanswered_count INTEGER NOT NULL,
      percentage REAL NOT NULL,
      weighted_percentage REAL,
      completed_at TEXT NOT NULL,
      duration_seconds INTEGER,
      elapsed_seconds INTEGER,
      timed_out INTEGER,
      practice_answers_json TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, attempt_id),
      CHECK (mode = 'practice' OR practice_answers_json IS NULL)
    )`,
    `CREATE TABLE IF NOT EXISTS student_package_progress (
      user_id TEXT NOT NULL REFERENCES student_accounts(id) ON DELETE CASCADE,
      package_id TEXT NOT NULL,
      latest_attempt_id TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('practice', 'exam')),
      correct_count INTEGER NOT NULL,
      incorrect_count INTEGER NOT NULL,
      unanswered_count INTEGER NOT NULL,
      percentage REAL NOT NULL,
      weighted_percentage REAL,
      completed_at TEXT NOT NULL,
      duration_seconds INTEGER,
      elapsed_seconds INTEGER,
      timed_out INTEGER,
      practice_answers_json TEXT,
      reset_at TEXT,
      is_reset INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, package_id),
      CHECK (mode = 'practice' OR practice_answers_json IS NULL)
    )`,
    `CREATE TABLE IF NOT EXISTS student_visitor_links (
      user_id TEXT NOT NULL REFERENCES student_accounts(id) ON DELETE CASCADE,
      visitor_token_hash TEXT NOT NULL,
      migrated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, visitor_token_hash)
    )`,
  ]);

  // Safe migrations for existing databases created before these columns/keys existed
  await ensureColumn(db, "admin_accounts", "password_hash", "TEXT");
  await ensureColumn(db, "admin_accounts", "password_configured_at", "TEXT");
  await ensureColumn(db, "admin_accounts", "password_updated_at", "TEXT");
  await ensureColumn(db, "admin_accounts", "first_google_login_at", "TEXT");
  await ensureColumn(db, "student_sessions", "auth_method", "TEXT NOT NULL DEFAULT 'google'");
  await ensureColumn(db, "visitor_tokens", "last_activity_at", "TEXT");
  await ensureColumn(db, "visitor_names", "token_hash", "TEXT");
  await ensureColumn(db, "visitor_names", "last_activity_at", "TEXT");
  await ensureColumn(db, "question_reports", "user_id", "TEXT");
  await ensureColumn(db, "question_reports", "client_report_id", "TEXT");
  await ensureColumn(db, "student_package_progress", "is_reset", "INTEGER NOT NULL DEFAULT 0");
  await migrateQuestionRecordsCompositePk(db);

  // Create indexes AFTER additive column migrations so existing DBs gain user_id first
  await db.batch([
    `CREATE INDEX IF NOT EXISTS idx_admin_accounts_role ON admin_accounts(role)`,
    `CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_updated_at ON auth_rate_limits(updated_at)`,
    `CREATE INDEX IF NOT EXISTS idx_student_accounts_last_login ON student_accounts(last_login_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_student_oauth_user_id ON student_oauth_accounts(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_student_sessions_user_id ON student_sessions(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_student_sessions_user_method ON student_sessions(user_id, auth_method)`,
    `CREATE INDEX IF NOT EXISTS idx_student_sessions_expires ON student_sessions(expires)`,
    `CREATE INDEX IF NOT EXISTS idx_student_attempts_user_pkg ON student_completed_attempts(user_id, package_id, completed_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_student_progress_user_updated ON student_package_progress(user_id, updated_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_question_reports_status_id ON question_reports(status, id DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_question_reports_user_dedup ON question_reports(user_id, question_id, category, status)`,
    `CREATE INDEX IF NOT EXISTS idx_question_reports_token_dedup ON question_reports(reporter_token_hash, question_id, category, status)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_question_reports_client_id ON question_reports(client_report_id) WHERE client_report_id IS NOT NULL`,
  ]);
}

export async function ensureSchema(): Promise<Client> {
  const db = getDbClient();
  if (schemaInitialized) return db;

  if (!schemaPromise) {
    schemaPromise = runSchemaInit(db)
      .then(() => {
        schemaInitialized = true;
      })
      .catch((err) => {
        schemaPromise = null;
        const classified = classifyDatabaseError(err, {
          operation: "db.ensure_schema",
          fallbackMessage: "آماده‌سازی پایگاه داده با خطا مواجه شد. لطفاً لحظاتی بعد دوباره تلاش کنید.",
        });
        logError("db", "ensure_schema", {
          errorCode: classified.code,
          category: classified.category,
          retryable: classified.retryable,
          error: err,
        });
        throw classified;
      });
  }

  await schemaPromise;
  return db;
}
