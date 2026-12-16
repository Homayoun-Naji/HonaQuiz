import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import {
  isLocalFileLibsqlUrl,
  runSchemaInit,
  withDbWriteLock,
} from "../src/lib/db.ts";
import {
  createLibsqlStudentAdapter,
  purgeExpiredStudentSessions,
} from "../src/lib/student-auth-adapter.ts";
import {
  checkStudentAuthEnv,
  evaluateGoogleSignInEligibility,
} from "../src/lib/student-auth-helpers.ts";
import {
  getBirthYearBounds,
  validateStudentProfileInput,
} from "../src/lib/student-profile.ts";
import {
  getStudentAccountAndProfile,
  upsertStudentProfile,
} from "../src/lib/student-profile-repository.ts";
import {
  getStudentProgressMap,
  syncStudentProgress,
} from "../src/lib/student-sync-repository.ts";
import {
  handleCreateReportPost,
  handleStudentProfileGet,
  handleStudentProfilePut,
  handleStudentProgressResetPost,
  handleStudentSyncGet,
  handleStudentSyncPost,
} from "../src/lib/student-api-handlers.ts";
import { LibsqlQuestionBankRepository } from "../src/lib/question-bank-repository.ts";
import {
  ACTIVE_EXAM_PREFIX,
  EXAM_REVIEW_PREFIX,
  FINALIZED_ATTEMPTS_KEY,
  NAME_KEY,
  PENDING_SYNC_KEY,
  RESULTS_OWNER_KEY,
  applyPendingSyncOverlay,
  clearUserScopedStorageOnSignOut,
  enqueuePendingPackageReset,
  enqueuePendingSyncResult,
  getCompletedResult,
  getResultsOwner,
  isForeignAuthenticatedStorage,
  prepareStorageForAuthenticatedUser,
  readPendingSyncState,
  replaceSyncedResultsMap,
  saveActiveExamSession,
  saveCompletedResult,
  saveExamSessionReview,
} from "../src/lib/storage.ts";
import { syncAccountProgress } from "../src/lib/student-sync-client.ts";
import { recoverInitialQuizLifecycle } from "../src/lib/exam-lifecycle.ts";
import {
  buildCompletedPackageResult,
  clampExamDurationSeconds,
  createActiveExamSession,
  getExamDurationBounds,
  sanitizeRecoveredExamSession,
} from "../src/lib/quiz-session.ts";
import { createClockAnchor } from "../src/lib/exam-timer.ts";

const ROOT = process.cwd();

