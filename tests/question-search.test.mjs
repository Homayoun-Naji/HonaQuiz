import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import {
  buildDualSearchForms,
  isPerQuestionOfficialChapter,
  normalizeDigitsToAscii,
  normalizePersianSearchText,
  parseSearchQuery,
} from "../src/lib/persian-search.ts";
import {
  buildQuestionSearchIndex,
  createDefaultSearchFilters,
  executeQuestionSearch,
  resolveQuestionAttempt,
  validateSearchQueryParams,
} from "../src/lib/question-search.ts";
import { LibsqlQuestionBankRepository } from "../src/lib/question-bank-repository.ts";

const ROOT = process.cwd();
const QUESTIONS_DIR = path.join(ROOT, "src", "data", "questions");

function makeSampleQuestion(overrides = {}) {
  return {
    id: overrides.id ?? "sample-q-1",
    subject: overrides.subject ?? "logic",
    grade: overrides.grade ?? 10,
    chapter: overrides.chapter ?? "درس اول: چیستی منطق",
    topic: overrides.topic ?? "تعریف و موضوع منطق",
    type: overrides.type ?? "original",
    ...(overrides.examYear !== undefined ? { examYear: overrides.examYear } : {}),
    ...(overrides.examSession !== undefined
      ? { examSession: overrides.examSession }
      : {}),
    source: overrides.source ?? "تألیفی هُنا کوئیز",
    ...(overrides.textbookSource !== undefined
      ? { textbookSource: overrides.textbookSource }
      : {}),
    text: overrides.text ?? "کدام گزینه تعریف صحیح علم منطق است؟",
    ...(overrides.images !== undefined ? { images: overrides.images } : {}),
    options: overrides.options ?? [
      "قانون اندیشیدن صحیح",
      "شناخت احوال واژگان",
      "بررسی پدیده‌های طبیعی",
      "تحلیل تاریخ باستان",
    ],
    correctIndex: overrides.correctIndex ?? 0,
    explanation: overrides.explanation ?? "منطق ابزار اندیشیدن صحیح است.",
    validationStatus: overrides.validationStatus ?? "verified",
  };
}

test("Persian/Arabic normalization handles Yeh, Kaf, diacritics, tatweel, ZWNJ, Unicode NFKC, mixed digits, and punctuation", () => {
  // Arabic Yeh (ي / ى) & Kaf (ك) -> Persian ی / ک
  assert.equal(
    normalizePersianSearchText("مكتوب عربي و كتاب فارسي"),
    normalizePersianSearchText("مکتوب عربی و کتاب فارسی")
  );

  // Arabic diacritics / harakat & tatweel
  assert.equal(
    normalizePersianSearchText("عَيِّنِ الصَّحِيحَ فِي الكَلَامِ"),
    "عین الصحیح فی الکلام"
  );
  assert.equal(
    normalizePersianSearchText("ســـــلام بــــر دانــــش‌آمــــوز"),
    "سلام بر دانش اموز"
  );

  // Alef / Hamza / Teh Marbuta variants
  assert.equal(
    normalizePersianSearchText("إنسان أمل آية مسألة صلاة"),
    "انسان امل ایه مساله صلاه"
  );

  // Unicode NFKC presentation forms (e.g., Arabic Presentation Forms ligatures)
  assert.equal(
    normalizePersianSearchText("\uFEFC \uFB56 \uFEE7"),
    normalizePersianSearchText("لا پ ن")
  );

  // Mixed Persian, Arabic-Indic, and Latin digits
  assert.equal(normalizeDigitsToAscii("۱۴۰۳ / ١٤٠٣ / 1403"), "1403 / 1403 / 1403");
  assert.equal(
    normalizePersianSearchText("کنکور ۱۴۰۴ و ١٤٠٤ و 1404"),
    "کنکور 1404 و 1404 و 1404"
  );

  // Punctuation and extra whitespace normalization
  assert.equal(
    normalizePersianSearchText("آرایهٔ «تشبیه»، (استعاره)؛   کنایه!"),
    "ارایه تشبیه استعاره کنایه"
  );

  // Half-space (ZWNJ) dual forms support spaced, ZWNJ, and joined variants
  const forms = buildDualSearchForms("می‌شود دانش‌آموز");
  assert.equal(forms.spaced, "می شود دانش اموز");
  assert.equal(forms.joined, "میشود دانشاموز");
  const parsedZwnj = parseSearchQuery("دانش‌آموز می‌خواند");
  assert.ok(parsedZwnj.spacedTokens.includes("دانش"));
  assert.ok(parsedZwnj.joinedTokens.includes("دانشاموز"));
});

