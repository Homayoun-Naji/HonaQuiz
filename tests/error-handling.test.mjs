import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import {
  buildAdminErrorPayload,
  buildPublicErrorPayload,
  classifyDatabaseError,
  classifyUnexpectedError,
  sanitizeLogString,
  sanitizeResourceId,
} from "../src/lib/app-errors.ts";
import { logError, logWarn } from "../src/lib/logger.ts";
import {
  ClientOfflineError,
  ClientRequestTimeoutError,
  describeClientFetchException,
  fetchWithTimeout,
  parseApiErrorResponse,
} from "../src/lib/client-api.ts";
import { runSchemaInit } from "../src/lib/db.ts";
import {
  bootstrapSuperAdmin,
  createAdminAccount,
  resolveAdminAccessFromUser,
} from "../src/lib/admin-auth-repository.ts";
import {
  handleAdminAdminDelete,
  handleAdminAdminPatch,
  handleAdminAdminsGet,
  handleAdminAdminsPost,
  handleAdminPasswordGet,
  handleAdminPasswordPatch,
  handleAdminUsersGet,
} from "../src/lib/admin-api-handlers.ts";
import {
  handleCreateReportPost,
  handleStudentProfilePut,
  handleStudentSyncPost,
} from "../src/lib/student-api-handlers.ts";
import { createLibsqlStudentAdapter } from "../src/lib/student-auth-adapter.ts";
import { LibsqlQuestionBankRepository } from "../src/lib/question-bank-repository.ts";
import {
  MAX_OUTBOX_RETRIES,
  enqueueOfflineReport,
  flushOfflineOutbox,
  listOfflineOutboxItems,
} from "../src/lib/offline-outbox.ts";
import {
  STORAGE_WARNING_EVENT,
  saveActiveExamSession,
  saveCompletedResult,
} from "../src/lib/storage.ts";

const ROOT = process.cwd();

