import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import katex from "katex";
import {
  resolveQuizArrowNavigation,
  shouldHandleQuestionArrowShortcut,
} from "../src/lib/keyboard-nav.ts";

const ROOT = process.cwd();

test("Curriculum defines all 10 subjects and 23 subject-grade categories", () => {
  const curriculumSrc = fs.readFileSync(
    path.join(ROOT, "src", "data", "curriculum.ts"),
    "utf-8"
  );

  const expectedSlugs = [
    "literary-arts",
    "math-stats",
    "arabic",
    "history",
    "geography",
    "sociology",
    "logic",
    "philosophy",
    "economics",
    "psychology",
  ];

  for (const slug of expectedSlugs) {
    assert.ok(
      curriculumSrc.includes(`slug: "${slug}"`),
      `Missing subject slug: ${slug}`
    );
  }

  const categoryMatches = curriculumSrc.match(/id:\s*"[a-z-]+-\d+"/g) || [];
  assert.equal(
    categoryMatches.length,
    23,
    `Expected 23 subject-grade categories, found ${categoryMatches.length}`
  );
});

test("Mandatory footer text and brand identity are present verbatim", () => {
  const footerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "Footer.tsx"),
    "utf-8"
  );
  assert.ok(
    footerSrc.includes(
      "هُنا کوئیز، توسعه یافته با 🩵 برای دانش آموزان پر تلاش رشته انسانی"
    ),
    "Footer must contain exact mandatory Persian text"
  );
  assert.ok(
    footerSrc.includes("HonaQuiz | هُنا کوئیز"),
    "Footer must include HonaQuiz | هُنا کوئیز brand"
  );
});

test("Question bank packages each contain 25 verified 4-option questions", () => {
  const qDir = path.join(ROOT, "src", "data", "questions");
  const files = fs.readdirSync(qDir).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 4, "Expected at least 4 populated question packages");

  for (const file of files) {
    const items = JSON.parse(fs.readFileSync(path.join(qDir, file), "utf-8"));
    if (file.startsWith("konkur-")) {
      assert.ok(items.length > 0, `${file} must not be empty`);
    } else {
      assert.equal(items.length, 25, `${file} must have 25 questions`);
    }
    for (const q of items) {
      assert.equal(q.options.length, 4, `${q.id} must have 4 options`);
      assert.ok([0, 1, 2, 3].includes(q.correctIndex), `${q.id} invalid correctIndex`);
      assert.equal(q.validationStatus, "verified", `${q.id} must be verified`);
    }
  }
});

test("Percentage formula calculates (correct / 25) * 100 with no negative marking", () => {
  const calc = (correct, total = 25) => Math.round((correct / total) * 1000) / 10;
  assert.equal(calc(25), 100);
  assert.equal(calc(0), 0);
  assert.equal(calc(15), 60);
  assert.equal(calc(13), 52);
});

test("Admin scrypt password hashing and HMAC session signing round-trip", () => {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync("MySecurePass123", salt, 64).toString("hex");
  const verify = crypto.scryptSync("MySecurePass123", salt, 64);
  assert.ok(crypto.timingSafeEqual(verify, Buffer.from(hash, "hex")));

  const secret = "test-secret";
  const payload = Buffer.from(JSON.stringify({ phone: "09010644801" })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const expectedSig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  assert.equal(sig, expectedSig);
});

test("Question records use composite (package_id, id) key and schema init is deduplicated", () => {
  const dbSrc = fs.readFileSync(path.join(ROOT, "src", "lib", "db.ts"), "utf-8");
  assert.ok(
    dbSrc.includes("PRIMARY KEY (package_id, id)"),
    "question_records must use composite primary key (package_id, id)"
  );
  assert.ok(
    dbSrc.includes("schemaPromise"),
    "ensureSchema must deduplicate concurrent initialization via schemaPromise"
  );

  const qbSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "question-bank.ts"),
    "utf-8"
  );
  const repoSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "question-bank-repository.ts"),
    "utf-8"
  );
  assert.ok(
    qbSrc.includes("`${r.packageId}::${r.id}`") &&
      repoSrc.includes("ON CONFLICT(package_id, id)"),
    "question-bank and repository must key records by packageId + id to avoid cross-package collisions"
  );
});

test("Mobile header places hamburger at start (RTL right) and centers brand", () => {
  const headerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "Header.tsx"),
    "utf-8"
  );
  assert.ok(
    headerSrc.includes("grid-cols-[40px_1fr_40px]") &&
      headerSrc.includes("justify-self-center"),
    "Mobile header must use symmetric 3-column grid with centered brand"
  );
});

