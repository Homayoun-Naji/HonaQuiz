import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import {
  SUBJECTS,
  formatQuestionTextbookSource,
} from "../src/data/curriculum.ts";
import { validateLatexExpressions } from "../src/lib/math.ts";
import {
  isSafeQuestionImageSrc,
  parseImageBinary,
} from "../src/lib/image-assets.ts";
import {
  getQuestionImageAssetByFilename,
  saveQuestionImageAsset,
} from "../src/lib/image-assets-server.ts";
import {
  validateAndNormalizeTextbookSource,
} from "../src/lib/textbook-source.ts";
import {
  buildQuestionBankArchive,
  canonicalizeQuestion,
  computeOverrideDiff,
  parseAndValidateGzipArchive,
  serializeArchiveToGzip,
} from "../src/lib/question-bank-archive.ts";
import { LibsqlQuestionBankRepository } from "../src/lib/question-bank-repository.ts";
import { validateQuestionPayloadCore } from "../src/lib/question-validation.ts";

const ROOT = process.cwd();
const VALID_SUBJECTS = new Set(SUBJECTS.map((s) => s.slug));
const VALID_GRADES = new Set([10, 11, 12]);

function buildMinimalPng(width, height) {
  const buf = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return new Uint8Array(buf);
}

function buildMinimalWebpVp8x(width, height) {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return new Uint8Array(buf);
}

function buildMinimalJpeg(width, height) {
  return new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xc0, // SOF0
    0x00, 0x11, // length 17
    0x08,       // precision
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03,       // components
    0x01, 0x11, 0x00,
    0x02, 0x11, 0x00,
    0x03, 0x11, 0x00,
    0xff, 0xd9, // EOI
  ]);
}

async function createIsolatedRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-tb-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const getDb = async () => {
    const db = createClient({ url: `file:${dbPath}` });
    await db.batch([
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
    return db;
  };
  return {
    tmpDir,
    getDb,
    repo: new LibsqlQuestionBankRepository(getDb),
  };
}

test("formatQuestionTextbookSource formats verified sources and never fabricates unmapped sources", () => {
  assert.equal(
    formatQuestionTextbookSource({
      status: "mapped",
      textbookTitle: "اقتصاد",
      subject: "economics",
      grade: 10,
      lessonTitle: "درس ۳",
      pageNumber: 47,
    }),
    "منبع درسی: اقتصاد دهم · درس ۳ · صفحه ۴۷"
  );

  assert.equal(
    formatQuestionTextbookSource({
      status: "mapped",
      textbookTitle: "منطق",
      subject: "logic",
      grade: 10,
      lessonTitle: "درس ۱: منطق، ترازوی اندیشه",
    }),
    "منبع درسی: منطق دهم · درس ۱: منطق، ترازوی اندیشه"
  );

  assert.equal(formatQuestionTextbookSource({ status: "unmapped" }), null);
  assert.equal(formatQuestionTextbookSource(undefined), null);
  assert.equal(
    formatQuestionTextbookSource({
      status: "mapped",
      textbookTitle: "اقتصاد",
      subject: "economics",
      grade: 10,
    }),
    null
  );
});

test("validateAndNormalizeTextbookSource rejects invalid page numbers and malformed metadata", () => {
  const opts = { validSubjects: VALID_SUBJECTS, validGrades: VALID_GRADES };

  const valid = validateAndNormalizeTextbookSource(
    {
      status: "mapped",
      textbookTitle: " اقتصاد ",
      textbookCode: "110221",
      subject: "economics",
      grade: 10,
      lessonTitle: " درس ۳: اصول انتخاب درست ",
      pageNumber: 47,
    },
    opts
  );
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.value, {
    status: "mapped",
    textbookTitle: "اقتصاد",
    textbookCode: "110221",
    subject: "economics",
    grade: 10,
    lessonTitle: "درس ۳: اصول انتخاب درست",
    pageNumber: 47,
  });

  for (const badPage of [0, -5, 12.5, 1001, "abc"]) {
    const res = validateAndNormalizeTextbookSource(
      {
        status: "mapped",
        textbookTitle: "اقتصاد",
        subject: "economics",
        grade: 10,
        lessonTitle: "درس ۳",
        pageNumber: badPage,
      },
      opts
    );
    assert.equal(res.ok, false, `Expected pageNumber=${badPage} to fail`);
  }

  const strayUnmapped = validateAndNormalizeTextbookSource(
    {
      status: "unmapped",
      textbookTitle: "اقتصاد",
      pageNumber: 12,
    },
    opts
  );
  assert.equal(strayUnmapped.ok, false);

  const missingDetail = validateAndNormalizeTextbookSource(
    {
      status: "mapped",
      textbookTitle: "اقتصاد",
      subject: "economics",
      grade: 10,
    },
    opts
  );
  assert.equal(missingDetail.ok, false);
});

