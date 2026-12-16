import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import manifest from "../src/app/manifest.ts";
import robots from "../src/app/robots.ts";
import { runSchemaInit } from "../src/lib/db.ts";
import {
  collectBuildStaticAssets,
  readNextBuildId,
} from "../src/lib/offline-app-shell.ts";
import { handleCreateReportPost } from "../src/lib/student-api-handlers.ts";
import {
  collectOrphanedImageUrls,
  collectPackageImageUrls,
  computeOutboxBackoffMs,
  computePackageContentVersion,
  extractCssReferencedAssetUrls,
  extractNextStaticAssetUrlsFromHtml,
  isOfflinePackageReady,
  parseQuizRoutePathname,
  shouldExcludeUrlFromServiceWorkerCache,
  validateOfflinePackagePayload,
} from "../src/lib/offline-package-helpers.ts";

const ROOT = process.cwd();

test("Web App Manifest defines valid Persian RTL PWA metadata and existing icons", () => {
  const m = manifest();
  assert.equal(m.dir, "rtl");
  assert.equal(m.lang, "fa");
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, "/");
  assert.equal(m.theme_color, "#2563EB");
  assert.equal(m.background_color, "#F8FAFC");
  assert.ok(m.name && m.name.includes("هُنا کوئیز"));
  assert.ok(Array.isArray(m.icons) && m.icons.length >= 2);
  assert.ok(m.icons.some((i) => i.src === "/icon.png" && i.sizes === "192x192"));
  assert.ok(m.icons.some((i) => i.src === "/logo.png" && i.sizes === "256x256"));
  assert.ok(fs.existsSync(path.join(ROOT, "src", "app", "icon.png")));
  assert.ok(fs.existsSync(path.join(ROOT, "public", "logo.png")));
});

test("Service Worker enforces versioned caches, private exclusions, and no push features", () => {
  const swSrc = fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf-8");
  assert.ok(swSrc.includes("honaquiz-shell-"));
  assert.ok(swSrc.includes("honaquiz-static-"));
  assert.ok(swSrc.includes("honaquiz-images-"));
  assert.ok(swSrc.includes("/api/auth"));
  assert.ok(swSrc.includes("/api/student"));
  assert.ok(swSrc.includes("/api/admin"));
  assert.ok(swSrc.includes("/api/reports"));
  assert.ok(swSrc.includes("/offline/quiz"));
  assert.ok(swSrc.includes("/_next/image"));
  assert.ok(!swSrc.includes('addEventListener("push"'), "Must not include push notifications");
  assert.ok(!swSrc.includes("showNotification"), "Must not include push notifications");

  for (const excluded of [
    "/api/auth/session",
    "/api/student/sync",
    "/api/admin/stats",
    "/api/reports",
    "/api/visit",
    "/api/questions/search",
    "/api/offline/packages/logic-10-pkg-01",
    "/admin",
    "/profile",
  ]) {
    assert.equal(
      shouldExcludeUrlFromServiceWorkerCache(excluded),
      true,
      `Expected ${excluded} to be excluded from SW cache`
    );
  }
  assert.equal(shouldExcludeUrlFromServiceWorkerCache("/offline"), false);
  assert.equal(shouldExcludeUrlFromServiceWorkerCache("/subjects"), false);
});

