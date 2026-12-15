import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createClient } from "@libsql/client";
import {
  KONKUR_10_YEARS,
  SUBJECTS,
  SUBJECT_GRADE_CATEGORIES,
  resolveKonkurPackageMeta,
  toPersianNumber,
} from "../src/data/curriculum.ts";
import {
  MAX_COMPRESSED_ARCHIVE_BYTES,
  QUESTION_BANK_ARCHIVE_FORMAT,
  QUESTION_BANK_ARCHIVE_SCHEMA_VERSION,
  buildQuestionBankArchive,
  computeOverrideDiff,
  isGzipBuffer,
  parseAndValidateGzipArchive,
  serializeArchiveToGzip,
} from "../src/lib/question-bank-archive.ts";
import { LibsqlQuestionBankRepository } from "../src/lib/question-bank-repository.ts";
import {
  createBackup,
  verifyBackupRestore,
} from "../scripts/backup-question-bank.mjs";

const ROOT = process.cwd();
const QUESTIONS_DIR = path.join(ROOT, "src", "data", "questions");
const PUBLIC_DIR = path.join(ROOT, "public");
const VALID_SUBJECTS = new Set(SUBJECTS.map((s) => s.slug));
const VALID_GRADES = new Set([10, 11, 12]);

function getRegisteredPackageIdsFromRegistrySource() {
  const src = fs.readFileSync(path.join(ROOT, "src", "data", "registry.ts"), "utf-8");
  const matches = [...src.matchAll(/"([a-z0-9-]+)":\s*\(\)\s*=>/g)];
  return matches.map((m) => m[1]);
}

function loadBasePackagesMap(packageIds) {
  const map = new Map();
  for (const pkgId of packageIds) {
    const filePath = path.join(QUESTIONS_DIR, `${pkgId}.json`);
    const items = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    map.set(pkgId, items);
  }
  return map;
}

