import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import nextConfig from "../next.config.ts";
import {
  ADMIN_LOGIN_EMAIL_MAX_ATTEMPTS,
  extractClientIpFromHeaders,
} from "../src/lib/auth-rate-limit.ts";
import {
  authenticateSuperAdminWithPassword,
  bootstrapSuperAdmin,
  createAdminAccount,
  resolveAdminAccessFromUser,
  setupSuperAdminPassword,
} from "../src/lib/admin-auth-repository.ts";
import {
  handleAdminAdminDelete,
  handleAdminAdminPatch,
  handleAdminAdminsPost,
  handleAdminPasswordPatch,
  handleAdminPasswordPost,
} from "../src/lib/admin-api-handlers.ts";
import { runSchemaInit } from "../src/lib/db.ts";
import {
  computePackageContentVersion,
  validateOfflinePackagePayload,
} from "../src/lib/offline-package-helpers.ts";
import { verifySameOriginMutationRequest } from "../src/lib/request-security.ts";
import {
  clearUserScopedStorageOnSignOut,
} from "../src/lib/storage.ts";
import {
  handleCreateReportPost,
  handleStudentProfilePut,
  handleStudentProgressResetPost,
  handleStudentSyncPost,
} from "../src/lib/student-api-handlers.ts";
import {
  ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS,
  createDatabaseSessionWithMethod,
  createLibsqlStudentAdapter,
} from "../src/lib/student-auth-adapter.ts";
import { createStudentAuthConfig } from "../src/lib/student-auth-config.ts";
import { recordGoogleSignInMetadata } from "../src/lib/student-profile-repository.ts";

const VALID_PW = "StrongAuditKey!2026";

async function withIsolatedDb(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-sec-audit-"));
  const dbPath = path.join(tmpDir, "sec.db");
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

async function createVerifiedUser(getDb, email) {
  const adapter = createLibsqlStudentAdapter(getDb);
  const user = await adapter.createUser({
    id: "ignored",
    email,
    emailVerified: new Date("2026-12-01T10:00:00Z"),
    name: "تست امنیت",
    image: null,
  });
  await adapter.linkAccount({
    userId: user.id,
    type: "oidc",
    provider: "google",
    providerAccountId: `sub-${email}`,
  });
  await recordGoogleSignInMetadata(
    {
      userId: user.id,
      email,
      emailVerified: true,
      googleName: "تست امنیت",
    },
    getDb
  );
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    name: user.name ?? null,
    image: null,
    googleGivenName: null,
    googleFamilyName: null,
    profileCompleted: true,
    profile: {
      firstName: "تست",
      lastName: "امنیت",
      gender: "male",
      grade: 12,
      birthYear: null,
    },
  };
}

test("Concurrent brute-force burst cannot exceed rate-limit slot count before scrypt", async () => {
  await withIsolatedDb(async (_db, getDb) => {
    const boot = await bootstrapSuperAdmin("burst.super@gmail.com", getDb);
    assert.equal(boot.ok, true);
    const superUser = await createVerifiedUser(getDb, "burst.super@gmail.com");
    const setupRes = await setupSuperAdminPassword(
      {
        adminId: boot.admin.id,
        userId: superUser.id,
        email: boot.admin.email,
        newPassword: VALID_PW,
        confirmPassword: VALID_PW,
      },
      getDb
    );
    assert.equal(setupRes.ok, true);

    const baseMs = 1_700_500_000_000;
    const attempts = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        authenticateSuperAdminWithPassword(
          {
            email: "burst.super@gmail.com",
            password: `WrongBurstPass!${idx}`,
            clientIp: `198.51.100.${10 + idx}`,
          },
          getDb,
          baseMs
        )
      )
    );

    const invalidCount = attempts.filter(
      (r) => !r.ok && r.code === "INVALID_CREDENTIALS"
    ).length;
    const rateLimitedCount = attempts.filter(
      (r) => !r.ok && r.code === "RATE_LIMITED"
    ).length;

    assert.ok(
      invalidCount < ADMIN_LOGIN_EMAIL_MAX_ATTEMPTS,
      `Expected fewer than ${ADMIN_LOGIN_EMAIL_MAX_ATTEMPTS} non-limited failures, got ${invalidCount}`
    );
    assert.ok(
      rateLimitedCount >= 12 - ADMIN_LOGIN_EMAIL_MAX_ATTEMPTS,
      `Expected remaining concurrent burst requests to be rate-limited, got ${rateLimitedCount}`
    );
  });
});

