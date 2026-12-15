import { createClient, type Client } from "@libsql/client";

let clientInstance: Client | null = null;
let schemaInitialized = false;
let schemaPromise: Promise<void> | null = null;

export function getDbClient(): Client {
  if (!clientInstance) {
    const url = process.env.TURSO_DATABASE_URL || "file:./honaquiz-local.db";
    const authToken = process.env.TURSO_AUTH_TOKEN || undefined;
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
  if (!exists) {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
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

async function runSchemaInit(db: Client): Promise<void> {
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
    `CREATE TABLE IF NOT EXISTS admin_config (
      phone TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      must_change_password INTEGER NOT NULL DEFAULT 1,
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
  ]);

  // Safe migrations for existing databases created before these columns/keys existed
  await ensureColumn(db, "visitor_tokens", "last_activity_at", "TEXT");
  await ensureColumn(db, "visitor_names", "token_hash", "TEXT");
  await ensureColumn(db, "visitor_names", "last_activity_at", "TEXT");
  await migrateQuestionRecordsCompositePk(db);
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
        throw err;
      });
  }

  await schemaPromise;
  return db;
}