async function withIsolatedDb(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-remediation-"));
  const dbPath = path.join(tmpDir, "remediation.db");
  const db = createClient({ url: `file:${dbPath}` });
  await runSchemaInit(db, { isLocalFile: true });
  const getDb = async () => db;
  try {
    await fn(db, getDb, dbPath);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function withMockBrowserEnv(fn) {
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  const localStore = new Map();
  const sessionStore = new Map();
  const dispatchedEvents = [];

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
    dispatchEvent: (ev) => {
      dispatchedEvents.push(ev);
      return true;
    },
  };

  try {
    return await fn({ localStore, sessionStore, dispatchedEvents });
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
}

async function createTestStudent(getDb, email, sub, options = {}) {
  const adapter = createLibsqlStudentAdapter(getDb);
  const user = await adapter.createUser({
    id: "ignored",
    email,
    emailVerified: null,
    name: options.name ?? "دانش‌آموز تست",
    image: null,
    verifiedByGoogle: options.verifiedByGoogle !== false,
  });
  await adapter.linkAccount({
    userId: user.id,
    type: "oidc",
    provider: "google",
    providerAccountId: sub,
  });

  if (options.completeProfile !== false) {
    const saved = await upsertStudentProfile(
      user.id,
      {
        firstName: options.firstName ?? "زهرا",
        lastName: options.lastName ?? "محمدی",
        gender: options.gender ?? "female",
        grade: options.grade ?? 12,
        birthYear: options.birthYear ?? null,
      },
      getDb
    );
    assert.equal(saved.ok, true);
  }

  const loaded = await getStudentAccountAndProfile(user.id, getDb);
  assert.ok(loaded);
  return {
    id: loaded.account.id,
    email: loaded.account.email,
    emailVerified: loaded.account.emailVerified
      ? new Date(loaded.account.emailVerified)
      : null,
    name: loaded.profile
      ? `${loaded.profile.firstName} ${loaded.profile.lastName}`
      : loaded.account.googleName,
    profileCompleted: Boolean(loaded.profile),
    profile: loaded.profile
      ? {
          firstName: loaded.profile.firstName,
          lastName: loaded.profile.lastName,
          gender: loaded.profile.gender,
          grade: loaded.profile.grade,
          birthYear: loaded.profile.birthYear,
        }
      : null,
  };
}

// ============================================================================
// A. HTTP Route Integration Tests
// ============================================================================

test("HTTP student profile routes enforce 401, 400, 403, identity stripping, and cross-user isolation", async () => {
  await withIsolatedDb(async (_db, getDb) => {
    const userA = await createTestStudent(getDb, "a@gmail.com", "sub-a", {
      completeProfile: false,
    });
    const userB = await createTestStudent(getDb, "b@gmail.com", "sub-b", {
      firstName: "علی",
      lastName: "رضایی",
      gender: "male",
      grade: 11,
    });
    const unverified = await createTestStudent(
      getDb,
      "unverified@gmail.com",
      "sub-unv",
      {
        verifiedByGoogle: false,
        completeProfile: false,
      }
    );

    // Unauthenticated GET & PUT return 401
    const unauthGet = await handleStudentProfileGet({
      getSessionUser: async () => null,
      getDb,
    });
    assert.equal(unauthGet.status, 401);

    const unauthPut = await handleStudentProfilePut(
      new Request("http://localhost/api/student/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: "تست",
          lastName: "کاربر",
          gender: "female",
          grade: 12,
        }),
      }),
      { getSessionUser: async () => null, getDb }
    );
    assert.equal(unauthPut.status, 401);

    // Missing grade and birthYear returns 400 with fieldErrors
    const missingBothRes = await handleStudentProfilePut(
      new Request("http://localhost/api/student/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: "سارا",
          lastName: "احمدی",
          gender: "female",
          grade: null,
          birthYear: null,
        }),
      }),
      { getSessionUser: async () => userA, getDb }
    );
    assert.equal(missingBothRes.status, 400);
    const missingBothJson = await missingBothRes.json();
    assert.equal(missingBothJson.ok, false);
    assert.ok(missingBothJson.fieldErrors.gradeOrBirthYear);

    // Unverified Google email cannot complete profile -> 403
    const unverifiedRes = await handleStudentProfilePut(
      new Request("http://localhost/api/student/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: "سارا",
          lastName: "احمدی",
          gender: "female",
          grade: 12,
        }),
      }),
      { getSessionUser: async () => unverified, getDb }
    );
    assert.equal(unverifiedRes.status, 403);

    // Tampered userId & email in PUT body are ignored; writes strictly to userA
    const validPutRes = await handleStudentProfilePut(
      new Request("http://localhost/api/student/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: userB.id,
          id: userB.id,
          email: "attacker@evil.com",
          firstName: "سارا",
          lastName: "احمدی",
          gender: "female",
          grade: 10,
          birthYear: 1388,
        }),
      }),
      { getSessionUser: async () => userA, getDb }
    );
    assert.equal(validPutRes.status, 200);
    assert.equal(validPutRes.headers.get("Cache-Control"), "no-store");
    const validPutJson = await validPutRes.json();
    assert.equal(validPutJson.profile.userId, userA.id);
    assert.equal(validPutJson.profile.email, "a@gmail.com");

    // User B's profile remains completely untouched
    const getB = await handleStudentProfileGet({
      getSessionUser: async () => userB,
      getDb,
    });
    assert.equal(getB.status, 200);
    const getBJson = await getB.json();
    assert.equal(getBJson.profile.firstName, "علی");
    assert.equal(getBJson.profile.grade, 11);
  });
});