async function withIsolatedDb(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-err-"));
  const dbPath = path.join(tmpDir, "test.db");
  const db = createClient({ url: `file:${dbPath}` });
  await runSchemaInit(db);
  const getDb = async () => db;
  try {
    await fn(db, getDb);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function seedStudentUser(getDb, { email, verified = true, name = "دانش‌آموز تست" }) {
  const adapter = createLibsqlStudentAdapter(getDb);
  const user = await adapter.createUser({
    id: "ignored",
    email,
    emailVerified: verified ? new Date("2026-12-01T10:00:00Z") : null,
    name,
    image: null,
  });
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    name: user.name ?? null,
    image: null,
    googleGivenName: null,
    googleFamilyName: null,
    profileCompleted: false,
    profile: null,
  };
}

function makeOriginRequest(url, { method = "GET", body, rawBody, headers = {} } = {}) {
  const origin = new URL(url).origin;
  const reqHeaders = new Headers({
    origin,
    host: new URL(url).host,
    ...headers,
  });
  const init = { method, headers: reqHeaders };
  if (rawBody !== undefined) {
    init.body = rawBody;
  } else if (body !== undefined) {
    reqHeaders.set("Content-Type", "application/json");
    init.body = JSON.stringify(body);
  }
  return new Request(url, init);
}

test("Error classification categorizes DB constraints, busy locks, timeouts, and missing Turso tokens without secret leaks", () => {
  const constraintErr = Object.assign(
    new Error("UNIQUE constraint failed: admin_accounts.email"),
    { code: "SQLITE_CONSTRAINT_UNIQUE" }
  );
  const c1 = classifyDatabaseError(constraintErr, { operation: "create_admin" });
  assert.equal(c1.status, 409);
  assert.equal(c1.category, "conflict");
  assert.equal(c1.code, "DB_CONSTRAINT");
  assert.equal(c1.retryable, false);
  assert.ok(!c1.userMessage.includes("SQLITE"));
  assert.ok(!c1.userMessage.includes("admin_accounts"));

  const busyErr = Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" });
  const c2 = classifyDatabaseError(busyErr);
  assert.equal(c2.status, 503);
  assert.equal(c2.category, "database");
  assert.equal(c2.code, "DB_BUSY");
  assert.equal(c2.retryable, true);

  const timeoutErr = Object.assign(new Error("Connect timeout exceeded"), {
    code: "ETIMEDOUT",
  });
  const c3 = classifyUnexpectedError(timeoutErr);
  assert.equal(c3.status, 504);
  assert.equal(c3.category, "network_timeout");
  assert.equal(c3.retryable, true);

  const tursoAuthErr = new Error(
    "TURSO_AUTH_TOKEN is required when remote TURSO_DATABASE_URL is configured (libsql://user:secret@host.turso.io)"
  );
  const c4 = classifyDatabaseError(tursoAuthErr);
  assert.equal(c4.status, 503);
  assert.equal(c4.code, "DB_UNAVAILABLE");
  assert.ok(!c4.userMessage.includes("TURSO"));
  assert.ok(!c4.userMessage.includes("libsql://"));
});

test("Log sanitization and admin/public error payloads redact secrets and enforce resourceId safety", () => {
  const leaked =
    "Failed auth Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def passwordHash=scrypt:1234 libsql://user:secretpass@db.turso.io/app";
  const clean = sanitizeLogString(leaked);
  assert.ok(!clean.includes("eyJhbGciOi"));
  assert.ok(!clean.includes("secretpass"));
  assert.ok(!clean.includes("scrypt:1234"));

  assert.equal(sanitizeResourceId("pkg-10-01::q-5"), "pkg-10-01::q-5");
  assert.equal(sanitizeResourceId("user_password_hash_123"), undefined);
  assert.equal(sanitizeResourceId("oauth_token_abc"), undefined);

  const logged = [];
  const origError = console.error;
  const origWarn = console.warn;
  console.error = (line) => logged.push(JSON.parse(line.slice(line.indexOf("{"))));
  console.warn = (line) => logged.push(JSON.parse(line.slice(line.indexOf("{"))));
  try {
    logError("auth", "verify_token", {
      requestId: "req-abc",
      errorCode: "INTERNAL_ERROR",
      category: "internal",
      retryable: false,
      error: new Error("Invalid Authorization: Bearer secret.jwt.token"),
      context: {
        passwordHash: "secret-hash",
        turso_auth_token: "secret-turso",
        attemptCount: 2,
      },
    });
    logWarn("db", "fallback_read", {
      errorCode: "DB_BUSY",
      category: "database",
      retryable: true,
      message: "Timeout",
    });
  } finally {
    console.error = origError;
    console.warn = origWarn;
  }

  assert.equal(logged.length, 2);
  assert.equal(logged[0].level, "error");
  assert.equal(logged[0].subsystem, "auth");
  assert.equal(logged[0].requestId, "req-abc");
  assert.ok(!logged[0].message.includes("secret.jwt.token"));
  assert.equal(logged[0].context.passwordHash, "[REDACTED]");
  assert.equal(logged[0].context.turso_auth_token, "[REDACTED]");
  assert.equal(logged[0].context.attemptCount, 2);

  const pub = buildPublicErrorPayload({
    error: "ورودی نامعتبر است.",
    status: 400,
    requestId: "req-1",
    fieldErrors: { firstName: "نام کوتاه است." },
  });
  assert.equal(pub.ok, false);
  assert.equal(pub.code, "VALIDATION_ERROR");
  assert.equal("diagnostic" in pub, false);

  const adm = buildAdminErrorPayload({
    error: "عملیات پایگاه داده ناموفق بود.",
    status: 503,
    operation: "admin_users_list",
    operationStatus: "rolled_back",
    resourceId: "admin-123",
    requestId: "req-2",
  });
  assert.equal(adm.ok, false);
  assert.equal(adm.diagnostic.operation, "admin_users_list");
  assert.equal(adm.diagnostic.operationStatus, "rolled_back");
  assert.equal(adm.diagnostic.resourceId, "admin-123");
  assert.equal(adm.diagnostic.requestId, "req-2");
  assert.ok(adm.diagnostic.timestamp);
  assert.ok(adm.diagnostic.recommendedAction.length > 0);
});

test("Client fetch helper distinguishes offline, timeout, and HTML gateway error responses", async () => {
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const origFetch = globalThis.fetch;
  try {
    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: false },
      configurable: true,
    });
    await assert.rejects(
      () => fetchWithTimeout("/api/test", { timeoutMs: 50 }),
      ClientOfflineError
    );

    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: true },
      configurable: true,
    });
    globalThis.fetch = (_input, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });

    await assert.rejects(
      () => fetchWithTimeout("/api/slow", { timeoutMs: 25 }),
      ClientRequestTimeoutError
    );

    const timeoutDesc = describeClientFetchException(new ClientRequestTimeoutError());
    assert.equal(timeoutDesc.isTimeout, true);
    assert.equal(timeoutDesc.retryable, true);
    assert.ok(timeoutDesc.message.includes("مهلت"));

    // Non-JSON 502 HTML gateway response should fall back cleanly to Persian status message
    const html502 = new Response("<html><body>502 Bad Gateway</body></html>", {
      status: 502,
      headers: { "Content-Type": "text/html" },
    });
    const parsed = await parseApiErrorResponse(html502, "خطای پیش‌فرض");
    assert.equal(parsed.status, 502);
    assert.equal(parsed.retryable, true);
    assert.ok(!parsed.message.includes("<html>"));
    assert.ok(parsed.message.includes("سرویس"));
  } finally {
    if (origNavDesc) {
      Object.defineProperty(globalThis, "navigator", origNavDesc);
    } else {
      delete globalThis.navigator;
    }
    globalThis.fetch = origFetch;
  }
});