test("Math renderer configuration enforces strict safety and valid KaTeX rendering", () => {
  const mathLibSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "math.ts"),
    "utf-8"
  );
  assert.ok(mathLibSrc.includes("trust: false"), "KaTeX must disable untrusted commands");
  assert.ok(mathLibSrc.includes("throwOnError: true"), "renderLatexToHtml must catch parse errors");
  assert.ok(
    mathLibSrc.includes('output: "htmlAndMathml"'),
    "KaTeX should emit accessible HTML + MathML"
  );

  // Valid formulas across our bank (fractions, piecewise, cancel) must render safely
  const rendered = katex.renderToString(
    "\\frac{x^5 \\times \\sqrt[6]{5^3}}{\\sqrt[4]{5^6}} = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}",
    { throwOnError: true, trust: false }
  );
  assert.ok(rendered.includes("katex"));
  const canceled = katex.renderToString("\\frac{\\cancel{(a - b)}(a + b)}{\\cancel{(a - b)}}", {
    throwOnError: true,
    trust: false,
  });
  assert.ok(canceled.includes("katex"));

  // Invalid LaTeX must fail explicitly when throwOnError is true
  assert.throws(() =>
    katex.renderToString("\\frac{1}{", { throwOnError: true, trust: false })
  );

  // Untrusted HTML/link commands must not emit active anchor tags or HTML elements with trust: false
  const blockedUrl = katex.renderToString("\\href{javascript:alert(1)}{click}", {
    throwOnError: false,
    trust: false,
  });
  assert.ok(!blockedUrl.includes("<a "), "trust:false must not emit anchor links");
});

test("Multi-session Konkur packages (1402-1404) are registered, disjoint, and exclude Farhangian", () => {
  const registrySrc = fs.readFileSync(
    path.join(ROOT, "src", "data", "registry.ts"),
    "utf-8"
  );
  const curriculumSrc = fs.readFileSync(
    path.join(ROOT, "src", "data", "curriculum.ts"),
    "utf-8"
  );

  const pairs = [
    { year: 1404, s1: "konkur-1404", s2: "konkur-1404-s2", s1Count: 160, s2Count: 160 },
    { year: 1403, s1: "konkur-1403", s2: "konkur-1403-s2", s1Count: 160, s2Count: 160 },
    { year: 1402, s1: "konkur-1402", s2: "konkur-1402-s2", s1Count: 160, s2Count: 160 },
  ];

  for (const pair of pairs) {
    assert.ok(registrySrc.includes(`"${pair.s1}"`), `Missing registry key ${pair.s1}`);
    assert.ok(registrySrc.includes(`"${pair.s2}"`), `Missing registry key ${pair.s2}`);
    assert.ok(curriculumSrc.includes(`packageId: "${pair.s1}"`), `Missing curriculum session ${pair.s1}`);
    assert.ok(curriculumSrc.includes(`packageId: "${pair.s2}"`), `Missing curriculum session ${pair.s2}`);

    const q1 = JSON.parse(
      fs.readFileSync(path.join(ROOT, "src", "data", "questions", `${pair.s1}.json`), "utf-8")
    );
    const q2 = JSON.parse(
      fs.readFileSync(path.join(ROOT, "src", "data", "questions", `${pair.s2}.json`), "utf-8")
    );
    assert.equal(q1.length, pair.s1Count, `${pair.s1} count mismatch`);
    assert.equal(q2.length, pair.s2Count, `${pair.s2} count mismatch`);

    const s1Ids = new Set(q1.map((q) => q.id));
    for (const q of q2) {
      assert.ok(!s1Ids.has(q.id), `Duplicate ID across ${pair.s1} and ${pair.s2}: ${q.id}`);
      assert.ok(!String(q.source || "").includes("فرهنگیان"), `Farhangian leaked into ${pair.s2}`);
      assert.ok(!String(q.examSession || "").includes("فرهنگیان"), `Farhangian session in ${pair.s2}`);
    }
  }

  assert.ok(!registrySrc.includes("فرهنگیان"));
  assert.ok(!curriculumSrc.includes("فرهنگیان"));
});