test("HTTP sync and reset routes enforce auth, profile gate, canonical packages, Exam Mode privacy, and cross-user isolation", async () => {
  await withIsolatedDb(async (_db, getDb) => {
    const unprofiled = await createTestStudent(
      getDb,
      "incomplete@gmail.com",
      "sub-inc",
      { completeProfile: false }
    );
    const userA = await createTestStudent(getDb, "sync-a@gmail.com", "sub-sa");
    const userB = await createTestStudent(getDb, "sync-b@gmail.com", "sub-sb");

    // Unauthenticated sync & reset return 401
    assert.equal(
      (await handleStudentSyncGet({ getSessionUser: async () => null, getDb })).status,
      401
    );
    assert.equal(
      (
        await handleStudentSyncPost(
          new Request("http://localhost/api/student/sync", {
            method: "POST",
            body: JSON.stringify({ results: [] }),
          }),
          { getSessionUser: async () => null, getDb }
        )
      ).status,
      401
    );
    assert.equal(
      (
        await handleStudentProgressResetPost(
          new Request("http://localhost/api/student/progress/reset", {
            method: "POST",
            body: JSON.stringify({ packageId: "logic-10-pkg-01" }),
          }),
          { getSessionUser: async () => null, getDb }
        )
      ).status,
      401
    );

    // Unprofiled user cannot migrate guest data -> 403
    const unprofiledSync = await handleStudentSyncPost(
      new Request("http://localhost/api/student/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          migrateGuest: true,
          results: [
            {
              packageId: "logic-10-pkg-01",
              attemptId: "att-1",
              mode: "practice",
              correctCount: 20,
              incorrectCount: 5,
              unansweredCount: 0,
              percentage: 80,
              completedAt: "2026-12-15T10:00:00.000Z",
              answers: { q1: 0 },
            },
          ],
        }),
      }),
      { getSessionUser: async () => unprofiled, getDb }
    );
    assert.equal(unprofiledSync.status, 403);

    // Unregistered / fabricated packageId rejected -> 400
    const badPkgRes = await handleStudentSyncPost(
      new Request("http://localhost/api/student/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          results: [
            {
              packageId: "nonexistent-pkg-99",
              attemptId: "att-bad-pkg",
              mode: "practice",
              correctCount: 10,
              incorrectCount: 0,
              unansweredCount: 15,
              percentage: 40,
              completedAt: "2026-12-15T10:00:00.000Z",
            },
          ],
        }),
      }),
      { getSessionUser: async () => userA, getDb }
    );
    assert.equal(badPkgRes.status, 400);

    // Exam Mode answers / reviewAnswers rejected -> 400
    const examLeakRes = await handleStudentSyncPost(
      new Request("http://localhost/api/student/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          results: [
            {
              packageId: "logic-10-pkg-01",
              attemptId: "att-exam-leak",
              mode: "exam",
              correctCount: 15,
              incorrectCount: 5,
              unansweredCount: 5,
              percentage: 53.3,
              completedAt: "2026-12-15T10:00:00.000Z",
              answers: { q1: 2 },
            },
          ],
        }),
      }),
      { getSessionUser: async () => userA, getDb }
    );
    assert.equal(examLeakRes.status, 400);

    // Valid sync for userA
    const syncA = await handleStudentSyncPost(
      new Request("http://localhost/api/student/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          results: [
            {
              packageId: "logic-10-pkg-01",
              attemptId: "att-a-1",
              mode: "practice",
              correctCount: 22,
              incorrectCount: 3,
              unansweredCount: 0,
              percentage: 88,
              completedAt: "2026-12-15T10:00:00.000Z",
              answers: { q1: 1 },
            },
          ],
        }),
      }),
      { getSessionUser: async () => userA, getDb }
    );
    assert.equal(syncA.status, 200);

    // User B cannot see or reset User A's progress
    const getB = await handleStudentSyncGet({ getSessionUser: async () => userB, getDb });
    assert.equal(getB.status, 200);
    assert.deepEqual((await getB.json()).resultsMap, {});

    const resetB = await handleStudentProgressResetPost(
      new Request("http://localhost/api/student/progress/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageId: "logic-10-pkg-01",
          resetAt: "2026-12-15T11:00:00.000Z",
        }),
      }),
      { getSessionUser: async () => userB, getDb }
    );
    assert.equal(resetB.status, 200);

    const getA = await handleStudentSyncGet({ getSessionUser: async () => userA, getDb });
    const getAJson = await getA.json();
    assert.equal(getAJson.resultsMap["logic-10-pkg-01"].percentage, 88);

    // User A resets own package -> tombstone blocks stale snapshot, newer wins
    const resetA = await handleStudentProgressResetPost(
      new Request("http://localhost/api/student/progress/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageId: "logic-10-pkg-01",
          resetAt: "2026-12-15T12:00:00.000Z",
        }),
      }),
      { getSessionUser: async () => userA, getDb }
    );
    assert.equal(resetA.status, 200);

    const getAAfterReset = await handleStudentSyncGet({
      getSessionUser: async () => userA,
      getDb,
    });
    assert.deepEqual((await getAAfterReset.json()).resultsMap, {});
  });
});

test("Question reports derive user_id strictly from session, block impersonation/duplicates, and preserve anonymous flow", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const userA = await createTestStudent(getDb, "rep-a@gmail.com", "sub-ra");
    const userB = await createTestStudent(getDb, "rep-b@gmail.com", "sub-rb");
    const fakeQuestion = {
      id: "hq-logic-10-q1",
      subject: "logic",
      grade: 10,
      chapter: "۱",
      topic: "مفهوم",
      type: "original",
      source: "test",
      text: "سوال",
      options: ["۱", "۲", "۳", "۴"],
      correctIndex: 0,
      explanation: "توضیح",
      validationStatus: "verified",
    };

    const getQuestionById = async (qId) => (qId === fakeQuestion.id ? fakeQuestion : null);

    // Authenticated report ignores tampered userId in body and uses userA.id
    const res1 = await handleCreateReportPost(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: fakeQuestion.id,
          packageId: "logic-10-pkg-01",
          category: "wrong_answer",
          userId: userB.id,
        }),
      }),
      { getSessionUser: async () => userA, getQuestionById, getDb }
    );
    assert.equal(res1.status, 201);

    const rows = await db.execute("SELECT user_id, reporter_name FROM question_reports");
    assert.equal(rows.rows.length, 1);
    assert.equal(rows.rows[0].user_id, userA.id);
    assert.equal(rows.rows[0].reporter_name, "زهرا");

    // Duplicate by userA returns 409
    const dupUserA = await handleCreateReportPost(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: fakeQuestion.id,
          packageId: "logic-10-pkg-01",
          category: "wrong_answer",
        }),
      }),
      { getSessionUser: async () => userA, getQuestionById, getDb }
    );
    assert.equal(dupUserA.status, 409);

    // Anonymous reporting with visitorToken still succeeds and deduplicates
    const anon1 = await handleCreateReportPost(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: fakeQuestion.id,
          packageId: "logic-10-pkg-01",
          category: "wrong_question",
          visitorToken: "anon-token-abcdef",
          reporterName: "مهمان",
        }),
      }),
      { getSessionUser: async () => null, getQuestionById, getDb }
    );
    assert.equal(anon1.status, 201);

    const anonDup = await handleCreateReportPost(
      new Request("http://localhost/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: fakeQuestion.id,
          packageId: "logic-10-pkg-01",
          category: "wrong_question",
          visitorToken: "anon-token-abcdef",
        }),
      }),
      { getSessionUser: async () => null, getQuestionById, getDb }
    );
    assert.equal(anonDup.status, 409);
  });
});