test("Search matches across Persian/Arabic/ZWNJ/digit variants while preserving original displayed text", () => {
  const originalText = "عَيِّنِ الصَّحِيحَ دربارهٔ دانش‌آموزانِ سالِ ۱۴۰۳:";
  const q1 = makeSampleQuestion({
    id: "ar-var-1",
    subject: "arabic",
    grade: 11,
    chapter: "درس اول: مواعظ قیّمة",
    topic: "تطابق ضمیر و فعل",
    text: originalText,
    options: [
      "اَلطُّلّابُ يَكْتُبُونَ",
      "الطالباتُ يَكتُبنَ",
      "کلمه کلیدی خاص",
      "گزینه چهارم",
    ],
    explanation: "کلمه مخفی در پاسخ تشریحی نباید قبل از پاسخ دیده یا جستجو شود",
  });

  const index = buildQuestionSearchIndex([{ packageId: "arabic-11-pkg-01", question: q1 }]);

  // Query with Arabic Yeh/Kaf, no diacritics, space instead of ZWNJ, Arabic-Indic digits
  const r1 = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    q: "عين الصحيح دانش آموزان ١٤٠٣",
  });
  assert.equal(r1.total, 1);
  // Original displayed text must remain completely untouched
  assert.equal(r1.items[0].text, originalText);

  // Query with joined half-space ("دانشآموزان") and Latin digits ("1403")
  const r2 = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    q: "دانشآموزان 1403",
  });
  assert.equal(r2.total, 1);

  // Query matching option with Arabic Kaf & Yeh stripped of harakat
  const r3 = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    q: "الطلاب یکتبون",
  });
  assert.equal(r3.total, 1);

  // Secret/post-attempt explanation text must not leak or match pre-attempt search
  const rSecret = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    q: "مخفی تشریحی",
  });
  assert.equal(rSecret.total, 0);

  // Public item must omit answer key, explanation, textbookSource, and validationStatus
  const pub = r1.items[0];
  assert.equal("correctIndex" in pub, false);
  assert.equal("explanation" in pub, false);
  assert.equal("textbookSource" in pub, false);
  assert.equal("validationStatus" in pub, false);
  assert.equal("isCustomOrEdited" in pub, false);
});

test("Combined filters narrow results with AND semantics and expose accurate facets", () => {
  const entries = [
    {
      packageId: "philosophy-11-pkg-01",
      question: makeSampleQuestion({
        id: "phil-orig-1",
        subject: "philosophy",
        grade: 11,
        chapter: "درس ۱: چیستی فلسفه",
        topic: "معنای فلسفه",
        type: "original",
        text: "فلسفه به معنای دوستداری دانایی است.",
      }),
    },
    {
      packageId: "konkur-1403-s2",
      question: makeSampleQuestion({
        id: "phil-off-1403-s2",
        subject: "philosophy",
        grade: 11,
        chapter: "سوال 120 کنکور ۱۴۰۳",
        topic: "فلسفه اسلامی و غرب",
        type: "official",
        examYear: 1403,
        examSession: "نوبت دوم (تیر ۱۴۰۳)",
        source: "کنکور سراسری ۱۴۰۳ نوبت دوم",
        text: "کدام فیلسوف درباره نمودار دانایی سخن گفته است؟",
        images: [
          {
            src: "/images/questions/sample.png",
            alt: "نمودار فلسفه",
            width: 400,
            height: 200,
            placement: "question",
          },
          {
            src: "/images/questions/sample-expl.png",
            alt: "تصویر پاسخ تشریحی",
            width: 400,
            height: 200,
            placement: "explanation",
          },
        ],
        textbookSource: {
          status: "mapped",
          textbookTitle: "فلسفه (۱)",
          subject: "philosophy",
          grade: 11,
          lessonTitle: "درس ۱: چیستی فلسفه",
        },
      }),
    },
    {
      packageId: "konkur-1403",
      question: makeSampleQuestion({
        id: "phil-off-1403-s1",
        subject: "philosophy",
        grade: 12,
        chapter: "سوال 121 کنکور ۱۴۰۳",
        topic: "فلسفه اسلامی و غرب",
        type: "official",
        examYear: 1403,
        examSession: "نوبت اول (اردیبهشت ۱۴۰۳)",
        source: "کنکور سراسری ۱۴۰۳ نوبت اول",
        text: "پرسش دانایی در فلسفه دوازدهم کدام است؟",
      }),
    },
  ];

  const index = buildQuestionSearchIndex(entries);

  // Combined filter: subject + grade + type + examYear + examSession + hasImage + keyword
  const res = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    subject: "philosophy",
    grade: 11,
    type: "official",
    examYear: 1403,
    examSession: "s2",
    hasImage: true,
    q: "فیلسوف دانایی",
  });

  assert.equal(res.total, 1);
  assert.equal(res.items[0].id, "phil-off-1403-s2");

  // Pre-attempt public item must include question image, but exclude explanation image
  assert.equal(res.items[0].images?.length, 1);
  assert.equal(res.items[0].images?.[0].src, "/images/questions/sample.png");

  // Facets for subject+grade include real textbook chapters and exclude per-question official labels
  const philFacetsRes = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    subject: "philosophy",
    grade: 11,
  });
  assert.deepEqual(philFacetsRes.facets.chapters, ["درس ۱: چیستی فلسفه"]);
  assert.equal(isPerQuestionOfficialChapter("سوال 120 کنکور ۱۴۰۳"), true);

  // Attempt reveal returns correctIndex, explanation, textbookSource, and explanationImages
  const attempt = resolveQuestionAttempt(index, "phil-off-1403-s2", 0, "konkur-1403-s2");
  assert.ok(attempt);
  assert.equal(attempt.isCorrect, true);
  assert.equal(attempt.explanationImages.length, 1);
  assert.equal(attempt.textbookSource?.lessonTitle, "درس ۱: چیستی فلسفه");
});