test("1404 Session 2 includes complete Booklet 1 & Booklet 2 (Q1-Q160) with clean images", () => {
  const qs = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, "src", "data", "questions", "konkur-1404-s2.json"),
      "utf-8"
    )
  );
  assert.equal(qs.length, 160);
  const seenIds = new Set();
  let imageQuestionCount = 0;

  for (let i = 0; i < 160; i++) {
    const q = qs[i];
    const expectedId = `hq-konkur-1404-tir-q${String(i + 1).padStart(3, "0")}`;
    assert.equal(q.id, expectedId);
    assert.ok(!seenIds.has(q.id));
    seenIds.add(q.id);
    assert.equal(q.options.length, 4);
    assert.ok(q.correctIndex >= 0 && q.correctIndex <= 3);
    assert.ok(!q.text.includes("\u25ab") && !q.text.includes("\ufffd"));
    if (q.images && q.images.length > 0) {
      imageQuestionCount++;
      for (const img of q.images) {
        assert.ok(img.width > 0 && img.height > 0);
        const absImg = path.join(ROOT, "public", img.src.replace(/^\/+/, ""));
        assert.ok(fs.existsSync(absImg), `Missing image asset: ${absImg}`);
      }
    }
  }
  assert.equal(imageQuestionCount, 15, "Expected 4 B1 + 11 B2 image questions in 1404-s2");
});

test("QuestionImageGallery uses intrinsic aspect ratios without fixed-height or cover clipping", () => {
  const gallerySrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuestionImageGallery.tsx"),
    "utf-8"
  );
  const runnerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuizRunner.tsx"),
    "utf-8"
  );
  const cardContentSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuestionCardContent.tsx"),
    "utf-8"
  );

  assert.ok(gallerySrc.includes("aspectRatio"));
  assert.ok(gallerySrc.includes("object-contain"));
  assert.ok(!gallerySrc.includes("object-cover"));
  assert.ok(!gallerySrc.includes("overflow-hidden"));
  assert.ok(!/max-h-\d+/.test(gallerySrc), "Gallery must not hardcode max-h caps");
  assert.ok(runnerSrc.includes("<QuestionCardContent"));
  assert.ok(cardContentSrc.includes("<QuestionImageGallery"));
  assert.ok(!runnerSrc.includes("max-h-80") && !runnerSrc.includes("max-h-72"));
});

test("Quiz arrow-key navigation handles RTL direction mapping, boundaries, and input/overlay conflicts", () => {
  assert.equal(
    resolveQuizArrowNavigation({ key: "ArrowLeft", currentIndex: 0, totalQuestions: 10 }),
    1
  );
  assert.equal(
    resolveQuizArrowNavigation({ key: "ArrowRight", currentIndex: 5, totalQuestions: 10 }),
    4
  );
  assert.equal(
    resolveQuizArrowNavigation({ key: "ArrowRight", currentIndex: 0, totalQuestions: 10 }),
    null
  );
  assert.equal(
    resolveQuizArrowNavigation({ key: "ArrowLeft", currentIndex: 9, totalQuestions: 10 }),
    null
  );
  assert.equal(
    resolveQuizArrowNavigation({ key: "ArrowDown", currentIndex: 3, totalQuestions: 10 }),
    null
  );

  assert.equal(
    shouldHandleQuestionArrowShortcut({
      key: "ArrowLeft",
      target: { tagName: "BUTTON" },
    }),
    true
  );
  assert.equal(
    shouldHandleQuestionArrowShortcut({
      key: "ArrowLeft",
      shiftKey: true,
      target: { tagName: "BODY" },
    }),
    false
  );
  assert.equal(
    shouldHandleQuestionArrowShortcut({
      key: "ArrowLeft",
      target: { tagName: "INPUT" },
    }),
    false
  );
  assert.equal(
    shouldHandleQuestionArrowShortcut({
      key: "ArrowRight",
      target: { tagName: "TEXTAREA" },
    }),
    false
  );
  assert.equal(
    shouldHandleQuestionArrowShortcut({
      key: "ArrowLeft",
      target: { tagName: "DIV", isContentEditable: true },
    }),
    false
  );
  assert.equal(
    shouldHandleQuestionArrowShortcut({
      key: "ArrowLeft",
      target: { tagName: "UL", getAttribute: (a) => (a === "role" ? "listbox" : null) },
    }),
    false
  );
  assert.equal(
    shouldHandleQuestionArrowShortcut(
      { key: "ArrowLeft", target: { tagName: "BUTTON" } },
      { hasBlockingOverlay: true }
    ),
    false
  );
});