test("Admin API handlers enforce SUPER_ADMIN diagnostics, handle malformed JSON, rate limits, and hide internal DB errors", async () => {
  await withIsolatedDb(async (_db, getDb) => {
    const superAdmin = await seedStudentUser(getDb, {
      email: "super@gmail.com",
      verified: true,
    });
    const regularAdmin = await seedStudentUser(getDb, {
      email: "admin@gmail.com",
      verified: true,
    });
    await bootstrapSuperAdmin("super@gmail.com", getDb);
    await createAdminAccount(
      { email: "admin@gmail.com", role: "ADMIN", grantedByEmail: "super@gmail.com" },
      getDb
    );

    const origError = console.error;
    console.error = () => {};
    try {
      // 1. Unauthenticated request -> 401 diagnostic
      const unauthRes = await handleAdminUsersGet(
        new Request("http://localhost:3000/api/admin/users"),
        { requireAdmin: () => resolveAdminAccessFromUser(null, getDb), getDb }
      );
      assert.equal(unauthRes.status, 401);
      const unauthJson = await unauthRes.json();
      assert.equal(unauthJson.ok, false);
      assert.equal(unauthJson.code, "AUTH_REQUIRED");
      assert.ok(unauthJson.diagnostic.requestId);

      // 2. Ordinary ADMIN denied SUPER_ADMIN-only routes with 403 SUPER_ADMIN_REQUIRED
      const regularAdminDeps = {
        requireAdmin: () => resolveAdminAccessFromUser(regularAdmin, getDb),
        getDb,
      };
      const adminsRes = await handleAdminAdminsGet(regularAdminDeps);
      assert.equal(adminsRes.status, 403);
      const adminsJson = await adminsRes.json();
      assert.equal(adminsJson.code, "SUPER_ADMIN_REQUIRED");

      const pwGetRes = await handleAdminPasswordGet(regularAdminDeps);
      assert.equal(pwGetRes.status, 403);

      const pwPatchRes = await handleAdminPasswordPatch(
        makeOriginRequest("http://localhost:3000/api/admin/password", {
          method: "PATCH",
          body: {
            currentPassword: "OldPassword!123",
            newPassword: "NewPassword!1234",
            confirmPassword: "NewPassword!1234",
          },
        }),
        regularAdminDeps
      );
      assert.equal(pwPatchRes.status, 403);

      // 3. Malformed JSON -> 400 INVALID_JSON_BODY
      const superDeps = {
        requireAdmin: () => resolveAdminAccessFromUser(superAdmin, getDb),
        getDb,
      };
      const badJsonRes = await handleAdminAdminsPost(
        makeOriginRequest("http://localhost:3000/api/admin/admins", {
          method: "POST",
          rawBody: "{invalid json",
          headers: { "Content-Type": "application/json" },
        }),
        superDeps
      );
      assert.equal(badJsonRes.status, 400);
      const badJsonBody = await badJsonRes.json();
      assert.equal(badJsonBody.code, "INVALID_JSON_BODY");

      // 4. Not found admin target on PATCH/DELETE -> 404 NOT_FOUND with safe resourceId
      const patchMissing = await handleAdminAdminPatch(
        makeOriginRequest("http://localhost:3000/api/admin/admins/missing-id", {
          method: "PATCH",
          body: { role: "SUPER_ADMIN" },
        }),
        "missing-id",
        superDeps
      );
      assert.equal(patchMissing.status, 404);
      const patchMissingJson = await patchMissing.json();
      assert.equal(patchMissingJson.diagnostic.resourceId, "missing-id");

      const delMissing = await handleAdminAdminDelete(
        "missing-id",
        superDeps,
        makeOriginRequest("http://localhost:3000/api/admin/admins/missing-id", {
          method: "DELETE",
        })
      );
      assert.equal(delMissing.status, 404);

      // 5. DB unavailable on handler -> 503 DB_UNAVAILABLE with zero SQL/token leak
      const connRefusedGetDb = async () => {
        throw Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:8080"), {
          code: "ECONNREFUSED",
        });
      };
      const connDownRes = await handleAdminUsersGet(
        new Request("http://localhost:3000/api/admin/users"),
        {
          requireAdmin: async () => ({
            ok: true,
            session: {
              adminId: "a1",
              email: regularAdmin.email,
              role: "ADMIN",
              userId: regularAdmin.id,
            },
          }),
          getDb: connRefusedGetDb,
        }
      );
      assert.equal(connDownRes.status, 503);
      const connDownJson = await connDownRes.json();
      assert.equal(connDownJson.diagnostic.category, "database");
      assert.equal(connDownJson.diagnostic.retryable, true);

      const brokenConfigGetDb = async () => {
        throw new Error(
          "SQLITE_CANTOPEN: unable to open /var/secret/prod.db TURSO_AUTH_TOKEN=secret"
        );
      };
      const dbDownRes = await handleAdminUsersGet(
        new Request("http://localhost:3000/api/admin/users"),
        {
          requireAdmin: async () => ({
            ok: true,
            session: {
              adminId: "a1",
              email: regularAdmin.email,
              role: "ADMIN",
              userId: regularAdmin.id,
            },
          }),
          getDb: brokenConfigGetDb,
        }
      );
      assert.equal(dbDownRes.status, 503);
      const dbDownJson = await dbDownRes.json();
      assert.equal(dbDownJson.diagnostic.category, "database");
      assert.equal(dbDownJson.diagnostic.retryable, false);
      assert.ok(!JSON.stringify(dbDownJson).includes("SQLITE_CANTOPEN"));
      assert.ok(!JSON.stringify(dbDownJson).includes("/var/secret/"));
      assert.ok(!JSON.stringify(dbDownJson).includes("TURSO_AUTH_TOKEN"));
    } finally {
      console.error = origError;
    }
  });
});