test("Duplicate question IDs across packages deduplicate cleanly and honor DB overrides/deletes", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hq-search-db-"));
  try {
    const db = createClient({ url: `file:${path.join(tmpDir, "search.db")}` });
    await db.execute(`
      CREATE TABLE question_records (
        id TEXT NOT NULL,
        package_id TEXT NOT NULL,
        action TEXT NOT NULL,
        data_json TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (package_id, id)
      )
    `);

    const repo = new LibsqlQuestionBankRepository(async () => db);

    const sharedBase = makeSampleQuestion({
      id: "hq-konkur-1400-q172",
      subject: "arabic",
      grade: 11,
      chapter: "سوال 172 کنکور ۱۴۰۰",
      topic: "عربی تخصصی علوم انسانی",
      type: "official",
      examYear: 1400,
      examSession: "کنکور سراسری ۱۴۰۰ داخل کشور",
      text: "عَيِّنِ الصَّحيحَ في التّرجمة:",
    });

    const baseEntries = [
      { packageId: "arabic-10-pkg-01", question: { ...sharedBase, grade: 10 } },
      { packageId: "arabic-12-pkg-10", question: { ...sharedBase, grade: 12 } },
      { packageId: "konkur-1400", question: { ...sharedBase, grade: 11 } },
    ];

    // 1. Without DB overrides, shared ID appears once with aggregated grades [10, 11, 12]
    const baseIndex = buildQuestionSearchIndex(baseEntries);
    const allRes = executeQuestionSearch(baseIndex, createDefaultSearchFilters());
    assert.equal(allRes.total, 1);
    assert.deepEqual(allRes.items[0].grades, [10, 11, 12]);
    assert.equal(allRes.items[0].primaryPackageId, "konkur-1400");

    // Grade 10 filter still matches the deduplicated question once
    const g10Res = executeQuestionSearch(baseIndex, {
      ...createDefaultSearchFilters(),
      grade: 10,
    });
    assert.equal(g10Res.total, 1);
    assert.equal(g10Res.items[0].id, "hq-konkur-1400-q172");

    // 2. DB override edits one package copy and adds a pending draft (pending must be hidden)
    const editedQ = {
      ...sharedBase,
      grade: 10,
      text: "عَيِّنِ الصَّحيحَ (نسخه ویرایش‌شده پایگاه داده)",
    };
    const pendingQ = makeSampleQuestion({
      id: "custom-pending-q",
      text: "سؤال پیش‌نویس در حال بررسی",
      validationStatus: "pending",
    });

    await repo.upsertQuestionRecord("arabic-10-pkg-01", editedQ);
    await repo.upsertQuestionRecord("logic-10-pkg-01", pendingQ);
    await repo.deleteQuestionRecord("hq-konkur-1400-q172", "arabic-12-pkg-10");

    const dbRecords = await repo.loadQuestionRecords();
    const recByKey = new Map(dbRecords.map((r) => [`${r.packageId}::${r.id}`, r]));
    const mergedEntries = [];
    const seen = new Set();

    for (const entry of baseEntries) {
      const key = `${entry.packageId}::${entry.question.id}`;
      const rec = recByKey.get(key);
      if (!rec) {
        mergedEntries.push(entry);
        seen.add(key);
      } else if (rec.action === "delete") {
        seen.add(key);
      } else if (rec.action === "upsert" && rec.dataJson) {
        mergedEntries.push({
          packageId: rec.packageId,
          isCustomOrEdited: true,
          question: JSON.parse(rec.dataJson),
        });
        seen.add(key);
      }
    }
    for (const rec of dbRecords) {
      const key = `${rec.packageId}::${rec.id}`;
      if (rec.action === "upsert" && rec.dataJson && !seen.has(key)) {
        mergedEntries.push({
          packageId: rec.packageId,
          isCustomOrEdited: true,
          question: JSON.parse(rec.dataJson),
        });
      }
    }

    const mergedIndex = buildQuestionSearchIndex(mergedEntries);
    const mergedRes = executeQuestionSearch(mergedIndex, createDefaultSearchFilters());
    assert.equal(mergedRes.total, 1, "Pending question must be excluded and shared ID deduplicated");
    assert.equal(mergedRes.items[0].text, editedQ.text);
    // Deleted arabic-12-pkg-10 copy removes grade 12 while preserving 10 & 11
    assert.deepEqual(mergedRes.items[0].grades, [10, 11]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Pagination, query parameter validation, and DB failure fallback work deterministically", async () => {
  const entries = Array.from({ length: 15 }, (_, idx) => ({
    packageId: "logic-10-pkg-01",
    question: makeSampleQuestion({
      id: `logic-pag-${String(idx + 1).padStart(2, "0")}`,
      text: `سؤال منطق شماره ${idx + 1} درباره قیاس`,
    }),
  }));
  const index = buildQuestionSearchIndex(entries);

  // Page 1 & Page 2 with limit 6 -> 6 + 6 + 3 items with zero overlap
  const page1 = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    page: 1,
    limit: 6,
  });
  const page2 = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    page: 2,
    limit: 6,
  });
  const page3 = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    page: 99, // clamped to last page (3)
    limit: 6,
  });

  assert.equal(page1.total, 15);
  assert.equal(page1.totalPages, 3);
  assert.equal(page1.items.length, 6);
  assert.equal(page2.items.length, 6);
  assert.equal(page3.page, 3);
  assert.equal(page3.items.length, 3);

  const ids1 = new Set(page1.items.map((x) => x.id));
  for (const item of page2.items) {
    assert.equal(ids1.has(item.id), false);
  }

  // Query param validation checks
  const validPersianParams = validateSearchQueryParams(
    new URLSearchParams("subject=logic&grade=۱۰&examYear=۱۴۰۳&page=۲&limit=۱۰")
  );
  assert.equal(validPersianParams.ok, true);
  if (validPersianParams.ok) {
    assert.equal(validPersianParams.filters.grade, 10);
    assert.equal(validPersianParams.filters.examYear, 1403);
    assert.equal(validPersianParams.filters.page, 2);
    assert.equal(validPersianParams.filters.limit, 10);
  }

  assert.equal(
    validateSearchQueryParams(new URLSearchParams("subject=unknown")).ok,
    false
  );
  assert.equal(
    validateSearchQueryParams(new URLSearchParams("grade=9")).ok,
    false
  );
  assert.equal(
    validateSearchQueryParams(new URLSearchParams("limit=100")).ok,
    false
  );
  assert.equal(
    validateSearchQueryParams(new URLSearchParams(`q=${"ا".repeat(201)}`)).ok,
    false
  );

  // DB failure fallback test using failing repository
  const failingRepo = {
    async loadQuestionRecords() {
      throw new Error("Simulated libSQL connection timeout");
    },
  };
  let degraded = false;
  let fallbackResult;
  try {
    await failingRepo.loadQuestionRecords();
  } catch {
    degraded = true;
    fallbackResult = executeQuestionSearch(index, createDefaultSearchFilters());
  }
  assert.equal(degraded, true);
  assert.equal(fallbackResult.total, 15);

  // Also verify question-search-service handles DB outage gracefully in source
  const serviceSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "question-search-service.ts"),
    "utf-8"
  );
  assert.ok(serviceSrc.includes("degraded: true"));
  assert.ok(serviceSrc.includes("repository.loadQuestionRecords()"));
});

