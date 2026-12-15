#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";

const ROOT = process.cwd();
const QUESTIONS_DIR = path.join(ROOT, "src", "data", "questions");
const IMAGES_DIR = path.join(ROOT, "public", "images", "questions");
const BACKUPS_ROOT = path.join(ROOT, "backups");

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function listFilesRecursive(dir, baseDir = dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.endsWith(":Zone.Identifier")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, baseDir));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, full).replace(/\\/g, "/"));
    }
  }
  return results.sort();
}

async function exportDbQuestionData(dbUrl, authToken) {
  const db = createClient({ url: dbUrl, authToken });
  const tablesRes = await db.execute(
    "SELECT name FROM sqlite_master WHERE type='table'"
  );
  const tableNames = new Set(tablesRes.rows.map((r) => String(r.name)));

  const questionRecords = tableNames.has("question_records")
    ? (
        await db.execute(
          "SELECT id, package_id, action, data_json, updated_at FROM question_records ORDER BY package_id, id"
        )
      ).rows.map((r) => ({
        id: String(r.id),
        package_id: String(r.package_id),
        action: String(r.action),
        data_json: r.data_json === null ? null : String(r.data_json),
        updated_at: String(r.updated_at),
      }))
    : [];

  const questionReports = tableNames.has("question_reports")
    ? (
        await db.execute(
          `SELECT id, question_id, package_id, subject, grade, category, description,
                  reporter_name, reporter_token_hash, status, admin_note, created_at, reviewed_at
           FROM question_reports ORDER BY id`
        )
      ).rows.map((r) => ({
        id: Number(r.id),
        question_id: String(r.question_id),
        package_id: String(r.package_id),
        subject: r.subject === null ? null : String(r.subject),
        grade: r.grade === null ? null : Number(r.grade),
        category: String(r.category),
        description: r.description === null ? null : String(r.description),
        reporter_name: r.reporter_name === null ? null : String(r.reporter_name),
        reporter_token_hash:
          r.reporter_token_hash === null ? null : String(r.reporter_token_hash),
        status: String(r.status),
        admin_note: r.admin_note === null ? null : String(r.admin_note),
        created_at: String(r.created_at),
        reviewed_at: r.reviewed_at === null ? null : String(r.reviewed_at),
      }))
    : [];

  return { questionRecords, questionReports };
}