test("Package asset collection, integrity hash validation, and incomplete-package guards work", () => {
  const sampleQuestions = [
    {
      id: "q1",
      subject: "economics",
      grade: 10,
      chapter: "فصل ۱",
      topic: "تولید",
      type: "official",
      source: "کنکور",
      text: "سؤال اول $x^2$",
      images: [
        {
          src: "/images/questions/konkur/1400/hq-konkur-1400-q125-1.webp",
          alt: "نمودار",
          width: 400,
          height: 300,
          placement: "question",
        },
        {
          src: "/api/question-images/abc123.png",
          alt: "توضیح",
          width: 300,
          height: 200,
          placement: "explanation",
        },
        {
          src: "/images/questions/konkur/1400/hq-konkur-1400-q125-1.webp",
          alt: "تکراری",
          width: 400,
          height: 300,
        },
      ],
      options: ["الف", "ب", "ج", "د"],
      correctIndex: 1,
      explanation: "توضیح",
      validationStatus: "verified",
    },
  ];

  const imgs = collectPackageImageUrls(sampleQuestions);
  assert.deepEqual(imgs, [
    "/images/questions/konkur/1400/hq-konkur-1400-q125-1.webp",
    "/api/question-images/abc123.png",
  ]);

  const version = computePackageContentVersion("economics-10-pkg-01", sampleQuestions);
  const validPayload = validateOfflinePackagePayload(
    {
      packageId: "economics-10-pkg-01",
      version,
      updatedAt: new Date().toISOString(),
      packageTitle: "آزمون شماره ۱",
      categoryTitle: "اقتصاد دهم",
      backHref: "/subjects/economics/10",
      kind: "practice",
      questionCount: 1,
      estimatedBytes: 1000,
      requiredImageUrls: imgs,
      questions: sampleQuestions,
    },
    "economics-10-pkg-01"
  );
  assert.equal(validPayload.ok, true);

  // Tampered version / incomplete payload must be rejected
  const tampered = validateOfflinePackagePayload(
    {
      packageId: "economics-10-pkg-01",
      version: "v1-deadbeef00000000",
      questions: sampleQuestions,
    },
    "economics-10-pkg-01"
  );
  assert.equal(tampered.ok, false);

  // Incomplete / unverified packages are never reported ready
  assert.equal(
    isOfflinePackageReady({
      packageId: "economics-10-pkg-01",
      version,
      updatedAt: "",
      packageTitle: "آزمون ۱",
      categoryTitle: "اقتصاد",
      backHref: "/subjects/economics/10",
      kind: "practice",
      questionCount: 1,
      estimatedBytes: 100,
      requiredImageUrls: imgs,
      status: "downloading",
      questions: sampleQuestions,
      shellAssetsCached: true,
      assetsVerified: false,
      downloadedAt: "",
      verifiedAt: null,
      byteSize: 0,
    }),
    false
  );

  assert.equal(
    isOfflinePackageReady({
      packageId: "economics-10-pkg-01",
      version,
      updatedAt: "",
      packageTitle: "آزمون ۱",
      categoryTitle: "اقتصاد",
      backHref: "/subjects/economics/10",
      kind: "practice",
      questionCount: 1,
      estimatedBytes: 100,
      requiredImageUrls: imgs,
      status: "ready",
      questions: sampleQuestions,
      shellAssetsCached: true,
      assetsVerified: true,
      downloadedAt: new Date().toISOString(),
      verifiedAt: new Date().toISOString(),
      byteSize: 1000,
    }),
    true
  );
});

test("HTML/CSS asset extraction, orphan image GC, quiz pathname parsing, and backoff", () => {
  const html = `
    <link rel="stylesheet" href="/_next/static/css/abc.css" />
    <script src="/_next/static/chunks/main.js"></script>
    <script src="/_next/static/chunks/main.js"></script>
  `;
  assert.deepEqual(extractNextStaticAssetUrlsFromHtml(html), [
    "/_next/static/css/abc.css",
    "/_next/static/chunks/main.js",
  ]);

  const css = `
    @font-face { src: url(../media/KaTeX_Main-Regular.woff2) format("woff2"); }
    @font-face { src: url('/_next/static/media/vazirmatn-400.woff2') format("woff2"); }
    .bg { background: url(data:image/png;base64,AAA); }
  `;
  assert.deepEqual(
    extractCssReferencedAssetUrls(css, "/_next/static/css/abc.css"),
    [
      "/_next/static/media/KaTeX_Main-Regular.woff2",
      "/_next/static/media/vazirmatn-400.woff2",
    ]
  );

  const orphans = collectOrphanedImageUrls({
    candidateUrls: ["/images/questions/a.webp", "/images/questions/shared.webp"],
    remainingPackages: [
      {
        packageId: "konkur-1400",
        status: "ready",
        requiredImageUrls: ["/images/questions/shared.webp"],
      },
    ],
    excludingPackageId: "economics-10-pkg-01",
  });
  assert.deepEqual(orphans, ["/images/questions/a.webp"]);

  assert.deepEqual(parseQuizRoutePathname("/quiz/konkur-1404-s2"), {
    packageId: "konkur-1404-s2",
    isReview: false,
  });
  assert.deepEqual(parseQuizRoutePathname("/quiz/math-stats-10-pkg-01/review"), {
    packageId: "math-stats-10-pkg-01",
    isReview: true,
  });
  assert.equal(parseQuizRoutePathname("/subjects/logic/10"), null);

  assert.ok(computeOutboxBackoffMs(0) < computeOutboxBackoffMs(1));
  assert.ok(computeOutboxBackoffMs(1) < computeOutboxBackoffMs(2));
});