test("extractClientIpFromHeaders resists forged leftmost X-Forwarded-For values", () => {
  assert.equal(
    extractClientIpFromHeaders(
      new Headers({
        "x-forwarded-for": "1.1.1.1, 203.0.113.42",
      })
    ),
    "203.0.113.42"
  );
  assert.equal(
    extractClientIpFromHeaders(
      new Headers({
        "x-forwarded-for": "1.1.1.1, 2.2.2.2",
        "x-real-ip": "198.51.100.77",
      })
    ),
    "198.51.100.77"
  );
  assert.equal(
    extractClientIpFromHeaders(
      new Headers({
        "x-forwarded-for": "1.1.1.1",
        "x-real-ip": "198.51.100.77",
        "x-vercel-forwarded-for": "192.0.2.88",
      })
    ),
    "192.0.2.88"
  );
});

test("Credentials sessions are blocked for non-SUPER_ADMIN and invalidated if privilege is revoked", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const boot = await bootstrapSuperAdmin("owner.sec@gmail.com", getDb);
    const superUser = await createVerifiedUser(getDb, "owner.sec@gmail.com");
    await setupSuperAdminPassword(
      {
        adminId: boot.admin.id,
        userId: superUser.id,
        email: boot.admin.email,
        newPassword: VALID_PW,
        confirmPassword: VALID_PW,
      },
      getDb
    );

    const ordinaryRes = await createAdminAccount(
      {
        email: "staff.sec@gmail.com",
        role: "ADMIN",
        grantedByEmail: "owner.sec@gmail.com",
      },
      getDb
    );
    assert.equal(ordinaryRes.ok, true);
    const staffUser = await createVerifiedUser(getDb, "staff.sec@gmail.com");
    const studentUser = await createVerifiedUser(getDb, "student.sec@gmail.com");

    const expires = new Date(
      Date.now() + ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS * 1000
    );

    await assert.rejects(() =>
      createDatabaseSessionWithMethod(
        {
          sessionToken: "forged-staff-cred",
          userId: staffUser.id,
          expires,
          authMethod: "credentials",
        },
        getDb
      )
    );

    await assert.rejects(() =>
      createDatabaseSessionWithMethod(
        {
          sessionToken: "forged-student-cred",
          userId: studentUser.id,
          expires,
          authMethod: "credentials",
        },
        getDb
      )
    );

    // Even if a credentials session already existed when SUPER_ADMIN is demoted in DB,
    // getSessionAndUser must reject and purge it immediately.
    await createDatabaseSessionWithMethod(
      {
        sessionToken: "live-super-cred",
        userId: superUser.id,
        expires,
        authMethod: "credentials",
      },
      getDb
    );

    const adapter = createLibsqlStudentAdapter(getDb);
    assert.ok(await adapter.getSessionAndUser("live-super-cred"));

    await db.execute({
      sql: "UPDATE admin_accounts SET role = 'ADMIN', password_hash = NULL WHERE id = ?",
      args: [boot.admin.id],
    });

    assert.equal(await adapter.getSessionAndUser("live-super-cred"), null);
    const leftover = await db.execute({
      sql: "SELECT session_token FROM student_sessions WHERE session_token = ?",
      args: ["live-super-cred"],
    });
    assert.equal(leftover.rows.length, 0);
  });
});