// ============================================================================
// B. Auth.js Callback, Adapter, Concurrency & Session Cleanup Tests
// ============================================================================

test("Auth.js signIn eligibility, immediate email_verified persistence, orphan recovery, and concurrent SQLite writes", async () => {
  // Sign-in eligibility rules
  assert.equal(
    evaluateGoogleSignInEligibility({
      account: { provider: "google", providerAccountId: "sub-1" },
      profile: { email_verified: true, email: " User@Gmail.com " },
    }).allowed,
    true
  );
  assert.equal(
    evaluateGoogleSignInEligibility({
      account: { provider: "google", providerAccountId: "sub-1" },
      profile: { email_verified: false, email: "user@gmail.com" },
    }).allowed,
    false
  );
  assert.equal(
    evaluateGoogleSignInEligibility({
      account: { provider: "google", providerAccountId: "sub-1" },
      profile: { email: "user@gmail.com" },
    }).allowed,
    false
  );
  assert.equal(
    evaluateGoogleSignInEligibility({
      account: { provider: "github", providerAccountId: "gh-1" },
      profile: { email_verified: true, email: "user@gmail.com" },
    }).allowed,
    false
  );

  await withIsolatedDb(async (db, getDb) => {
    const adapter = createLibsqlStudentAdapter(getDb);

    // 1. verifiedByGoogle sets email_verified immediately on createUser
    const created = await adapter.createUser({
      id: "ignored",
      email: "Verified@Gmail.com",
      emailVerified: null,
      name: "سارا",
      image: null,
      verifiedByGoogle: true,
    });
    assert.ok(created.emailVerified instanceof Date);

    // 2. Orphaned unlinked row (simulating crash before linkAccount) does not brick getUserByEmail
    const orphan = await adapter.createUser({
      id: "ignored",
      email: "orphan@gmail.com",
      emailVerified: null,
      name: "Orphan",
      image: null,
      verifiedByGoogle: true,
    });
    const orphanLookup = await adapter.getUserByEmail("orphan@gmail.com");
    assert.equal(orphanLookup, null);
    const orphanCheck = await db.execute({
      sql: "SELECT id FROM student_accounts WHERE id = ?",
      args: [orphan.id],
    });
    assert.equal(orphanCheck.rows.length, 0);

    // 3. Link Google account & verify concurrent linkAccount + sync + question-bank import has zero SQLITE_BUSY
    await adapter.linkAccount({
      userId: created.id,
      type: "oidc",
      provider: "google",
      providerAccountId: "sub-created",
    });
    await upsertStudentProfile(
      created.id,
      {
        firstName: "سارا",
        lastName: "احمدی",
        gender: "female",
        grade: 12,
        birthYear: null,
      },
      getDb
    );

    const otherUser = await adapter.createUser({
      id: "ignored",
      email: "other-conc@gmail.com",
      emailVerified: null,
      name: "Other",
      image: null,
      verifiedByGoogle: true,
    });
    const qbRepo = new LibsqlQuestionBankRepository(getDb);

    const [linkRes, syncRes, qbRes] = await Promise.all([
      adapter.linkAccount({
        userId: otherUser.id,
        type: "oidc",
        provider: "google",
        providerAccountId: "sub-other-conc",
      }),
      syncStudentProgress(
        created.id,
        {
          results: [
            {
              packageId: "logic-10-pkg-01",
              attemptId: "att-conc-shared-lock",
              mode: "practice",
              correctCount: 25,
              incorrectCount: 0,
              unansweredCount: 0,
              percentage: 100,
              completedAt: "2026-12-15T10:00:00.000Z",
              answers: { q1: 0 },
            },
          ],
        },
        getDb
      ),
      qbRepo.replaceAllQuestionRecordsAtomic([
        { id: "q-test-1", packageId: "logic-10-pkg-01", action: "delete" },
      ]),
    ]);
    assert.equal(linkRes?.providerAccountId, "sub-other-conc");
    assert.equal(syncRes.ok, true);
    assert.equal(qbRes.deletes, 1);

    // 4. Nested withDbWriteLock on the same db client does not deadlock
    const nestedResult = await withDbWriteLock(db, async () => {
      return withDbWriteLock(db, async () => "no-deadlock");
    });
    assert.equal(nestedResult, "no-deadlock");

    // 5. Session sliding update + expired session cleanup
    const activeExpiry = new Date(Date.now() + 60_000);
    await adapter.createSession({
      sessionToken: "tok-active",
      userId: created.id,
      expires: activeExpiry,
    });
    await adapter.createSession({
      sessionToken: "tok-expired-1",
      userId: created.id,
      expires: new Date(Date.now() - 120_000),
    });

    const extended = new Date(Date.now() + 3_600_000);
    const updatedSess = await adapter.updateSession({
      sessionToken: "tok-active",
      expires: extended,
    });
    assert.equal(updatedSess?.expires.toISOString(), extended.toISOString());

    const purged = await purgeExpiredStudentSessions(getDb, Date.now());
    assert.equal(purged, 1);
    assert.ok(await adapter.getSessionAndUser("tok-active"));
    assert.equal(await adapter.getSessionAndUser("tok-expired-1"), null);
  });
});