test("Report API deduplicates retried offline outbox submissions by clientReportId", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-offline-report-"));
  const dbPath = path.join(tmpDir, "reports.db");
  const db = createClient({ url: `file:${dbPath}` });
  await runSchemaInit(db, { isLocalFile: true });

  try {
    const sampleQuestion = {
      id: "q-test-1",
      subject: "logic",
      grade: 10,
      chapter: "فصل ۱",
      topic: "تعریف",
      type: "original",
      source: "تألیفی",
      text: "تست",
      options: ["۱", "۲", "۳", "۴"],
      correctIndex: 0,
      explanation: "توضیح",
      validationStatus: "verified",
    };

    const deps = {
      getDb: async () => db,
      getQuestionById: async () => sampleQuestion,
      getSessionUser: async () => null,
    };

    const clientReportId = "offline-rpt-12345678";
    const makeReq = () =>
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientReportId,
          questionId: "q-test-1",
          packageId: "logic-10-pkg-01",
          category: "wrong_answer",
          reporterName: "آرش",
          visitorToken: "visitor-token-abcdef",
        }),
      });

    const res1 = await handleCreateReportPost(makeReq(), deps);
    assert.equal(res1.status, 201);
    const body1 = await res1.json();
    assert.equal(body1.ok, true);

    const res2 = await handleCreateReportPost(makeReq(), deps);
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.ok, true);
    assert.equal(body2.deduplicated, true);
    assert.equal(body2.id, body1.id);

    const countRes = await db.execute("SELECT COUNT(*) AS cnt FROM question_reports");
    assert.equal(Number(countRes.rows[0].cnt), 1);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("StudentAuthProvider preserves authenticated local storage when offline and clears stale owner on unauthenticated reconnect", () => {
  const providerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "StudentAuthProvider.tsx"),
    "utf-8"
  );
  assert.ok(providerSrc.includes("navigator.onLine === false"));
  assert.ok(providerSrc.includes("offlinePreservedOwnerId"));
  assert.ok(providerSrc.includes("effectiveStorageOwnerId"));
  assert.ok(providerSrc.includes("const nextSession = await update()"));
  assert.ok(providerSrc.includes("setReconcileNonce"));
});

test("collectBuildStaticAssets supports Next 16 build-manifest.json, Turbopack CSS chunks, and prerendered offline HTML", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-next-build-"));
  try {
    fs.writeFileSync(path.join(tmpDir, "BUILD_ID"), "build-16-test\n");
    fs.mkdirSync(path.join(tmpDir, "static", "chunks"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "static", "media"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "server", "app", "offline"), { recursive: true });

    fs.writeFileSync(path.join(tmpDir, "static", "chunks", "app-style.css"), "body{}");
    fs.writeFileSync(path.join(tmpDir, "static", "media", "KaTeX_Main.woff2"), "font");
    fs.writeFileSync(
      path.join(tmpDir, "build-manifest.json"),
      JSON.stringify({
        polyfillFiles: ["static/chunks/polyfills.js"],
        rootMainFiles: ["static/chunks/main-app.js"],
        pagesChunkGroupBootstrapParams: {
          "/offline/page": {
            otherChunks: ["static/chunks/offline-page.js"],
          },
          "/offline/quiz/page": {
            otherChunks: ["static/chunks/offline-quiz.js"],
          },
        },
      })
    );
    fs.writeFileSync(
      path.join(tmpDir, "server", "app", "offline.html"),
      '<link rel="stylesheet" href="/_next/static/chunks/app-style.css"/><script src="/_next/static/chunks/offline-runtime.js"></script>'
    );

    assert.equal(readNextBuildId(tmpDir), "build-16-test");
    const assets = collectBuildStaticAssets(tmpDir);
    assert.ok(assets.includes("/_next/static/chunks/polyfills.js"));
    assert.ok(assets.includes("/_next/static/chunks/main-app.js"));
    assert.ok(assets.includes("/_next/static/chunks/offline-page.js"));
    assert.ok(assets.includes("/_next/static/chunks/offline-quiz.js"));
    assert.ok(assets.includes("/_next/static/chunks/offline-runtime.js"));
    assert.ok(assets.includes("/_next/static/chunks/app-style.css"));
    assert.ok(assets.includes("/_next/static/media/KaTeX_Main.woff2"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("sw.js discovers Next static chunks and CSS fonts from cached HTML as serverless fallback", () => {
  const swSrc = fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf-8");
  assert.ok(swSrc.includes("precacheShellHtmlDependencies"));
  assert.ok(swSrc.includes("extractNextStaticAssetsFromHtml"));
  assert.ok(swSrc.includes("extractCssReferencedStaticAssets"));
});

test("robots.ts disallows private admin, profile, API, and session-only routes", () => {
  const config = robots();
  const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
  const disallow = rules.flatMap((r) =>
    Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : []
  );
  for (const required of ["/admin", "/profile", "/api/", "/offline/quiz", "/quiz/*/review"]) {
    assert.ok(disallow.includes(required), `Expected robots disallow to include ${required}`);
  }
});

test("QuestionFormModal image allowlist matches server image formats (no unsupported GIF)", () => {
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "admin", "QuestionFormModal.tsx"),
    "utf-8"
  );
  assert.equal(modalSrc.includes("image/gif"), false);
});