export async function createBackup(options = {}) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir =
    options.outDir || path.join(BACKUPS_ROOT, `question-bank-backup-${timestamp}`);
  const dbUrl =
    options.dbUrl || process.env.TURSO_DATABASE_URL || "file:./honaquiz-local.db";
  const authToken = options.authToken || process.env.TURSO_AUTH_TOKEN || undefined;

  fs.mkdirSync(path.join(backupDir, "questions"), { recursive: true });
  fs.mkdirSync(path.join(backupDir, "images"), { recursive: true });
  fs.mkdirSync(path.join(backupDir, "db"), { recursive: true });

  const questionFiles = fs
    .readdirSync(QUESTIONS_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();

  let totalQuestions = 0;
  let imageReferenceCount = 0;
  const questionChecksums = {};

  for (const file of questionFiles) {
    const src = path.join(QUESTIONS_DIR, file);
    const dst = path.join(backupDir, "questions", file);
    const raw = fs.readFileSync(src);
    fs.writeFileSync(dst, raw);
    questionChecksums[file] = sha256Buffer(raw);

    const parsed = JSON.parse(raw.toString("utf-8"));
    if (Array.isArray(parsed)) {
      totalQuestions += parsed.length;
      for (const q of parsed) {
        if (Array.isArray(q.images)) {
          imageReferenceCount += q.images.length;
        }
      }
    }
  }

  const imageRelPaths = listFilesRecursive(IMAGES_DIR);
  const imageChecksums = {};
  for (const rel of imageRelPaths) {
    const src = path.join(IMAGES_DIR, rel);
    const dst = path.join(backupDir, "images", rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const raw = fs.readFileSync(src);
    fs.writeFileSync(dst, raw);
    imageChecksums[rel] = sha256Buffer(raw);
  }

  const { questionRecords, questionReports } = await exportDbQuestionData(
    dbUrl,
    authToken
  );

  const recordsJson = JSON.stringify(questionRecords, null, 2);
  const reportsJson = JSON.stringify(questionReports, null, 2);
  fs.writeFileSync(path.join(backupDir, "db", "question_records.json"), recordsJson);
  fs.writeFileSync(path.join(backupDir, "db", "question_reports.json"), reportsJson);

  const dbChecksums = {
    "db/question_records.json": sha256Buffer(Buffer.from(recordsJson, "utf-8")),
    "db/question_reports.json": sha256Buffer(Buffer.from(reportsJson, "utf-8")),
  };

  if (dbUrl.startsWith("file:")) {
    const localDbRel = dbUrl.slice("file:".length);
    const localDbPath = path.isAbsolute(localDbRel)
      ? localDbRel
      : path.resolve(ROOT, localDbRel);
    if (fs.existsSync(localDbPath)) {
      const dbBytes = fs.readFileSync(localDbPath);
      fs.writeFileSync(path.join(backupDir, "db", "sqlite-snapshot.db"), dbBytes);
      dbChecksums["db/sqlite-snapshot.db"] = sha256Buffer(dbBytes);
    }
  }

  const manifest = {
    format: "honaquiz-backup",
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    source: {
      questionsDir: "src/data/questions",
      imagesDir: "public/images/questions",
      dbUrl: dbUrl.startsWith("file:") ? dbUrl : "remote-libsql",
    },
    counts: {
      packageCount: questionFiles.length,
      totalQuestions,
      imageFileCount: imageRelPaths.length,
      imageReferenceCount,
      dbQuestionRecordsCount: questionRecords.length,
      dbQuestionReportsCount: questionReports.length,
    },
    checksums: {
      questions: questionChecksums,
      images: imageChecksums,
      db: dbChecksums,
    },
  };

  fs.writeFileSync(
    path.join(backupDir, "manifest.json"),
    JSON.stringify(manifest, null, 2)
  );

  return { backupDir, manifest };
}

export async function verifyBackupRestore(backupDir) {
  const manifestPath = path.join(backupDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json in ${backupDir}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));

  const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-restore-"));
  try {
    const restoredQuestionsDir = path.join(isolatedDir, "questions");
    const restoredImagesDir = path.join(isolatedDir, "images");
    const restoredDbPath = path.join(isolatedDir, "restored.db");
    fs.mkdirSync(restoredQuestionsDir, { recursive: true });
    fs.mkdirSync(restoredImagesDir, { recursive: true });

    let restoredQuestionCount = 0;
    const expectedPackages = Object.entries(manifest.checksums.questions);
    for (const [file, expectedSha] of expectedPackages) {
      const src = path.join(backupDir, "questions", file);
      if (!fs.existsSync(src)) {
        throw new Error(`Missing backed-up question file: ${file}`);
      }
      const actualSha = sha256File(src);
      if (actualSha !== expectedSha) {
        throw new Error(`Checksum mismatch for ${file}`);
      }
      const dst = path.join(restoredQuestionsDir, file);
      fs.copyFileSync(src, dst);
      const parsed = JSON.parse(fs.readFileSync(dst, "utf-8"));
      restoredQuestionCount += parsed.length;
    }

    if (expectedPackages.length !== manifest.counts.packageCount) {
      throw new Error("Restored package count mismatch");
    }
    if (restoredQuestionCount !== manifest.counts.totalQuestions) {
      throw new Error("Restored question count mismatch");
    }

    const expectedImages = Object.entries(manifest.checksums.images);
    for (const [rel, expectedSha] of expectedImages) {
      const src = path.join(backupDir, "images", rel);
      if (!fs.existsSync(src)) {
        throw new Error(`Missing backed-up image: ${rel}`);
      }
      const actualSha = sha256File(src);
      if (actualSha !== expectedSha) {
        throw new Error(`Checksum mismatch for image ${rel}`);
      }
      const dst = path.join(restoredImagesDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }

    // Restore DB tables into an isolated SQLite DB and verify
    const recordsPath = path.join(backupDir, "db", "question_records.json");
    const reportsPath = path.join(backupDir, "db", "question_reports.json");
    if (
      sha256File(recordsPath) !== manifest.checksums.db["db/question_records.json"] ||
      sha256File(reportsPath) !== manifest.checksums.db["db/question_reports.json"]
    ) {
      throw new Error("DB backup JSON checksum mismatch");
    }

    const records = JSON.parse(fs.readFileSync(recordsPath, "utf-8"));
    const reports = JSON.parse(fs.readFileSync(reportsPath, "utf-8"));

    const db = createClient({ url: `file:${restoredDbPath}` });
    await db.batch([
      `CREATE TABLE question_records (
        id TEXT NOT NULL,
        package_id TEXT NOT NULL,
        action TEXT NOT NULL,
        data_json TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (package_id, id)
      )`,
      `CREATE TABLE question_reports (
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
    ]);

    for (const r of records) {
      await db.execute({
        sql: `INSERT INTO question_records (id, package_id, action, data_json, updated_at)
              VALUES (?, ?, ?, ?, ?)`,
        args: [r.id, r.package_id, r.action, r.data_json, r.updated_at],
      });
    }
    for (const rep of reports) {
      await db.execute({
        sql: `INSERT INTO question_reports
              (id, question_id, package_id, subject, grade, category, description, reporter_name, reporter_token_hash, status, admin_note, created_at, reviewed_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          rep.id,
          rep.question_id,
          rep.package_id,
          rep.subject,
          rep.grade,
          rep.category,
          rep.description,
          rep.reporter_name,
          rep.reporter_token_hash,
          rep.status,
          rep.admin_note,
          rep.created_at,
          rep.reviewed_at,
        ],
      });
    }

    const recCnt = Number(
      (await db.execute("SELECT COUNT(*) AS cnt FROM question_records")).rows[0].cnt
    );
    const repCnt = Number(
      (await db.execute("SELECT COUNT(*) AS cnt FROM question_reports")).rows[0].cnt
    );

    if (recCnt !== manifest.counts.dbQuestionRecordsCount) {
      throw new Error(`Restored question_records count mismatch: ${recCnt}`);
    }
    if (repCnt !== manifest.counts.dbQuestionReportsCount) {
      throw new Error(`Restored question_reports count mismatch: ${repCnt}`);
    }

    return {
      ok: true,
      restoredPackages: expectedPackages.length,
      restoredQuestions: restoredQuestionCount,
      restoredImages: expectedImages.length,
      restoredQuestionRecords: recCnt,
      restoredQuestionReports: repCnt,
    };
  } finally {
    fs.rmSync(isolatedDir, { recursive: true, force: true });
  }
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname);

if (isCli) {
  const mode = process.argv[2] || "create";
  if (mode === "verify") {
    const targetDir = process.argv[3];
    if (!targetDir) {
      console.error("Usage: node scripts/backup-question-bank.mjs verify <backupDir>");
      process.exit(1);
    }
    const result = await verifyBackupRestore(path.resolve(targetDir));
    console.log("Backup restore verification PASSED:", JSON.stringify(result));
  } else {
    const { backupDir, manifest } = await createBackup();
    const verifyRes = await verifyBackupRestore(backupDir);
    console.log("Backup created:", path.relative(ROOT, backupDir));
    console.log("Manifest counts:", JSON.stringify(manifest.counts));
    console.log("Isolated restore verification PASSED:", JSON.stringify(verifyRes));
  }
}