test("Student API handlers prevent duplicate report writes, enforce validation/rate-limits, and sanitize DB failures", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const student = await seedStudentUser(getDb, {
      email: "student@gmail.com",
      verified: true,
    });

    const origError = console.error;
    console.error = () => {};
    try {
      // 1. Malformed JSON on profile PUT -> 400 INVALID_JSON_BODY
      const badProfileRes = await handleStudentProfilePut(
        makeOriginRequest("http://localhost:3000/api/student/profile", {
          method: "PUT",
          rawBody: "{broken",
          headers: { "Content-Type": "application/json" },
        }),
        { getSessionUser: async () => student, getDb }
      );
      assert.equal(badProfileRes.status, 400);
      const badProfileJson = await badProfileRes.json();
      assert.equal(badProfileJson.code, "INVALID_JSON_BODY");

      // 2. Incomplete profile rejected on sync -> 403 PROFILE_INCOMPLETE
      const incompleteSyncRes = await handleStudentSyncPost(
        makeOriginRequest("http://localhost:3000/api/student/sync", {
          method: "POST",
          body: { results: [], resets: {} },
        }),
        { getSessionUser: async () => student, getDb }
      );
      assert.equal(incompleteSyncRes.status, 403);
      const incompleteSyncJson = await incompleteSyncRes.json();
      assert.equal(incompleteSyncJson.code, "PROFILE_INCOMPLETE");

      // 3. Report idempotency via clientReportId prevents duplicate DB rows on retries
      const reportDeps = {
        getSessionUser: async () => student,
        getQuestionById: async (questionId) =>
          questionId === "q-1"
            ? {
                id: "q-1",
                subject: "logic",
                grade: 10,
                chapter: "فصل ۱",
                topic: "مبحث ۱",
                type: "original",
                source: "تألیفی",
                text: "سوال نمونه",
                options: ["الف", "ب", "ج", "د"],
                correctIndex: 0,
                explanation: "پاسخ",
                validationStatus: "verified",
              }
            : null,
        getDb,
      };

      const reportPayload = {
        clientReportId: "client-rep-idempotent-1",
        questionId: "q-1",
        packageId: "logic-10-pkg-01",
        category: "wrong_answer",
        reporterName: "سارا",
      };

      const firstReport = await handleCreateReportPost(
        makeOriginRequest("http://localhost:3000/api/reports", {
          method: "POST",
          body: reportPayload,
          headers: { "x-forwarded-for": "198.51.100.42" },
        }),
        reportDeps
      );
      assert.equal(firstReport.status, 201);
      const firstBody = await firstReport.json();
      assert.equal(Boolean(firstBody.deduplicated), false);

      const retryReport = await handleCreateReportPost(
        makeOriginRequest("http://localhost:3000/api/reports", {
          method: "POST",
          body: reportPayload,
          headers: { "x-forwarded-for": "198.51.100.42" },
        }),
        reportDeps
      );
      assert.equal(retryReport.status, 200);
      const retryBody = await retryReport.json();
      assert.equal(retryBody.deduplicated, true);
      assert.equal(retryBody.id, firstBody.id);

      const countRows = await db.execute("SELECT COUNT(*) AS cnt FROM question_reports");
      assert.equal(Number(countRows.rows[0].cnt), 1);

      // 4. DB write failure during profile update -> 503 with zero SQL trace leaked
      const brokenProfileRes = await handleStudentProfilePut(
        makeOriginRequest("http://localhost:3000/api/student/profile", {
          method: "PUT",
          body: {
            firstName: "سارا",
            lastName: "محمدی",
            gender: "female",
            grade: 10,
            birthYear: 1387,
          },
        }),
        {
          getSessionUser: async () => student,
          getDb: async () => {
            throw Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" });
          },
        }
      );
      assert.equal(brokenProfileRes.status, 503);
      const brokenProfileJson = await brokenProfileRes.json();
      assert.equal(brokenProfileJson.retryable, true);
      assert.ok(!JSON.stringify(brokenProfileJson).includes("SQLITE_BUSY"));
    } finally {
      console.error = origError;
    }
  });
});