// ============================================================================
// C. Shared-Browser, Multi-Tab, Guest Migration & In-Flight Reset Race Tests
// ============================================================================

test("Shared-browser user switches, multi-tab sign-out, delayed guest migration, and in-flight reset races", async () => {
  await withMockBrowserEnv(async ({ localStore, sessionStore, dispatchedEvents }) => {
    const sampleQuestions = [{ id: "q1", correctIndex: 0 }];

    // 1. Guest saves local progress before signing in
    saveCompletedResult({
      packageId: "logic-10-pkg-01",
      attemptId: "guest-1",
      mode: "practice",
      correctCount: 20,
      incorrectCount: 5,
      unansweredCount: 0,
      percentage: 80,
      completedAt: "2026-12-15T09:00:00.000Z",
      answers: { q1: 0 },
    });

    // Unprofiled sign-in must NOT claim/consume guest progress
    prepareStorageForAuthenticatedUser("user-unprofiled", false);
    assert.equal(getResultsOwner(), "guest");
    assert.ok(getCompletedResult("logic-10-pkg-01"));
    assert.equal(readPendingSyncState("user-unprofiled").hasPendingGuestMigration, undefined);

    // Exiting unprofiled modal preserves guest progress
    clearUserScopedStorageOnSignOut("user-unprofiled");
    assert.equal(getResultsOwner(), "guest");
    assert.ok(getCompletedResult("logic-10-pkg-01"));

    // 2. Completing profile as userA claims guest progress
    prepareStorageForAuthenticatedUser("user-a", true);
    assert.equal(getResultsOwner(), "user-a");
    assert.equal(readPendingSyncState("user-a").hasPendingGuestMigration, true);

    // User A starts an Exam Mode session and saves review in sessionStorage
    const examSession = createActiveExamSession({
      packageId: "logic-10-pkg-02",
      durationSeconds: 1500,
      questionCount: 1,
      nowMs: Date.now(),
      attemptId: "att-user-a-exam",
    });
    examSession.selectedAnswers.q1 = 2;
    saveActiveExamSession(examSession);
    saveExamSessionReview({
      attemptId: "att-user-a-exam",
      packageId: "logic-10-pkg-02",
      answers: { q1: 2 },
      submittedAt: new Date().toISOString(),
    });
    localStore.set(NAME_KEY, "زهرا");

    // User B signs in on the same shared browser BEFORE cleanup ran -> foreign storage check blocks recovery
    assert.equal(isForeignAuthenticatedStorage("user-b"), true);
    prepareStorageForAuthenticatedUser("user-b", true);
    assert.equal(isForeignAuthenticatedStorage("user-b"), false);
    assert.equal(localStore.get(`${ACTIVE_EXAM_PREFIX}logic-10-pkg-02`), undefined);
    assert.equal(sessionStore.get(`${EXAM_REVIEW_PREFIX}logic-10-pkg-02`), undefined);
    assert.equal(localStore.get(NAME_KEY), undefined);
    assert.ok(
      dispatchedEvents.some((ev) => ev?.detail?.switchedUser === true)
    );

    // Recovering lifecycle for user-b yields clean not_started state (zero leakage of userA's exam)
    const recoveredForB = recoverInitialQuizLifecycle(
      {
        packageId: "logic-10-pkg-02",
        questions: sampleQuestions,
        ownerTabId: "tab-b",
      },
      {
        readStoredActiveExamSession: (pkg) =>
          JSON.parse(localStore.get(`${ACTIVE_EXAM_PREFIX}${pkg}`) ?? "null"),
        saveActiveExamSession,
        clearActiveExamSession: (pkg) => localStore.delete(`${ACTIVE_EXAM_PREFIX}${pkg}`),
        getCompletedResult,
        saveCompletedResult,
        clearCompletedResult: () => {},
        readExamSessionReview: () => null,
        saveExamSessionReview,
        clearExamSessionReview: () => {},
        isAttemptFinalized: () => false,
        markAttemptFinalized: () => {},
        acquireExamSubmitLock: () => true,
        releaseExamSubmitLock: () => {},
        sanitizeRecoveredExamSession,
        createActiveExamSession,
        buildCompletedPackageResult,
        createClockAnchor,
        clampExamDurationSeconds,
        getExamDurationBounds,
      }
    );
    assert.equal(recoveredForB.state.status, "not_started");

    // 3. Multi-tab sign-out: Tab 1 already reset RESULTS_OWNER_KEY to "guest",
    //    Tab 2 still holds sessionStorage exam review and runs forceClearExamStorage.
    sessionStore.set(`${EXAM_REVIEW_PREFIX}logic-10-pkg-03`, '{"attemptId":"tab2-exam"}');
    localStore.set(RESULTS_OWNER_KEY, "guest");
    localStore.set(FINALIZED_ATTEMPTS_KEY, '{"tab2-exam":{"packageId":"logic-10-pkg-03","finalizedAtMs":1}}');
    clearUserScopedStorageOnSignOut("user-b", { forceClearExamStorage: true });
    assert.equal(sessionStore.get(`${EXAM_REVIEW_PREFIX}logic-10-pkg-03`), undefined);
    assert.equal(localStore.get(FINALIZED_ATTEMPTS_KEY), undefined);
    assert.ok(dispatchedEvents.some((ev) => ev?.detail?.signedOut === true));

    // 4. In-flight sync overlapping with local reset MUST NOT resurrect the reset package
    replaceSyncedResultsMap("user-c", {
      "logic-10-pkg-01": {
        packageId: "logic-10-pkg-01",
        attemptId: "att-old",
        mode: "practice",
        correctCount: 15,
        incorrectCount: 10,
        unansweredCount: 0,
        percentage: 60,
        completedAt: "2026-12-15T10:00:00.000Z",
        answers: { q1: 1 },
      },
    });
    enqueuePendingPackageReset(
      "user-c",
      "logic-10-pkg-01",
      "2026-12-15T11:00:00.000Z"
    );
    const overlayAfterReset = applyPendingSyncOverlay("user-c", {
      "logic-10-pkg-01": {
        packageId: "logic-10-pkg-01",
        attemptId: "att-old",
        mode: "practice",
        correctCount: 15,
        incorrectCount: 10,
        unansweredCount: 0,
        percentage: 60,
        completedAt: "2026-12-15T10:00:00.000Z",
        answers: { q1: 1 },
      },
    });
    assert.equal(overlayAfterReset["logic-10-pkg-01"], undefined);

    // Newer result after reset wins over the reset
    enqueuePendingSyncResult("user-c", {
      packageId: "logic-10-pkg-01",
      attemptId: "att-after-reset",
      mode: "practice",
      correctCount: 25,
      incorrectCount: 0,
      unansweredCount: 0,
      percentage: 100,
      completedAt: "2026-12-15T12:00:00.000Z",
      answers: { q1: 0 },
    });
    const overlayAfterNewResult = applyPendingSyncOverlay("user-c", {
      "logic-10-pkg-01": {
        packageId: "logic-10-pkg-01",
        attemptId: "att-old",
        mode: "practice",
        correctCount: 15,
        incorrectCount: 10,
        unansweredCount: 0,
        percentage: 60,
        completedAt: "2026-12-15T10:00:00.000Z",
      },
    });
    assert.equal(overlayAfterNewResult["logic-10-pkg-01"]?.attemptId, "att-after-reset");

    // 5. Failed sync retry preserves pending reset across simulated reload & succeeds on retry
    localStore.clear();
    replaceSyncedResultsMap("user-d", {});
    enqueuePendingPackageReset("user-d", "logic-10-pkg-01", "2026-12-15T12:00:00.000Z");
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: false }), { status: 500 });
    const failedOutcome = await syncAccountProgress("user-d");
    assert.equal(failedOutcome.ok, false);
    assert.ok(readPendingSyncState("user-d").resets["logic-10-pkg-01"]);

    let resetCalled = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes("/progress/reset")) {
        resetCalled++;
        return new Response(JSON.stringify({ ok: true, resetAt: "2026-12-15T12:00:00.000Z" }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          resultsMap: {},
          summary: {
            insertedAttempts: 0,
            deduplicatedAttempts: 0,
            updatedPackages: 0,
            keptRemotePackages: 0,
            ignoredStaleResets: 0,
          },
          syncedAt: "2026-12-15T12:05:00.000Z",
        }),
        { status: 200 }
      );
    };
    const retryOutcome = await syncAccountProgress("user-d");
    assert.equal(retryOutcome.ok, true);
    assert.equal(resetCalled, 1);
    assert.equal(localStore.get(PENDING_SYNC_KEY), undefined);
  });
});