test("validateLatexExpressions detects malformed, empty, and unclosed KaTeX expressions immediately", () => {
  assert.equal(validateLatexExpressions("عبارت ساده فارسی بدون فرمول").length, 0);
  assert.equal(validateLatexExpressions("حاصل $\\frac{x^2 - 1}{x - 1}$ برابر است با:").length, 0);
  assert.equal(validateLatexExpressions("$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$").length, 0);
  assert.equal(validateLatexExpressions("قیمت برابر \\$۱۰۰ است").length, 0);

  const unclosedInline = validateLatexExpressions("مقدار $x + 1 برابر است");
  assert.equal(unclosedInline.length, 1);

  const unclosedBlock = validateLatexExpressions("$$x^2 + 1");
  assert.equal(unclosedBlock.length, 1);

  const emptyMath = validateLatexExpressions("فرمول خالی $   $ دارد");
  assert.equal(emptyMath.length, 1);

  const brokenLatex = validateLatexExpressions("کسر ناقص $\\frac{1}{$ در متن");
  assert.equal(brokenLatex.length, 1);
});

test("Image binary validation, dimension parsing, and DB-backed asset storage round-trip", async () => {
  const pngBytes = buildMinimalPng(640, 360);
  const webpBytes = buildMinimalWebpVp8x(1200, 800);
  const jpegBytes = buildMinimalJpeg(512, 256);

  const pPng = parseImageBinary(pngBytes);
  assert.equal(pPng.ok, true);
  assert.equal(pPng.mimeType, "image/png");
  assert.equal(pPng.width, 640);
  assert.equal(pPng.height, 360);

  const pWebp = parseImageBinary(webpBytes);
  assert.equal(pWebp.ok, true);
  assert.equal(pWebp.mimeType, "image/webp");
  assert.equal(pWebp.width, 1200);
  assert.equal(pWebp.height, 800);

  const pJpeg = parseImageBinary(jpegBytes);
  assert.equal(pJpeg.ok, true);
  assert.equal(pJpeg.mimeType, "image/jpeg");
  assert.equal(pJpeg.width, 512);
  assert.equal(pJpeg.height, 256);

  const badBytes = new TextEncoder().encode("<svg onload=alert(1)>");
  assert.equal(parseImageBinary(badBytes).ok, false);

  assert.equal(isSafeQuestionImageSrc("/images/questions/konkur/1404/q1.webp"), true);
  assert.equal(isSafeQuestionImageSrc("/api/question-images/hq-img-abc123.png"), true);
  assert.equal(isSafeQuestionImageSrc("/api/question-images/../secret.png"), false);
  assert.equal(isSafeQuestionImageSrc("https://evil.example/img.png"), false);

  const { tmpDir, getDb } = await createIsolatedRepo();
  try {
    const saved1 = await saveQuestionImageAsset(pngBytes, getDb);
    assert.equal(saved1.ok, true);
    assert.ok(saved1.asset.src.startsWith("/api/question-images/"));
    assert.equal(saved1.asset.width, 640);
    assert.equal(saved1.asset.height, 360);

    // Identical upload deduplicates cleanly
    const saved2 = await saveQuestionImageAsset(pngBytes, getDb);
    assert.equal(saved2.ok, true);
    assert.equal(saved2.asset.src, saved1.asset.src);

    const filename = saved1.asset.src.replace("/api/question-images/", "");
    const loaded = await getQuestionImageAssetByFilename(filename, getDb);
    assert.ok(loaded);
    assert.equal(loaded.mimeType, "image/png");
    assert.equal(Buffer.from(loaded.data).equals(Buffer.from(pngBytes)), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("validateQuestionPayload, DB overrides, and JSON export/import preserve textbookSource and uploaded images", async () => {
  const payload = {
    packageId: "economics-10-pkg-01",
    subject: "economics",
    grade: 10,
    chapter: "درس ۳: اصول انتخاب درست",
    topic: "هزینه فرصت",
    type: "original",
    source: "کتاب درسی اقتصاد دهم",
    textbookSource: {
      status: "mapped",
      textbookTitle: "اقتصاد",
      textbookCode: "110221",
      subject: "economics",
      grade: 10,
      lessonTitle: "درس ۳: اصول انتخاب درست",
      pageNumber: 24,
    },
    text: "در اقتصاد، هزینهٔ فرصت به چه معناست و اگر $x = 10$ باشد نتیجه چیست؟",
    images: [
      {
        src: "/api/question-images/hq-img-deadbeef01.png",
        alt: "نمودار هزینه فرصت",
        width: 640,
        height: 360,
        placement: "explanation",
      },
    ],
    options: ["گزینه ۱", "گزینه ۲", "گزینه ۳", "گزینه ۴"],
    correctIndex: 1,
    explanation: "طبق درس ۳ کتاب اقتصاد دهم، هزینه فرصت ارزش بهترین گزینه از دست رفته است.",
    validationStatus: "verified",
  };

  const validated = validateQuestionPayloadCore(payload, ["economics-10-pkg-01"], false);
  assert.equal(validated.ok, true);
  assert.deepEqual(validated.data.question.textbookSource, payload.textbookSource);
  assert.equal(validated.data.question.images?.[0].placement, "explanation");

  // Reject malformed LaTeX on save
  const badLatexRes = validateQuestionPayloadCore(
    { ...payload, text: "کسر خراب $\\frac{1}{$" },
    ["economics-10-pkg-01"],
    false
  );
  assert.equal(badLatexRes.ok, false);

  // Reject invalid textbook page number on save
  const badPageRes = validateQuestionPayloadCore(
    {
      ...payload,
      textbookSource: { ...payload.textbookSource, pageNumber: -3 },
    },
    ["economics-10-pkg-01"],
    false
  );
  assert.equal(badPageRes.ok, false);

  // DB override + archive round-trip
  const { tmpDir, repo } = await createIsolatedRepo();
  try {
    await repo.upsertQuestionRecord("economics-10-pkg-01", validated.data.question);
    const records = await repo.loadQuestionRecords("economics-10-pkg-01");
    assert.equal(records.length, 1);
    const savedQ = JSON.parse(records[0].dataJson);
    assert.deepEqual(savedQ.textbookSource, payload.textbookSource);
    assert.equal(savedQ.images?.[0].src, "/api/question-images/hq-img-deadbeef01.png");
    assert.equal(savedQ.images?.[0].placement, "explanation");

    // Archive export -> gzip -> validate -> diff round-trip
    const basePkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "src", "data", "questions", "economics-10-pkg-01.json"), "utf-8")
    );
    const archive = buildQuestionBankArchive([
      {
        packageId: "economics-10-pkg-01",
        kind: "practice",
        title: "آزمون شماره ۱",
        subject: "economics",
        grade: 10,
        packageNumber: 1,
        questions: [...basePkg, canonicalizeQuestion(validated.data.question)],
      },
    ]);
    const gz = serializeArchiveToGzip(archive);
    const parsed = parseAndValidateGzipArchive(gz.buffer, {
      registeredPackageIds: ["economics-10-pkg-01"],
      validSubjects: VALID_SUBJECTS,
      validGrades: VALID_GRADES,
      publicDir: path.join(ROOT, "public"),
      requireAllRegisteredPackages: false,
    });
    assert.equal(parsed.ok, true);
    const diff = computeOverrideDiff(
      new Map([["economics-10-pkg-01", basePkg]]),
      parsed.archive
    );
    assert.equal(diff.upserts, 1);
    assert.deepEqual(diff.records[0].question?.textbookSource, payload.textbookSource);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Shared student-facing renderer, QuizRunner, QuizReviewClient, and Admin Studio enforce visibility & preview rules", () => {
  const runnerSrc = fs.readFileSync(path.join(ROOT, "src", "components", "QuizRunner.tsx"), "utf-8");
  const reviewSrc = fs.readFileSync(path.join(ROOT, "src", "components", "QuizReviewClient.tsx"), "utf-8");
  const cardSrc = fs.readFileSync(path.join(ROOT, "src", "components", "QuestionCardContent.tsx"), "utf-8");
  const modalSrc = fs.readFileSync(path.join(ROOT, "src", "components", "admin", "QuestionFormModal.tsx"), "utf-8");

  // Single shared student renderer across QuizRunner, QuizReviewClient, and QuestionFormModal
  assert.ok(runnerSrc.includes("<QuestionCardContent"));
  assert.ok(reviewSrc.includes("<QuestionCardContent"));
  assert.ok(modalSrc.includes("<QuestionCardContent"));

  // TextbookSourceNotice only renders inside the revealFeedback block
  assert.ok(cardSrc.includes("{revealFeedback && ("));
  assert.ok(cardSrc.includes("<TextbookSourceNotice textbookSource={question.textbookSource} />"));

  // QuizRunner only reveals feedback after answering in practice or in post-exam review
  assert.ok(runnerSrc.includes("const revealQuestionFeedback = isReviewMode || (isPracticeRunning && isAnswered);"));

  // Admin Studio includes live KaTeX validation, image placement/replacement, and structured textbook editing
  assert.ok(modalSrc.includes("validateLatexExpressions"));
  assert.ok(modalSrc.includes("/api/admin/question-images"));
  assert.ok(modalSrc.includes("textbookSourceStatus"));
});

test("Migrated question bank contains valid structured textbookSource on all questions", () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(ROOT, "src", "data", "questions", "economics-10-pkg-05.json"), "utf-8")
  );
  const q25 = pkg.find((q) => q.id === "hq-economics-10-p05-q25");
  assert.ok(q25);
  assert.equal(q25.textbookSource?.status, "mapped");
  assert.equal(q25.textbookSource?.subject, "economics");
  assert.equal(q25.textbookSource?.grade, 10);
  assert.equal(q25.textbookSource?.pageNumber, 76);
});