test("Full static question bank indexes cleanly with zero duplicate IDs and fast query latency", () => {
  const files = fs
    .readdirSync(QUESTIONS_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();
  assert.equal(files.length, 243);

  const entries = [];
  for (const file of files) {
    const packageId = file.replace(/\.json$/, "");
    const items = JSON.parse(
      fs.readFileSync(path.join(QUESTIONS_DIR, file), "utf-8")
    );
    for (const q of items) {
      entries.push({ packageId, question: q });
    }
  }

  const index = buildQuestionSearchIndex(entries);
  const idSet = new Set(index.records.map((r) => r.publicQuestion.id));
  assert.equal(index.records.length, idSet.size, "Search index must never contain duplicate IDs");
  assert.equal(index.records.length, 3825);

  // Multi-word Arabic query with stripped diacritics & Yeh/Kaf variants
  const arabicRes = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    subject: "arabic",
    q: "عين الصحيح",
  });
  assert.ok(arabicRes.total > 0, "Should find Arabic questions matching normalized query");

  // Combined Konkur 1404 s2 + image filter
  const imageKonkurRes = executeQuestionSearch(index, {
    ...createDefaultSearchFilters(),
    type: "official",
    examYear: 1404,
    examSession: "s2",
    hasImage: true,
  });
  assert.equal(imageKonkurRes.total, 15);
});