// ============================================================================
// D. Admin / Student Authorization Isolation & UI Regression Checks
// ============================================================================

test("Admin and student authorization systems enforce strict privilege separation", async () => {
  // Admin auth uses Google OAuth + DB admin_accounts table and rejects non-admin / unauthenticated users
  const adminAuthSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "auth.ts"),
    "utf-8"
  );
  const adminRepoSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "admin-auth-repository.ts"),
    "utf-8"
  );
  assert.ok(adminAuthSrc.includes("resolveAdminAccessFromUser"));
  assert.ok(adminRepoSrc.includes("admin_accounts"));
  assert.ok(adminRepoSrc.includes("email_verified"));
  assert.ok(adminRepoSrc.includes("status: 401"));
  assert.ok(adminRepoSrc.includes("status: 403"));
  assert.ok(!adminAuthSrc.includes("ADMIN_BOOTSTRAP_EMAIL"));

  // Student route handlers require authenticated student session
  const unauthReq = new Request("http://localhost/api/student/profile");
  const profileUnauth = await handleStudentProfileGet({
    getSessionUser: async () => null,
  });
  assert.equal(profileUnauth.status, 401);
  const profilePutUnauth = await handleStudentProfilePut(unauthReq, {
    getSessionUser: async () => null,
  });
  assert.equal(profilePutUnauth.status, 401);
  const syncUnauth = await handleStudentSyncGet({
    getSessionUser: async () => null,
  });
  assert.equal(syncUnauth.status, 401);
  const resetUnauth = await handleStudentProgressResetPost(unauthReq, {
    getSessionUser: async () => null,
  });
  assert.equal(resetUnauth.status, 401);

  for (const relPath of [
    ["src", "app", "api", "admin", "stats", "route.ts"],
    ["src", "app", "api", "admin", "reports", "route.ts"],
  ]) {
    const src = fs.readFileSync(path.join(ROOT, ...relPath), "utf-8");
    assert.ok(src.includes("requireAdminSession()"));
    assert.ok(src.includes("status: auth.status"));
    assert.ok(!src.includes("student-auth"));
  }

  for (const relPath of [
    ["src", "app", "api", "admin", "admins", "route.ts"],
    ["src", "app", "api", "admin", "admins", "[id]", "route.ts"],
  ]) {
    const src = fs.readFileSync(path.join(ROOT, ...relPath), "utf-8");
    assert.ok(src.includes("requireSuperAdminSession"));
  }

  for (const relPath of [
    ["src", "app", "api", "student", "profile", "route.ts"],
    ["src", "app", "api", "student", "sync", "route.ts"],
    ["src", "app", "api", "student", "progress", "reset", "route.ts"],
  ]) {
    const src = fs.readFileSync(path.join(ROOT, ...relPath), "utf-8");
    assert.ok(src.includes("@/lib/student-auth"));
    assert.ok(!src.includes("requireAdminSession"));
    assert.ok(!src.includes("requireSuperAdminSession"));
  }

  // GreetingBanner spacing check (no space before exclamation mark)
  const greetingSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "GreetingBanner.tsx"),
    "utf-8"
  );
  assert.ok(!greetingSrc.includes('"!"}'));
});