function buildPackageMetaRecord(packageId, questions) {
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
          packageNumber,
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

function mergeEffectiveQuestions(baseQuestions, records) {
  const recordById = new Map(records.map((r) => [r.id, r]));
  const result = [];
  const seen = new Set();

  for (const q of baseQuestions) {
    const rec = recordById.get(q.id);
    if (!rec) {
      result.push(q);
      seen.add(q.id);
      continue;
    }
    if (rec.action === "delete") {
      seen.add(q.id);
      continue;
    }
    if (rec.action === "upsert" && rec.dataJson) {
      result.push(JSON.parse(rec.dataJson));
      seen.add(q.id);
    }
  }

  for (const rec of records) {
    if (rec.action === "upsert" && rec.dataJson && !seen.has(rec.id)) {
      result.push(JSON.parse(rec.dataJson));
    }
  }

  return result;
}

async function exportFromRepo(repo, packageIds, baseByPackage) {
  const allRecords = await repo.loadQuestionRecords();
  const byPkg = new Map();
  for (const r of allRecords) {
    const list = byPkg.get(r.packageId) ?? [];
    list.push(r);
    byPkg.set(r.packageId, list);
  }
  const pkgs = packageIds.map((pkgId) => {
    const merged = mergeEffectiveQuestions(
      baseByPackage.get(pkgId) ?? [],
      byPkg.get(pkgId) ?? []
    );
    return buildPackageMetaRecord(pkgId, merged);
  });
  const archive = buildQuestionBankArchive(pkgs, "2026-12-15T10:00:00.000Z");
  return { archive, ...serializeArchiveToGzip(archive) };
}

async function createIsolatedRepo(dbPath) {
  const db = createClient({ url: `file:${dbPath}` });
  await db.batch([
    `CREATE TABLE question_records (
      id TEXT NOT NULL,
      package_id TEXT NOT NULL,
      action TEXT NOT NULL,
      data_json TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (package_id, id)
    )`,
    `CREATE TABLE question_bank_backups (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      reason TEXT NOT NULL,
      package_count INTEGER NOT NULL,
      question_count INTEGER NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      compressed_bytes INTEGER NOT NULL,
      archive_gz BLOB NOT NULL
    )`,
  ]);
  return {
    db,
    repo: new LibsqlQuestionBankRepository(async () => db),
  };
}

test("Compressed JSON export, round-trip import, second export equivalence, and idempotency", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-archive-rt-"));
  try {
    const packageIds = getRegisteredPackageIdsFromRegistrySource();
    assert.equal(packageIds.length, 243);
    assert.ok(KONKUR_10_YEARS.length === 10);

    const baseByPackage = loadBasePackagesMap(packageIds);
    const { repo: repo1 } = await createIsolatedRepo(path.join(tmpDir, "db1.db"));

    // Simulate realistic admin edits in repo1: edit 1, delete 1, add 1 custom question
    const samplePkgId = "logic-10-pkg-01";
    const sampleBase = baseByPackage.get(samplePkgId);
    const editedQ = {
      ...sampleBase[0],
      text: `${sampleBase[0].text} (ویرایش‌شده در تست)`,
      explanation: `${sampleBase[0].explanation} — تکمیل‌شده`,
    };
    const deletedQId = sampleBase[1].id;
    const customQ = {
      id: "logic-10-pkg-01-custom-test1",
      subject: "logic",
      grade: 10,
      chapter: "درس اول",
      topic: "چیستی منطق",
      type: "original",
      source: "تألیفی تست یکپارچگی",
      text: "کدام گزینه تعریف صحیح علم منطق است؟",
      options: ["گزینه اول", "گزینه دوم", "گزینه سوم", "گزینه چهارم"],
      correctIndex: 1,
      explanation: "پاسخ تشریحی نمونه برای تست بازگشت‌پذیری.",
      validationStatus: "verified",
    };

    await repo1.upsertQuestionRecord(samplePkgId, editedQ);
    await repo1.deleteQuestionRecord(deletedQId, samplePkgId);
    await repo1.upsertQuestionRecord(samplePkgId, customQ);

    // 1. Export current effective question bank from repo1
    const export1 = await exportFromRepo(repo1, packageIds, baseByPackage);
    assert.ok(isGzipBuffer(export1.buffer), "Exported archive must have gzip signature");
    assert.equal(export1.archive.format, QUESTION_BANK_ARCHIVE_FORMAT);
    assert.equal(export1.archive.schemaVersion, QUESTION_BANK_ARCHIVE_SCHEMA_VERSION);
    assert.equal(export1.archive.summary.packageCount, 243);
    assert.equal(export1.archive.summary.questionCount, 7965);
    assert.equal(export1.archive.summary.uniqueImageAssetCount, 155);

    const rawArchiveJson = zlib.gunzipSync(export1.buffer).toString("utf-8");
    assert.ok(!rawArchiveJson.includes("isCustomOrEdited"));
    assert.ok(!rawArchiveJson.includes("password_hash"));
    assert.ok(!rawArchiveJson.includes("data_json"));

    // 2. Import archive into a clean isolated repository (repo2)
    const { repo: repo2 } = await createIsolatedRepo(path.join(tmpDir, "db2.db"));
    const validation = parseAndValidateGzipArchive(export1.buffer, {
      registeredPackageIds: packageIds,
      validSubjects: VALID_SUBJECTS,
      validGrades: VALID_GRADES,
      publicDir: PUBLIC_DIR,
      requireAllRegisteredPackages: true,
    });
    assert.equal(validation.ok, true, validation.ok ? "" : validation.errors.join("; "));

    const preBackup = await exportFromRepo(repo2, packageIds, baseByPackage);
    await repo2.saveBackup({
      id: "pre-import-test-1",
      createdAt: new Date().toISOString(),
      reason: "pre-import",
      packageCount: preBackup.archive.summary.packageCount,
      questionCount: preBackup.archive.summary.questionCount,
      checksumSha256: preBackup.sha256,
      compressedBytes: preBackup.compressedBytes,
      archiveGz: preBackup.buffer,
    });

    const savedBackup = await repo2.getBackupById("pre-import-test-1");
    assert.ok(savedBackup);
    assert.equal(
      crypto.createHash("sha256").update(savedBackup.archiveGz).digest("hex"),
      preBackup.sha256
    );

    const diff = computeOverrideDiff(baseByPackage, validation.archive);
    assert.equal(diff.upserts, 2);
    assert.equal(diff.deletes, 1);

    const applied1 = await repo2.replaceAllQuestionRecordsAtomic(diff.records);
    assert.deepEqual(applied1, { upserts: 2, deletes: 1 });

    // 3. Second export produces equivalent logical content
    const export2 = await exportFromRepo(repo2, packageIds, baseByPackage);
    assert.deepEqual(export2.archive.summary, export1.archive.summary);
    assert.deepEqual(export2.archive.packages, export1.archive.packages);

    // 4. Repeated import of same snapshot is idempotent (no duplicates)
    const applied2 = await repo2.replaceAllQuestionRecordsAtomic(diff.records);
    assert.deepEqual(applied2, { upserts: 2, deletes: 1 });
    const recordsAfterRepeat = await repo2.loadQuestionRecords();
    assert.equal(recordsAfterRepeat.length, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Validation rejects corrupted/invalid archives and failed atomic import cannot corrupt DB", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-archive-fail-"));
  try {
    const packageIds = getRegisteredPackageIdsFromRegistrySource();
    const baseByPackage = loadBasePackagesMap(packageIds);
    const { repo } = await createIsolatedRepo(path.join(tmpDir, "db.db"));

    // Seed active override in repo
    const baseQ = baseByPackage.get("logic-10-pkg-01")[0];
    await repo.upsertQuestionRecord("logic-10-pkg-01", {
      ...baseQ,
      text: "نسخه فعال پیش از واردات ناموفق",
    });

    const baselineExport = await exportFromRepo(repo, packageIds, baseByPackage);
    const validOpts = {
      registeredPackageIds: packageIds,
      validSubjects: VALID_SUBJECTS,
      validGrades: VALID_GRADES,
      publicDir: PUBLIC_DIR,
      requireAllRegisteredPackages: true,
    };

    // Corrupted / non-gzip / bad JSON / unsupported schemaVersion
    assert.equal(parseAndValidateGzipArchive(Buffer.alloc(0), validOpts).ok, false);
    assert.equal(parseAndValidateGzipArchive(Buffer.from("not gzip"), validOpts).ok, false);
    assert.equal(
      parseAndValidateGzipArchive(zlib.gzipSync(Buffer.from("{bad json")), validOpts).ok,
      false
    );

    const badVersion = structuredClone(baselineExport.archive);
    badVersion.schemaVersion = 99;
    assert.equal(
      parseAndValidateGzipArchive(serializeArchiveToGzip(badVersion).buffer, validOpts).ok,
      false
    );

    // Missing registered package (truncated archive)
    const missingPkg = structuredClone(baselineExport.archive);
    missingPkg.packages = missingPkg.packages.slice(0, 10);
    assert.equal(
      parseAndValidateGzipArchive(serializeArchiveToGzip(missingPkg).buffer, validOpts).ok,
      false
    );

    // Duplicate packageId
    const dupPkg = structuredClone(baselineExport.archive);
    dupPkg.packages[1] = structuredClone(dupPkg.packages[0]);
    assert.equal(
      parseAndValidateGzipArchive(serializeArchiveToGzip(dupPkg).buffer, validOpts).ok,
      false
    );

    // Duplicate original question ID across packages
    const dupOriginal = structuredClone(baselineExport.archive);
    const firstOriginal = dupOriginal.packages
      .flatMap((p) => p.questions)
      .find((q) => q.type === "original");
    assert.ok(firstOriginal);
    const otherPkg = dupOriginal.packages.find((p) =>
      p.questions.every((q) => q.id !== firstOriginal.id)
    );
    otherPkg.questions[0] = { ...firstOriginal };
    const dupOriginalRes = parseAndValidateGzipArchive(
      serializeArchiveToGzip(dupOriginal).buffer,
      validOpts
    );
    assert.equal(dupOriginalRes.ok, false);

    // Missing image asset reference
    const badImage = structuredClone(baselineExport.archive);
    badImage.packages[0].questions[0].images = [
      {
        src: "/images/questions/does-not-exist-999.webp",
        alt: "missing",
        width: 100,
        height: 100,
        placement: "question",
      },
    ];
    assert.equal(
      parseAndValidateGzipArchive(serializeArchiveToGzip(badImage).buffer, validOpts).ok,
      false
    );

    // Simulate mid-transaction DB failure during atomic replacement
    const cleanArchive = structuredClone(baselineExport.archive);
    cleanArchive.packages[0].questions[0].text = "تغییری که باید بازگردانی شود";
    const diff = computeOverrideDiff(baseByPackage, cleanArchive);

    await assert.rejects(async () => {
      await repo.replaceAllQuestionRecordsAtomic(diff.records, {
        beforeCommit: () => {
          throw new Error("Simulated mid-transaction failure");
        },
      });
    }, /Simulated mid-transaction failure/);

    // Active DB record must remain intact after rejected/failed imports
    const recordsAfter = await repo.loadQuestionRecords();
    assert.equal(recordsAfter.length, 1);
    assert.equal(
      JSON.parse(recordsAfter[0].dataJson).text,
      "نسخه فعال پیش از واردات ناموفق"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Mandatory backup creation and isolated restore verification succeed end-to-end", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-backup-test-"));
  try {
    const dbPath = path.join(tmpDir, "source.db");
    const db = createClient({ url: `file:${dbPath}` });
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
    await db.execute({
      sql: `INSERT INTO question_records (id, package_id, action, data_json, updated_at)
            VALUES ('q-test', 'logic-10-pkg-01', 'delete', NULL, '2026-12-15T00:00:00Z')`,
      args: [],
    });

    const outDir = path.join(tmpDir, "backup-out");
    const { manifest } = await createBackup({
      outDir,
      dbUrl: `file:${dbPath}`,
    });
    assert.equal(manifest.counts.packageCount, 243);
    assert.equal(manifest.counts.totalQuestions, 7965);
    assert.equal(manifest.counts.imageFileCount, 155);
    assert.equal(manifest.counts.dbQuestionRecordsCount, 1);

    const verified = await verifyBackupRestore(outDir);
    assert.equal(verified.ok, true);
    assert.equal(verified.restoredPackages, 243);
    assert.equal(verified.restoredQuestions, 7965);
    assert.equal(verified.restoredImages, 155);
    assert.equal(verified.restoredQuestionRecords, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Security & integrity regression: rejects path traversal, symlinks, invalid UTF-8, gzip bombs, package mismatch, and preserves pre-import backup & static files", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-sec-test-"));
  try {
    const packageIds = getRegisteredPackageIdsFromRegistrySource();
    const baseByPackage = loadBasePackagesMap(packageIds);
    const sampleJsonPath = path.join(QUESTIONS_DIR, "logic-10-pkg-01.json");
    const sampleJsonShaBefore = crypto
      .createHash("sha256")
      .update(fs.readFileSync(sampleJsonPath))
      .digest("hex");

    const { db, repo } = await createIsolatedRepo(path.join(tmpDir, "sec.db"));
    await db.execute(`CREATE TABLE question_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id TEXT NOT NULL,
      package_id TEXT NOT NULL,
      category TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`);
    await db.execute({
      sql: "INSERT INTO question_reports (question_id, package_id, category, created_at) VALUES (?, ?, ?, ?)",
      args: ["hq-logic-10-p01-q21", "logic-10-pkg-01", "typo", "2026-12-15T00:00:00Z"],
    });

    const baseQ = baseByPackage.get("logic-10-pkg-01")[0];
    await repo.upsertQuestionRecord("logic-10-pkg-01", {
      ...baseQ,
      text: "نسخه فعال پیش از آزمون امنیتی",
    });

    const baselineExport = await exportFromRepo(repo, packageIds, baseByPackage);
    const validOpts = {
      registeredPackageIds: packageIds,
      validSubjects: VALID_SUBJECTS,
      validGrades: VALID_GRADES,
      publicDir: PUBLIC_DIR,
      requireAllRegisteredPackages: true,
    };

    // 1. Invalid UTF-8 bytes inside gzipped JSON must be rejected (not replaced with U+FFFD)
    const validUtf8 = Buffer.from(zlib.gunzipSync(baselineExport.buffer));
    const marker = Buffer.from("نسخه فعال پیش از آزمون امنیتی", "utf-8");
    const idx = validUtf8.indexOf(marker);
    assert.ok(idx !== -1);
    const badUtf8Buf = Buffer.concat([
      validUtf8.subarray(0, idx),
      Buffer.from([0xff, 0xfe, 0x20]),
      validUtf8.subarray(idx + 3),
    ]);
    const invalidUtf8Res = parseAndValidateGzipArchive(zlib.gzipSync(badUtf8Buf), validOpts);
    assert.equal(invalidUtf8Res.ok, false);

    // 2. Oversized compressed buffer (> MAX_COMPRESSED_ARCHIVE_BYTES) rejected before gunzip
    const oversizedCompressed = new Uint8Array(MAX_COMPRESSED_ARCHIVE_BYTES + 1);
    oversizedCompressed[0] = 0x1f;
    oversizedCompressed[1] = 0x8b;
    assert.equal(parseAndValidateGzipArchive(oversizedCompressed, validOpts).ok, false);

    // 3. Gzip bomb (> MAX_DECOMPRESSED_ARCHIVE_BYTES) rejected safely by zlib maxOutputLength
    const hugeZeros = Buffer.alloc(102 * 1024 * 1024, 0x20);
    const gzipBomb = zlib.gzipSync(hugeZeros, { level: 9 });
    assert.ok(gzipBomb.byteLength < MAX_COMPRESSED_ARCHIVE_BYTES);
    assert.equal(parseAndValidateGzipArchive(gzipBomb, validOpts).ok, false);

    // 4. Duplicate question ID within the same package
    const dupInPkg = structuredClone(baselineExport.archive);
    dupInPkg.packages[0].questions[1] = structuredClone(dupInPkg.packages[0].questions[0]);
    assert.equal(
      parseAndValidateGzipArchive(serializeArchiveToGzip(dupInPkg).buffer, validOpts).ok,
      false
    );

    // 5. Package kind / subject / grade mismatch
    const badPkgMeta = structuredClone(baselineExport.archive);
    const logicPkg = badPkgMeta.packages.find((p) => p.packageId === "logic-10-pkg-01");
    logicPkg.subject = "history";
    assert.equal(
      parseAndValidateGzipArchive(serializeArchiveToGzip(badPkgMeta).buffer, validOpts).ok,
      false
    );

    // 6. Malicious image paths: traversal, encoded traversal, backslash, null byte, query, dir, outside absolute
    const maliciousPaths = [
      "/images/questions/../logo.png",
      "/images/questions/%2e%2e/logo.png",
      "/images/questions/..\\logo.png",
      "/images/questions/konkur/1404/file.webp\0.png",
      "/images/questions/konkur",
      "/images/questions/",
      "/logo.png",
      "/etc/passwd",
      "/images/questions/konkur/1404/hq-konkur-1404-tir-q004-1.webp?v=1",
    ];
    for (const badSrc of maliciousPaths) {
      const badImgArchive = structuredClone(baselineExport.archive);
      badImgArchive.packages[0].questions[0].images = [
        { src: badSrc, alt: "evil", width: 100, height: 100, placement: "question" },
      ];
      assert.equal(
        parseAndValidateGzipArchive(serializeArchiveToGzip(badImgArchive).buffer, validOpts).ok,
        false,
        `Expected rejection for malicious image src: ${badSrc}`
      );
    }

    // 7. Symlink escape inside an isolated publicDir must be rejected
    const fakePublic = path.join(tmpDir, "fake-public");
    const fakeImages = path.join(fakePublic, "images", "questions");
    fs.mkdirSync(fakeImages, { recursive: true });
    const outsideSecret = path.join(tmpDir, "outside-secret.webp");
    fs.writeFileSync(outsideSecret, "secret-data");
    fs.symlinkSync(outsideSecret, path.join(fakeImages, "escaped.webp"));

    const symlinkArchive = structuredClone(baselineExport.archive);
    for (const pkg of symlinkArchive.packages) {
      for (const q of pkg.questions) {
        delete q.images;
      }
    }
    symlinkArchive.packages[0].questions[0].images = [
      {
        src: "/images/questions/escaped.webp",
        alt: "symlink",
        width: 100,
        height: 100,
        placement: "question",
      },
    ];
    const symlinkRes = parseAndValidateGzipArchive(
      serializeArchiveToGzip(symlinkArchive).buffer,
      { ...validOpts, publicDir: fakePublic }
    );
    assert.equal(symlinkRes.ok, false, "Symlink inside public/images/questions must be rejected");

    // 8. Pre-import backup persists even if atomic replacement fails mid-transaction,
    //    and unrelated tables + static JSON files remain untouched.
    await repo.saveBackup({
      id: "pre-import-failure-check",
      createdAt: new Date().toISOString(),
      reason: "pre-import",
      packageCount: baselineExport.archive.summary.packageCount,
      questionCount: baselineExport.archive.summary.questionCount,
      checksumSha256: baselineExport.sha256,
      compressedBytes: baselineExport.compressedBytes,
      archiveGz: baselineExport.buffer,
    });

    const modified = structuredClone(baselineExport.archive);
    modified.packages[0].questions[0].text = "تغییر ناموفق";
    const diff = computeOverrideDiff(baseByPackage, modified);

    await assert.rejects(async () => {
      await repo.replaceAllQuestionRecordsAtomic(diff.records, {
        beforeCommit: () => {
          throw new Error("Injected failure");
        },
      });
    }, /Injected failure/);

    const preservedBackup = await repo.getBackupById("pre-import-failure-check");
    assert.ok(preservedBackup, "Pre-import backup must remain available after failed import");
    assert.equal(
      crypto.createHash("sha256").update(preservedBackup.archiveGz).digest("hex"),
      baselineExport.sha256
    );
    const reportsRes = await db.execute("SELECT COUNT(*) AS cnt FROM question_reports");
    assert.equal(Number(reportsRes.rows[0].cnt), 1, "Unrelated tables must not be affected");

    const sampleJsonShaAfter = crypto
      .createHash("sha256")
      .update(fs.readFileSync(sampleJsonPath))
      .digest("hex");
    assert.equal(
      sampleJsonShaAfter,
      sampleJsonShaBefore,
      "Static question JSON files must never be modified by import/export"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