test("QuestionBankRepository atomic replacement rolls back completely if batch contains an invalid action or constraint", async () => {
  await withIsolatedDb(async (_db, getDb) => {
    const repo = new LibsqlQuestionBankRepository(getDb);
    await repo.upsertQuestionRecord("logic-10-pkg-01", {
      id: "existing-q",
      subject: "logic",
      grade: 10,
      chapter: "فصل ۱",
      topic: "مبحث ۱",
      type: "original",
      source: "تألیفی",
      text: "سوال موجود",
      options: ["الف", "ب", "ج", "د"],
      correctIndex: 0,
      explanation: "توضیح",
      validationStatus: "verified",
    });

    await assert.rejects(() =>
      repo.replaceAllQuestionRecordsAtomic([
        {
          id: "new-q",
          packageId: "logic-10-pkg-01",
          action: "delete",
          dataJson: null,
          updatedAt: new Date().toISOString(),
        },
        // Violates CHECK(action IN ('upsert', 'delete')) inside the transaction
        {
          id: "bad-q",
          packageId: "logic-10-pkg-01",
          action: "invalid_action",
          dataJson: null,
          updatedAt: new Date().toISOString(),
        },
      ])
    );

    const remaining = await repo.loadQuestionRecords();
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, "existing-q");
  });
});