test("Same-origin CSRF defense blocks cross-origin and mismatched-Origin mutations across admin and student APIs", async () => {
  await withIsolatedDb(async (_db, getDb) => {
    const boot = await bootstrapSuperAdmin("csrf.super@gmail.com", getDb);
    const superUser = await createVerifiedUser(getDb, "csrf.super@gmail.com");

    assert.equal(
      verifySameOriginMutationRequest(
        new Request("https://honaquiz.ir/api/admin/admins", {
          method: "POST",
          headers: {
            host: "honaquiz.ir",
            origin: "https://honaquiz.ir",
            "sec-fetch-site": "same-origin",
          },
        })
      ).ok,
      true
    );

    assert.equal(
      verifySameOriginMutationRequest(
        new Request("https://honaquiz.ir/api/admin/admins", {
          method: "POST",
          headers: {
            host: "honaquiz.ir",
            origin: "https://evil.example",
            "sec-fetch-site": "cross-site",
          },
        })
      ).ok,
      false
    );

    assert.equal(
      verifySameOriginMutationRequest(
        new Request("https://honaquiz.ir/api/admin/admins", {
          method: "POST",
          headers: {
            host: "honaquiz.ir",
            origin: "null",
          },
        })
      ).ok,
      false
    );

    assert.equal(
      verifySameOriginMutationRequest(
        new Request("https://honaquiz.ir/api/admin/admins", {
          method: "POST",
          headers: {
            host: "honaquiz.ir",
            "sec-fetch-site": "same-site",
          },
        })
      ).ok,
      false
    );

    const adminDeps = {
      requireAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
      requireSuperAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
      getDb,
    };
    const studentDeps = {
      getSessionUser: async () => superUser,
      getDb,
    };

    const crossHeaders = {
      "Content-Type": "application/json",
      host: "honaquiz.ir",
      origin: "https://attacker.evil",
      "sec-fetch-site": "cross-site",
    };

    const responses = await Promise.all([
      handleAdminAdminsPost(
        new Request("https://honaquiz.ir/api/admin/admins", {
          method: "POST",
          headers: crossHeaders,
          body: JSON.stringify({ email: "x@gmail.com", role: "ADMIN" }),
        }),
        adminDeps
      ),
      handleAdminAdminPatch(
        new Request("https://honaquiz.ir/api/admin/admins/1", {
          method: "PATCH",
          headers: crossHeaders,
          body: JSON.stringify({ role: "ADMIN" }),
        }),
        boot.admin.id,
        adminDeps
      ),
      handleAdminAdminDelete(
        boot.admin.id,
        adminDeps,
        new Request("https://honaquiz.ir/api/admin/admins/1", {
          method: "DELETE",
          headers: crossHeaders,
        })
      ),
      handleAdminPasswordPost(
        new Request("https://honaquiz.ir/api/admin/password", {
          method: "POST",
          headers: crossHeaders,
          body: JSON.stringify({ newPassword: VALID_PW, confirmPassword: VALID_PW }),
        }),
        adminDeps
      ),
      handleAdminPasswordPatch(
        new Request("https://honaquiz.ir/api/admin/password", {
          method: "PATCH",
          headers: crossHeaders,
          body: JSON.stringify({
            currentPassword: VALID_PW,
            newPassword: "RotatedStrongPass!2027",
            confirmPassword: "RotatedStrongPass!2027",
          }),
        }),
        adminDeps
      ),
      handleStudentProfilePut(
        new Request("https://honaquiz.ir/api/student/profile", {
          method: "PUT",
          headers: crossHeaders,
          body: JSON.stringify({}),
        }),
        studentDeps
      ),
      handleStudentSyncPost(
        new Request("https://honaquiz.ir/api/student/sync", {
          method: "POST",
          headers: crossHeaders,
          body: JSON.stringify({ results: [] }),
        }),
        studentDeps
      ),
      handleStudentProgressResetPost(
        new Request("https://honaquiz.ir/api/student/progress/reset", {
          method: "POST",
          headers: crossHeaders,
          body: JSON.stringify({ packageId: "logic-10-pkg-01" }),
        }),
        studentDeps
      ),
      handleCreateReportPost(
        new Request("https://honaquiz.ir/api/reports", {
          method: "POST",
          headers: crossHeaders,
          body: JSON.stringify({}),
        }),
        {
          getSessionUser: async () => null,
          getQuestionById: async () => null,
          getDb,
        }
      ),
    ]);

    for (const res of responses) {
      assert.equal(res.status, 403);
    }
  });
});

test("Auth.js redirect callback and offline backHref reject protocol-relative and external redirects", async () => {
  await withIsolatedDb(async (_db, getDb) => {
    const authConfig = createStudentAuthConfig(getDb);
    const redirectCb = authConfig.callbacks?.redirect;
    assert.ok(redirectCb);

    const baseUrl = "https://honaquiz.ir";
    assert.equal(
      await redirectCb({ url: "/admin", baseUrl }),
      "https://honaquiz.ir/admin"
    );
    assert.equal(
      await redirectCb({ url: "https://honaquiz.ir/profile", baseUrl }),
      "https://honaquiz.ir/profile"
    );
    assert.equal(await redirectCb({ url: "//evil.com", baseUrl }), baseUrl);
    assert.equal(
      await redirectCb({ url: "https://evil.com/phish", baseUrl }),
      baseUrl
    );
  });

  const sampleQuestions = [
    {
      id: "q1",
      subject: "logic",
      grade: 10,
      chapter: "فصل ۱",
      topic: "منطق",
      type: "original",
      source: "تألیفی",
      text: "سؤال",
      options: ["الف", "ب", "ج", "د"],
      correctIndex: 0,
      explanation: "پاسخ",
      validationStatus: "verified",
    },
  ];
  const version = computePackageContentVersion("logic-10-pkg-01", sampleQuestions);
  const validated = validateOfflinePackagePayload(
    {
      packageId: "logic-10-pkg-01",
      version,
      backHref: "//evil.example/redirect",
      questions: sampleQuestions,
    },
    "logic-10-pkg-01"
  );
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.payload.backHref, "/subjects");
  }
});