// ============================================================================
// E. Database Upgrade, Turso HTTP PRAGMA Safety, Cascades & Dynamic Birth Year
// ============================================================================

test("Existing schema upgrades preserve data, Turso HTTP init avoids PRAGMA errors, cascade deletes work, and birthYear bounds are dynamic", async () => {
  // 1. URL detection & dynamic birth year bounds
  assert.equal(isLocalFileLibsqlUrl(""), true);
  assert.equal(isLocalFileLibsqlUrl("file:./honaquiz-local.db"), true);
  assert.equal(isLocalFileLibsqlUrl(":memory:"), true);
  assert.equal(isLocalFileLibsqlUrl("libsql://honaquiz-org.turso.io"), false);
  assert.equal(isLocalFileLibsqlUrl("https://honaquiz-org.turso.io"), false);

  const bounds2026 = getBirthYearBounds(new Date("2026-06-01T00:00:00Z"));
  assert.equal(bounds2026.minYear, 1330);
  assert.equal(bounds2026.maxYear, 1395);
  assert.equal(
    validateStudentProfileInput(
      {
        firstName: "زهرا",
        lastName: "احمدی",
        gender: "female",
        grade: null,
        birthYear: 1395,
      },
      new Date("2026-06-01T00:00:00Z")
    ).ok,
    true
  );
  assert.equal(
    validateStudentProfileInput(
      {
        firstName: "زهرا",
        lastName: "احمدی",
        gender: "female",
        grade: null,
        birthYear: 1396,
      },
      new Date("2026-06-01T00:00:00Z")
    ).ok,
    false
  );
  assert.equal(
    validateStudentProfileInput(
      {
        firstName: "زهرا",
        lastName: "احمدی",
        gender: "female",
        grade: null,
        birthYear: 1400,
      },
      new Date("2031-06-01T00:00:00Z")
    ).ok,
    true
  );

  // Runtime environment diagnostic
  assert.deepEqual(checkStudentAuthEnv({}), {
    ok: false,
    missing: ["AUTH_SECRET", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"],
  });
  assert.deepEqual(
    checkStudentAuthEnv({
      AUTH_SECRET: "s",
      AUTH_GOOGLE_ID: "id",
      AUTH_GOOGLE_SECRET: "sec",
    }),
    { ok: true, missing: [] }
  );

  // 2. Upgrade pre-existing legacy DB preserving rows and adding columns/indexes
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-upgrade-"));
  const dbPath = path.join(tmpDir, "legacy.db");
  const db = createClient({ url: `file:${dbPath}` });
  try {
    await db.batch([
      `CREATE TABLE visitor_names (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        first_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `INSERT INTO visitor_names (first_name, created_at) VALUES ('متین', '2026-01-01T00:00:00Z')`,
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
      `INSERT INTO question_reports (question_id, package_id, category, status, created_at)
       VALUES ('q-legacy', 'logic-10-pkg-01', 'typo', 'new', '2026-01-01T00:00:00Z')`,
      `CREATE TABLE student_package_progress (
        user_id TEXT NOT NULL,
        package_id TEXT NOT NULL,
        latest_attempt_id TEXT NOT NULL,
        mode TEXT NOT NULL,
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
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, package_id)
      )`,
    ]);

    await runSchemaInit(db, { isLocalFile: true });

    const visitorRows = await db.execute("SELECT first_name FROM visitor_names");
    assert.equal(visitorRows.rows[0].first_name, "متین");

    const reportCols = await db.execute("PRAGMA table_info(question_reports)");
    assert.ok(reportCols.rows.some((r) => String(r.name) === "user_id"));

    const progressCols = await db.execute("PRAGMA table_info(student_package_progress)");
    assert.ok(progressCols.rows.some((r) => String(r.name) === "is_reset"));

    const idxRes = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_question_reports_user_dedup'"
    );
    assert.equal(idxRes.rows.length, 1);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. Remote Turso HTTP simulation: reject PRAGMA foreign_keys / busy_timeout,
  //    verify runSchemaInit({ isLocalFile: false }) succeeds AND deleteUser cascades explicitly.
  const tmpTurso = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-turso-sim-"));
  const tursoDbPath = path.join(tmpTurso, "turso-sim.db");
  const rawTursoDb = createClient({ url: `file:${tursoDbPath}` });
  const tursoHttpSim = {
    execute: async (stmt) => {
      const sql = typeof stmt === "string" ? stmt : stmt.sql;
      if (/PRAGMA\s+(foreign_keys|busy_timeout)/i.test(sql)) {
        throw new Error("Unsupported PRAGMA over remote Turso HTTP");
      }
      return rawTursoDb.execute(stmt);
    },
    batch: (stmts, mode) => rawTursoDb.batch(stmts, mode),
    transaction: (mode) => rawTursoDb.transaction(mode),
    close: () => rawTursoDb.close(),
  };

  try {
    await runSchemaInit(tursoHttpSim, { isLocalFile: false });
    const getTursoDb = async () => tursoHttpSim;
    const user = await createTestStudent(getTursoDb, "turso@gmail.com", "sub-turso");
    await syncStudentProgress(
      user.id,
      {
        results: [
          {
            packageId: "logic-10-pkg-01",
            attemptId: "att-turso-1",
            mode: "practice",
            correctCount: 20,
            incorrectCount: 5,
            unansweredCount: 0,
            percentage: 80,
            completedAt: "2026-12-15T10:00:00.000Z",
            answers: { q1: 0 },
          },
        ],
      },
      getTursoDb
    );

    const adapter = createLibsqlStudentAdapter(getTursoDb);
    await adapter.createSession({
      sessionToken: "turso-sess",
      userId: user.id,
      expires: new Date(Date.now() + 60_000),
    });

    // Even with foreign_keys PRAGMA disabled (Turso HTTP), deleteUser cleans up all child tables
    await adapter.deleteUser(user.id);
    assert.deepEqual(await getStudentProgressMap(user.id, getTursoDb), {});
    assert.equal(await adapter.getSessionAndUser("turso-sess"), null);
    assert.equal((await rawTursoDb.execute("SELECT COUNT(*) AS cnt FROM student_profiles")).rows[0].cnt, 0);
    assert.equal((await rawTursoDb.execute("SELECT COUNT(*) AS cnt FROM student_oauth_accounts")).rows[0].cnt, 0);
  } finally {
    rawTursoDb.close();
    fs.rmSync(tmpTurso, { recursive: true, force: true });
  }
});