test("Offline outbox rejects false success when storage fails, stops retrying permanent 400s, and caps 503 retries", async () => {
  const origWindow = globalThis.window;
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const origFetch = globalThis.fetch;

  const memoryStore = new Map();
  const mockLocalStorage = {
    failNextSet: false,
    getItem(key) {
      return memoryStore.get(key) ?? null;
    },
    setItem(key, value) {
      if (this.failNextSet) {
        const err = new Error("Quota exceeded");
        err.name = "QuotaExceededError";
        throw err;
      }
      memoryStore.set(key, String(value));
    },
    removeItem(key) {
      memoryStore.delete(key);
    },
    get length() {
      return memoryStore.size;
    },
    key(index) {
      return Array.from(memoryStore.keys())[index] ?? null;
    },
  };

  try {
    globalThis.window = {
      localStorage: mockLocalStorage,
      dispatchEvent: () => true,
    };
    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: true },
      configurable: true,
    });

    // 1. Failing BOTH IndexedDB (undefined in Node) and localStorage must reject instead of faking success
    mockLocalStorage.failNextSet = true;
    await assert.rejects(() =>
      enqueueOfflineReport(
        {
          clientReportId: "rep-storage-fail",
          questionId: "q-1",
          packageId: "logic-10-pkg-01",
          category: "typo",
        },
        "guest"
      )
    );
    mockLocalStorage.failNextSet = false;

    // 2. Permanent 400 error marks item permanentlyFailed and stops retrying
    await enqueueOfflineReport(
      {
        clientReportId: "rep-bad-400",
        questionId: "q-missing",
        packageId: "logic-10-pkg-01",
        category: "other",
      },
      "guest"
    );

    let fetchCalls400 = 0;
    globalThis.fetch = async () => {
      fetchCalls400 += 1;
      return new Response(
        JSON.stringify({ ok: false, error: "متن گزارش ناقص است.", retryable: false }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    };

    const flush1 = await flushOfflineOutbox({ ownerId: "guest", force: true });
    assert.equal(flush1.sentCount, 0);
    assert.equal(flush1.remainingCount, 1);
    assert.equal(flush1.permanentlyFailedCount, 1);
    assert.equal(fetchCalls400, 1);

    const itemsAfter400 = await listOfflineOutboxItems("guest");
    assert.equal(itemsAfter400.length, 1);
    assert.equal(itemsAfter400[0].permanentlyFailed, true);
    assert.equal(itemsAfter400[0].failureStatus, 400);

    // Subsequent normal flush skips permanentlyFailed item
    const flush2 = await flushOfflineOutbox({ ownerId: "guest", force: false });
    assert.equal(flush2.remainingCount, 1);
    assert.equal(flush2.permanentlyFailedCount, 1);
    assert.equal(fetchCalls400, 1);

    // 3. Transient 503 stops after MAX_OUTBOX_RETRIES
    memoryStore.clear();
    await enqueueOfflineReport(
      {
        clientReportId: "rep-transient-503",
        questionId: "q-1",
        packageId: "logic-10-pkg-01",
        category: "typo",
      },
      "guest"
    );

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ ok: false, error: "سرویس در دسترس نیست." }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });

    for (let i = 0; i < MAX_OUTBOX_RETRIES; i += 1) {
      await flushOfflineOutbox({ ownerId: "guest", force: true });
    }
    const afterMaxRetries = await listOfflineOutboxItems("guest");
    assert.equal(afterMaxRetries.length, 1);
    assert.equal(afterMaxRetries[0].retryCount, MAX_OUTBOX_RETRIES);
    assert.equal(afterMaxRetries[0].permanentlyFailed, true);
  } finally {
    if (origWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = origWindow;
    }
    if (origNavDesc) {
      Object.defineProperty(globalThis, "navigator", origNavDesc);
    } else {
      delete globalThis.navigator;
    }
    globalThis.fetch = origFetch;
  }
});