test("Public report endpoint enforces IP rate limiting and sign-out scrubs user outbox fallback", async () => {
  await withIsolatedDb(async (_db, getDb) => {
    const sampleQuestion = {
      id: "q-rate-1",
      subject: "logic",
      grade: 10,
      chapter: "فصل ۱",
      topic: "مبحث ۱",
      type: "original",
      source: "تألیفی",
      text: "سؤال",
      options: ["۱", "۲", "۳", "۴"],
      correctIndex: 0,
      explanation: "پاسخ",
      validationStatus: "verified",
    };

    for (let i = 0; i < 20; i++) {
      const res = await handleCreateReportPost(
        new Request("http://localhost/api/reports", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-real-ip": "203.0.113.199",
          },
          body: JSON.stringify({
            questionId: "q-rate-1",
            packageId: "logic-10-pkg-01",
            category: "wrong_question",
            clientReportId: `rate-test-report-${i}-abcdefgh`,
          }),
        }),
        {
          getSessionUser: async () => null,
          getQuestionById: async () => sampleQuestion,
          getDb,
        }
      );
      assert.equal(res.status, 201);
    }

    const blocked = await handleCreateReportPost(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "203.0.113.199",
        },
        body: JSON.stringify({
          questionId: "q-rate-1",
          packageId: "logic-10-pkg-01",
          category: "wrong_question",
          clientReportId: "rate-test-report-21-abcdefgh",
        }),
      }),
      {
        getSessionUser: async () => null,
        getQuestionById: async () => sampleQuestion,
        getDb,
      }
    );
    assert.equal(blocked.status, 429);
  });

  // Verify clearUserScopedStorageOnSignOut removes User A's fallback outbox items while keeping guest items
  const prevWindow = globalThis.window;
  const localStore = new Map();
  const sessionStore = new Map();
  const makeStorage = (store) => ({
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
    get length() {
      return store.size;
    },
    key: (idx) => Array.from(store.keys())[idx] ?? null,
  });
  globalThis.window = {
    localStorage: makeStorage(localStore),
    sessionStorage: makeStorage(sessionStore),
  };

  try {
    localStore.set("honaquiz_results_owner", "user-a");
    localStore.set(
      "honaquiz_report_outbox_fallback_v1",
      JSON.stringify([
        { id: "rep-user-a", ownerId: "user-a", kind: "report" },
        { id: "rep-guest", ownerId: "guest", kind: "report" },
      ])
    );

    clearUserScopedStorageOnSignOut("user-a", { forceClearExamStorage: true });

    const remaining = JSON.parse(
      localStore.get("honaquiz_report_outbox_fallback_v1") || "[]"
    );
    assert.deepEqual(remaining, [
      { id: "rep-guest", ownerId: "guest", kind: "report" },
    ]);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test("next.config.ts defines global anti-clickjacking and no-store private route headers", async () => {
  const headerRules = await nextConfig.headers();
  const globalRule = headerRules.find((r) => r.source === "/(.*)");
  assert.ok(globalRule);
  const globalMap = new Map(globalRule.headers.map((h) => [h.key, h.value]));
  assert.equal(globalMap.get("X-Frame-Options"), "DENY");
  assert.equal(globalMap.get("X-Content-Type-Options"), "nosniff");
  assert.ok(globalMap.get("Content-Security-Policy")?.includes("frame-ancestors 'none'"));

  const adminRule = headerRules.find((r) => r.source === "/admin/:path*");
  const profileRule = headerRules.find((r) => r.source === "/profile/:path*");
  assert.ok(adminRule?.headers.some((h) => h.key === "Cache-Control" && h.value.includes("no-store")));
  assert.ok(profileRule?.headers.some((h) => h.key === "Cache-Control" && h.value.includes("no-store")));
});