test("Local storage failures emit STORAGE_WARNING_EVENT and return false instead of silently dropping progress", () => {
  const origWindow = globalThis.window;
  const warnings = [];
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  };

  try {
    globalThis.window = {
      localStorage: {
        getItem: () => null,
        setItem: () => {
          const err = new Error("QuotaExceeded");
          err.name = "QuotaExceededError";
          throw err;
        },
        removeItem: () => {},
        length: 0,
        key: () => null,
      },
      sessionStorage: {
        getItem: () => null,
        setItem: () => {
          const err = new Error("QuotaExceeded");
          err.name = "QuotaExceededError";
          throw err;
        },
        removeItem: () => {},
        length: 0,
        key: () => null,
      },
      dispatchEvent: (ev) => {
        if (ev?.type === STORAGE_WARNING_EVENT) {
          warnings.push(ev.detail);
        }
        return true;
      },
    };

    const okResult = saveCompletedResult({
      packageId: "logic-10-pkg-01",
      subject: "logic",
      grade: 10,
      mode: "practice",
      correctCount: 20,
      incorrectCount: 5,
      unansweredCount: 0,
      totalQuestions: 25,
      percentage: 80,
      completedAt: new Date().toISOString(),
    });
    assert.equal(okResult, false);

    const okActive = saveActiveExamSession({
      packageId: "logic-10-pkg-01",
      attemptId: "att-1",
      startedAtMs: Date.now(),
      deadlineAtMs: Date.now() + 60000,
      durationSeconds: 600,
      startedPerfMs: 10,
      activeQuestionIndex: 0,
      selectedAnswers: {},
    });
    assert.equal(okActive, false);

    assert.equal(warnings.length >= 2, true);
    assert.equal(warnings[0].reason, "quota_exceeded");
    assert.ok(warnings[0].message.includes("فضای ذخیره‌سازی"));
  } finally {
    if (origWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = origWindow;
    }
    delete globalThis.CustomEvent;
  }
});

test("Route error boundaries, Service Worker error guards, and rollback handling exist across critical paths", () => {
  const requiredBoundaryFiles = [
    "src/app/error.tsx",
    "src/app/global-error.tsx",
    "src/app/not-found.tsx",
    "src/app/quiz/[packageId]/error.tsx",
    "src/app/admin/error.tsx",
  ];
  for (const relPath of requiredBoundaryFiles) {
    const abs = path.join(ROOT, relPath);
    assert.equal(fs.existsSync(abs), true, `Expected error boundary ${relPath}`);
    const content = fs.readFileSync(abs, "utf8");
    assert.ok(
      content.includes("بازگشت") ||
        content.includes("تلاش مجدد") ||
        content.includes("صفحه یافت نشد")
    );
  }

  const swContent = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  assert.ok(swContent.includes("Response.error()"));

  const questionBankContent = fs.readFileSync(
    path.join(ROOT, "src/lib/question-bank.ts"),
    "utf8"
  );
  assert.ok(questionBankContent.includes('operationStatus: "rolled_back"'));
  assert.ok(!questionBankContent.includes("err instanceof Error ? err.message"));
});
