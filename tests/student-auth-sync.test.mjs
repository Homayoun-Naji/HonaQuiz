import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { runSchemaInit } from "../src/lib/db.ts";
import { createLibsqlStudentAdapter } from "../src/lib/student-auth-adapter.ts";
import {
  getStudentGenderCopy,
  normalizeEmail,
  splitGoogleDisplayName,
  validateStudentProfileInput,
} from "../src/lib/student-profile.ts";
import {
  getStudentAccountAndProfile,
  recordGoogleSignInMetadata,
  upsertStudentProfile,
} from "../src/lib/student-profile-repository.ts";
import {
  computeDeterministicLegacyAttemptId,
  resolvePackageProgressConflict,
  validateAndNormalizeSyncPayload,
} from "../src/lib/student-sync.ts";
import {
  getStudentProgressMap,
  resetStudentPackageProgress,
  syncStudentProgress,
} from "../src/lib/student-sync-repository.ts";
import {
  ACTIVE_EXAM_PREFIX,
  EXAM_REVIEW_PREFIX,
  FINALIZED_ATTEMPTS_KEY,
  NAME_KEY,
  RESULTS_KEY,
  RESULTS_OWNER_KEY,
  clearPendingSyncItems,
  clearUserScopedStorageOnSignOut,
  enqueuePendingPackageReset,
  enqueuePendingSyncResult,
  getCompletedResultsMap,
  getResultsOwner,
  prepareStorageForAuthenticatedUser,
  readPendingSyncState,
  replaceSyncedResultsMap,
  sanitizeResultForSync,
  saveCompletedResult,
  setResultsOwner,
} from "../src/lib/storage.ts";

const ROOT = process.cwd();

async function withIsolatedDb(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-student-auth-"));
  const dbPath = path.join(tmpDir, "student.db");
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

function withMockWindow(fn) {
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
    return fn({ localStore, sessionStore });
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
}

test("Auth config enforces verified Google OAuth, restricts credentials strictly to SUPER_ADMIN, and disables dangerous email linking", () => {
  const authSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "student-auth-config.ts"),
    "utf-8"
  );
  const adminAuthSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "auth.ts"),
    "utf-8"
  );

  assert.ok(authSrc.includes('providers/google"'));
  assert.ok(authSrc.includes("allowDangerousEmailAccountLinking: false"));
  assert.ok(authSrc.includes("profile.email_verified !== true"));
  assert.ok(authSrc.includes('strategy: "database"'));
  assert.ok(authSrc.includes('id: "admin-credentials"'));
  assert.ok(authSrc.includes("authenticateSuperAdminWithPassword"));
  assert.ok(authSrc.includes("resolveAdminPasswordSessionEligibility"));
  assert.ok(!authSrc.includes("access_token"));
  assert.ok(!authSrc.includes("refresh_token"));

  const adminRepoSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "admin-auth-repository.ts"),
    "utf-8"
  );
  // Admin authorization strictly separates authentication from DB admin_accounts RBAC
  assert.ok(adminAuthSrc.includes("resolveAdminAccessFromUser"));
  assert.ok(adminRepoSrc.includes("admin_accounts"));
  assert.ok(adminRepoSrc.includes("email_verified"));
  assert.ok(!adminAuthSrc.includes("ADMIN_BOOTSTRAP_EMAIL"));
  assert.ok(!adminAuthSrc.includes("password_hash"));
});

test("Adapter enforces email normalization, duplicate email prevention, immutable provider ID, and session expiry", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const adapter = createLibsqlStudentAdapter(getDb);

    assert.equal(normalizeEmail("  Student.One@Gmail.COM "), "student.one@gmail.com");

    const user1 = await adapter.createUser({
      id: "ignored",
      email: "  Student.One@Gmail.COM ",
      emailVerified: new Date("2026-12-01T10:00:00Z"),
      name: "زهرا محمدی",
      image: null,
    });

    assert.equal(user1.email, "student.one@gmail.com");

    await adapter.linkAccount({
      userId: user1.id,
      type: "oidc",
      provider: "google",
      providerAccountId: "google-sub-111",
      access_token: "secret-should-not-be-stored",
      refresh_token: "refresh-should-not-be-stored",
    });

    // OAuth tokens are never stored in student_oauth_accounts
    const oauthRow = await db.execute({
      sql: "SELECT * FROM student_oauth_accounts WHERE user_id = ?",
      args: [user1.id],
    });
    assert.equal(oauthRow.rows.length, 1);
    assert.equal(oauthRow.rows[0].provider_account_id, "google-sub-111");
    assert.equal("access_token" in oauthRow.rows[0], false);

    // Lookup by normalized email (case-insensitive + trimmed)
    const byEmail = await adapter.getUserByEmail("STUDENT.ONE@gmail.com ");
    assert.equal(byEmail?.id, user1.id);

    // Lookup by immutable providerAccountId
    const byAccount = await adapter.getUserByAccount({
      provider: "google",
      providerAccountId: "google-sub-111",
    });
    assert.equal(byAccount?.id, user1.id);

    // Duplicate email rejected at DB level
    await assert.rejects(
      adapter.createUser({
        id: "ignored-2",
        email: "student.one@GMAIL.com",
        emailVerified: new Date(),
        name: "Duplicate",
        image: null,
      })
    );

    // Linking a different Google sub onto the same user is rejected
    await assert.rejects(
      adapter.linkAccount({
        userId: user1.id,
        type: "oidc",
        provider: "google",
        providerAccountId: "google-sub-999",
      })
    );

    // Active session resolves; expired session is rejected and purged
    const activeToken = "sess-active-123";
    const expiredToken = "sess-expired-456";
    await adapter.createSession({
      sessionToken: activeToken,
      userId: user1.id,
      expires: new Date(Date.now() + 60_000),
    });
    await adapter.createSession({
      sessionToken: expiredToken,
      userId: user1.id,
      expires: new Date(Date.now() - 60_000),
    });

    const validSession = await adapter.getSessionAndUser(activeToken);
    assert.equal(validSession?.user.id, user1.id);

    const expiredSession = await adapter.getSessionAndUser(expiredToken);
    assert.equal(expiredSession, null);

    const remainingExpired = await db.execute({
      sql: "SELECT session_token FROM student_sessions WHERE session_token = ?",
      args: [expiredToken],
    });
    assert.equal(remainingExpired.rows.length, 0);
  });
});

test("Minimal student profile validation enforces required fields, grade-or-birthYear rule, and rejects extra personal info", async () => {
  // Prefill splits Google display names cleanly
  assert.deepEqual(splitGoogleDisplayName("سارا احمدی", "سارا", "احمدی"), {
    firstName: "سارا",
    lastName: "احمدی",
  });
  assert.deepEqual(splitGoogleDisplayName("علی رضایی پور", null, null), {
    firstName: "علی",
    lastName: "رضایی پور",
  });

  // Missing firstName / lastName / gender
  assert.equal(
    validateStudentProfileInput({
      firstName: " ",
      lastName: "احمدی",
      gender: "female",
      grade: 12,
      birthYear: null,
    }).ok,
    false
  );
  assert.equal(
    validateStudentProfileInput({
      firstName: "سارا",
      lastName: "",
      gender: "female",
      grade: 12,
      birthYear: null,
    }).ok,
    false
  );
  assert.equal(
    validateStudentProfileInput({
      firstName: "سارا",
      lastName: "احمدی",
      gender: "other",
      grade: 12,
      birthYear: null,
    }).ok,
    false
  );

  // Neither grade nor birthYear provided -> rejected
  const neitherRes = validateStudentProfileInput({
    firstName: "سارا",
    lastName: "احمدی",
    gender: "female",
    grade: null,
    birthYear: null,
  });
  assert.equal(neitherRes.ok, false);
  if (!neitherRes.ok) {
    assert.ok(neitherRes.fieldErrors.gradeOrBirthYear);
  }

  // Full birth date rejected; only 4-digit year allowed
  assert.equal(
    validateStudentProfileInput({
      firstName: "سارا",
      lastName: "احمدی",
      gender: "female",
      grade: null,
      birthYear: "1387/05/12",
    }).ok,
    false
  );

  // Disallowed personal fields rejected
  assert.equal(
    validateStudentProfileInput({
      firstName: "سارا",
      lastName: "احمدی",
      gender: "female",
      grade: 12,
      birthYear: null,
      phone: "09120000000",
    }).ok,
    false
  );

  // Valid with grade only
  const gradeOnly = validateStudentProfileInput({
    firstName: "سارا",
    lastName: "احمدی",
    gender: "female",
    grade: 11,
    birthYear: null,
  });
  assert.equal(gradeOnly.ok, true);

  // Valid with Persian-digit birthYear only
  const birthYearOnly = validateStudentProfileInput({
    firstName: "متین",
    lastName: "کریمی",
    gender: "male",
    grade: null,
    birthYear: "۱۳۸۶",
  });
  assert.equal(birthYearOnly.ok, true);
  if (birthYearOnly.ok) {
    assert.equal(birthYearOnly.data.birthYear, 1386);
    assert.equal(birthYearOnly.data.grade, null);
  }

  // Valid with both grade and birthYear
  const both = validateStudentProfileInput({
    firstName: "زهرا",
    lastName: "حسینی",
    gender: "female",
    grade: 12,
    birthYear: 1387,
  });
  assert.equal(both.ok, true);

  // Gender copy helper works strictly for icons/wording
  assert.equal(getStudentGenderCopy("female").labelFa, "دختر");
  assert.equal(getStudentGenderCopy("male").labelFa, "پسر");

  // DB constraint & repository check
  await withIsolatedDb(async (db, getDb) => {
    const adapter = createLibsqlStudentAdapter(getDb);
    const unverifiedUser = await adapter.createUser({
      id: "u-unverified",
      email: "unverified@gmail.com",
      emailVerified: null,
      name: "Unverified",
      image: null,
    });

    // Cannot complete profile without verified Google email
    const unverifiedSave = await upsertStudentProfile(
      unverifiedUser.id,
      {
        firstName: "زهرا",
        lastName: "حسینی",
        gender: "female",
        grade: 12,
        birthYear: null,
      },
      getDb
    );
    assert.equal(unverifiedSave.ok, false);
    assert.equal(unverifiedSave.status, 403);

    await recordGoogleSignInMetadata(
      {
        userId: unverifiedUser.id,
        email: "unverified@gmail.com",
        emailVerified: true,
        googleName: "زهرا حسینی",
      },
      getDb
    );

    const saved = await upsertStudentProfile(
      unverifiedUser.id,
      {
        firstName: "زهرا",
        lastName: "حسینی",
        gender: "female",
        grade: 12,
        birthYear: 1387,
      },
      getDb
    );
    assert.equal(saved.ok, true);

    const loaded = await getStudentAccountAndProfile(unverifiedUser.id, getDb);
    assert.equal(loaded?.profile?.email, "unverified@gmail.com");
    assert.equal(loaded?.profile?.grade, 12);
    assert.equal(loaded?.profile?.birthYear, 1387);

    // Direct DB insert violating (grade IS NOT NULL OR birth_year IS NOT NULL) fails
    await assert.rejects(
      db.execute({
        sql: `INSERT INTO student_profiles (user_id, first_name, last_name, gender, grade, birth_year, created_at, updated_at)
              VALUES (?, 'A', 'B', 'female', NULL, NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        args: [unverifiedUser.id],
      })
    );
  });
});

test("Exam Mode per-question answers are strictly prohibited in sync payloads, repository, and DB", async () => {
  // 1. Validation rejects Exam Mode answers & active/review exam keys
  const rejectedExamAnswers = validateAndNormalizeSyncPayload({
    results: [
      {
        packageId: "logic-10-pkg-01",
        attemptId: "att-exam-1",
        mode: "exam",
        correctCount: 15,
        incorrectCount: 5,
        unansweredCount: 5,
        percentage: 53.3,
        completedAt: "2026-12-10T10:00:00.000Z",
        answers: { q1: 0, q2: 1 },
      },
    ],
  });
  assert.equal(rejectedExamAnswers.ok, false);

  const rejectedTopLevel = validateAndNormalizeSyncPayload({
    results: [],
    activeExamSessions: { "logic-10-pkg-01": {} },
  });
  assert.equal(rejectedTopLevel.ok, false);

  const rejectedReviewKey = validateAndNormalizeSyncPayload({
    results: [],
    examReview: { "logic-10-pkg-01": { answers: { q1: 1 } } },
  });
  assert.equal(rejectedReviewKey.ok, false);

  const rejectedProtoKey = validateAndNormalizeSyncPayload({
    results: [
      {
        packageId: "logic-10-pkg-01",
        attemptId: "att-proto",
        mode: "practice",
        correctCount: 1,
        incorrectCount: 0,
        unansweredCount: 24,
        percentage: 4,
        completedAt: "2026-12-10T10:00:00.000Z",
        answers: JSON.parse('{"__proto__": 1}'),
      },
    ],
  });
  assert.equal(rejectedProtoKey.ok, false);

  const rejectedFarFuture = validateAndNormalizeSyncPayload({
    results: [
      {
        packageId: "logic-10-pkg-01",
        attemptId: "att-future",
        mode: "practice",
        correctCount: 1,
        incorrectCount: 0,
        unansweredCount: 24,
        percentage: 4,
        completedAt: "2099-01-01T00:00:00.000Z",
        answers: { q1: 1 },
      },
    ],
  });
  assert.equal(rejectedFarFuture.ok, false);

  // 2. Client sanitizer strips exam answers if ever passed
  const sanitizedExam = sanitizeResultForSync({
    packageId: "logic-10-pkg-01",
    attemptId: "att-exam-2",
    mode: "exam",
    correctCount: 20,
    incorrectCount: 2,
    unansweredCount: 3,
    percentage: 77.3,
    completedAt: "2026-12-10T10:00:00.000Z",
    answers: { q1: 2 },
  });
  assert.equal(sanitizedExam.answers, undefined);

  // 3. DB CHECK constraint rejects exam rows with non-null practice_answers_json
  await withIsolatedDb(async (db, getDb) => {
    const adapter = createLibsqlStudentAdapter(getDb);
    const user = await adapter.createUser({
      id: "u1",
      email: "exam-check@gmail.com",
      emailVerified: new Date(),
      name: "Student",
      image: null,
    });
    await upsertStudentProfile(
      user.id,
      { firstName: "دانش‌آموز", lastName: "یک", gender: "female", grade: 12, birthYear: null },
      getDb
    );

    await assert.rejects(
      db.execute({
        sql: `INSERT INTO student_package_progress (
                user_id, package_id, latest_attempt_id, mode, correct_count, incorrect_count,
                unanswered_count, percentage, completed_at, practice_answers_json, updated_at
              ) VALUES (?, 'logic-10-pkg-01', 'att-bad', 'exam', 10, 5, 10, 33.3, '2026-12-10T10:00:00Z', '{"q1":0}', '2026-12-10T10:00:00Z')`,
        args: [user.id],
      })
    );

    // Aggregate exam summary (without answers) syncs cleanly
    const syncRes = await syncStudentProgress(
      user.id,
      {
        results: [
          {
            packageId: "logic-10-pkg-01",
            attemptId: "att-exam-ok",
            mode: "exam",
            correctCount: 18,
            incorrectCount: 3,
            unansweredCount: 4,
            percentage: 68,
            durationSeconds: 1500,
            elapsedSeconds: 1200,
            timedOut: false,
            completedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
      },
      getDb
    );
    assert.equal(syncRes.ok, true);
    if (syncRes.ok) {
      assert.equal(syncRes.resultsMap["logic-10-pkg-01"].mode, "exam");
      assert.equal(syncRes.resultsMap["logic-10-pkg-01"].answers, undefined);
    }
  });
});

test("Guest migration, idempotent sync, conflict resolution, resets, concurrency, and cross-user isolation", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const adapter = createLibsqlStudentAdapter(getDb);
    const userA = await adapter.createUser({
      id: "a",
      email: "student.a@gmail.com",
      emailVerified: new Date(),
      name: "A",
      image: null,
    });
    const userB = await adapter.createUser({
      id: "b",
      email: "student.b@gmail.com",
      emailVerified: new Date(),
      name: "B",
      image: null,
    });
    await upsertStudentProfile(
      userA.id,
      { firstName: "الف", lastName: "اول", gender: "male", grade: 11, birthYear: null },
      getDb
    );
    await upsertStudentProfile(
      userB.id,
      { firstName: "ب", lastName: "دوم", gender: "female", grade: 12, birthYear: null },
      getDb
    );

    // Legacy guest result without attemptId gets deterministic stable ID
    const legacyResult = {
      packageId: "arabic-10-pkg-01",
      mode: "practice",
      correctCount: 20,
      incorrectCount: 5,
      unansweredCount: 0,
      percentage: 80,
      completedAt: "2026-12-10T08:00:00.000Z",
      answers: { q1: 1, q2: 2 },
    };

    const expectedLegacyId = computeDeterministicLegacyAttemptId({
      packageId: "arabic-10-pkg-01",
      mode: "practice",
      completedAt: "2026-12-10T08:00:00.000Z",
      correctCount: 20,
      incorrectCount: 5,
      unansweredCount: 0,
    });

    // First sync migrates guest progress & records hashed visitor token
    const firstSync = await syncStudentProgress(
      userA.id,
      {
        results: [legacyResult],
        visitorToken: "guest-device-token-123456",
        migrateGuest: true,
      },
      getDb
    );
    assert.equal(firstSync.ok, true);
    if (firstSync.ok) {
      assert.equal(firstSync.summary.insertedAttempts, 1);
      assert.equal(
        firstSync.resultsMap["arabic-10-pkg-01"].attemptId,
        expectedLegacyId
      );
      assert.deepEqual(firstSync.resultsMap["arabic-10-pkg-01"].answers, {
        q1: 1,
        q2: 2,
      });
    }

    const visitorLinks = await db.execute({
      sql: "SELECT visitor_token_hash FROM student_visitor_links WHERE user_id = ?",
      args: [userA.id],
    });
    assert.equal(visitorLinks.rows.length, 1);
    assert.notEqual(
      visitorLinks.rows[0].visitor_token_hash,
      "guest-device-token-123456"
    );

    // Repeating the same sync is 100% idempotent (zero duplicate attempts)
    const repeatSync = await syncStudentProgress(
      userA.id,
      { results: [legacyResult], migrateGuest: true },
      getDb
    );
    assert.equal(repeatSync.ok, true);
    if (repeatSync.ok) {
      assert.equal(repeatSync.summary.insertedAttempts, 0);
      assert.equal(repeatSync.summary.deduplicatedAttempts, 1);
    }

    // Newer cloud completion arrives from Device 2
    const device2Sync = await syncStudentProgress(
      userA.id,
      {
        results: [
          {
            packageId: "arabic-10-pkg-01",
            attemptId: "att-newer-device2",
            mode: "practice",
            correctCount: 24,
            incorrectCount: 1,
            unansweredCount: 0,
            percentage: 96,
            completedAt: "2026-12-12T12:00:00.000Z",
            answers: { q1: 0 },
          },
        ],
      },
      getDb
    );
    assert.equal(device2Sync.ok, true);

    // Older snapshot from Device 1 must NOT overwrite newer Device 2 cloud state
    const olderSync = await syncStudentProgress(
      userA.id,
      {
        results: [
          {
            packageId: "arabic-10-pkg-01",
            attemptId: "att-older-device1",
            mode: "practice",
            correctCount: 10,
            incorrectCount: 15,
            unansweredCount: 0,
            percentage: 40,
            completedAt: "2026-12-11T09:00:00.000Z",
            answers: { q1: 3 },
          },
        ],
      },
      getDb
    );
    assert.equal(olderSync.ok, true);
    if (olderSync.ok) {
      assert.equal(olderSync.summary.keptRemotePackages, 1);
      assert.equal(olderSync.resultsMap["arabic-10-pkg-01"].percentage, 96);
      assert.equal(
        olderSync.resultsMap["arabic-10-pkg-01"].attemptId,
        "att-newer-device2"
      );
    }

    // Cross-user isolation: User B sees empty progress, never User A's
    const userBMap = await getStudentProgressMap(userB.id, getDb);
    assert.deepEqual(userBMap, {});

    // Explicit reset prevents stale older local snapshot from resurrecting progress
    const resetRes = await resetStudentPackageProgress(
      userA.id,
      "arabic-10-pkg-01",
      "2026-12-13T10:00:00.000Z",
      getDb
    );
    assert.equal(resetRes.ok, true);
    assert.deepEqual(await getStudentProgressMap(userA.id, getDb), {});

    const staleAfterReset = await syncStudentProgress(
      userA.id,
      {
        results: [
          {
            packageId: "arabic-10-pkg-01",
            attemptId: "att-stale-before-reset",
            mode: "practice",
            correctCount: 22,
            incorrectCount: 3,
            unansweredCount: 0,
            percentage: 88,
            completedAt: "2026-12-13T09:00:00.000Z",
            answers: { q1: 1 },
          },
        ],
      },
      getDb
    );
    assert.equal(staleAfterReset.ok, true);
    if (staleAfterReset.ok) {
      assert.equal(staleAfterReset.summary.ignoredStaleResets, 1);
      assert.equal(staleAfterReset.resultsMap["arabic-10-pkg-01"], undefined);
    }

    // Concurrent sync calls serialize safely without duplicate rows
    const concurrentBatch = [
      {
        packageId: "logic-10-pkg-02",
        attemptId: "att-conc-1",
        mode: "practice",
        correctCount: 21,
        incorrectCount: 4,
        unansweredCount: 0,
        percentage: 84,
        completedAt: "2026-12-14T10:00:00.000Z",
        answers: { q1: 2 },
      },
      {
        packageId: "history-10-pkg-01",
        attemptId: "att-conc-2",
        mode: "exam",
        correctCount: 19,
        incorrectCount: 3,
        unansweredCount: 3,
        percentage: 72,
        completedAt: "2026-12-14T11:00:00.000Z",
      },
    ];

    const [c1, c2] = await Promise.all([
      syncStudentProgress(userA.id, { results: concurrentBatch }, getDb),
      syncStudentProgress(userA.id, { results: concurrentBatch }, getDb),
    ]);
    assert.equal(c1.ok && c2.ok, true);

    const attemptRows = await db.execute({
      sql: "SELECT COUNT(*) AS cnt FROM student_completed_attempts WHERE user_id = ? AND attempt_id IN ('att-conc-1', 'att-conc-2')",
      args: [userA.id],
    });
    assert.equal(Number(attemptRows.rows[0].cnt), 2);
  });

  // Deterministic tie-breaker pure check
  const tieWin = resolvePackageProgressConflict(
    {
      attemptId: "att-b",
      mode: "practice",
      completedAt: "2026-12-14T10:00:00.000Z",
      percentage: 80,
      answers: { q1: 0 },
    },
    {
      attemptId: "att-a",
      mode: "practice",
      completedAt: "2026-12-14T10:00:00.000Z",
      percentage: 80,
      hasPracticeAnswers: false,
      resetAt: null,
    }
  );
  assert.equal(tieWin, "accept_incoming");
});

test("Client storage handles pending sync retries and clears user-scoped + exam data on sign-out for shared browsers", () => {
  withMockWindow(({ localStore, sessionStore }) => {
    // Guest completes a package before signing in
    saveCompletedResult({
      packageId: "logic-10-pkg-01",
      attemptId: "guest-att-1",
      mode: "practice",
      correctCount: 20,
      incorrectCount: 5,
      unansweredCount: 0,
      percentage: 80,
      completedAt: "2026-12-14T10:00:00.000Z",
      answers: { q1: 1 },
    });
    assert.equal(getResultsOwner(), "guest");

    // Signing in as user-a immediately claims guest data into user-a's queue and sets owner
    prepareStorageForAuthenticatedUser("user-a");
    assert.equal(getResultsOwner(), "user-a");
    const claimedPending = readPendingSyncState("user-a");
    assert.equal(claimedPending.hasPendingGuestMigration, true);
    assert.ok(claimedPending.results["guest-att-1"]);

    // Active/session exam state created while signed in as user-a
    localStore.set(`${ACTIVE_EXAM_PREFIX}logic-10-pkg-03`, '{"attemptId":"ex-1"}');
    localStore.set(FINALIZED_ATTEMPTS_KEY, '{"ex-1":{"packageId":"logic-10-pkg-03","finalizedAtMs":1}}');
    sessionStore.set(`${EXAM_REVIEW_PREFIX}logic-10-pkg-03`, '{"attemptId":"ex-1"}');
    localStore.set(NAME_KEY, "زهرا");

    // Failed sync keeps pending retry queue intact and strips exam answers
    enqueuePendingSyncResult("user-a", {
      packageId: "logic-10-pkg-02",
      attemptId: "att-retry-1",
      mode: "exam",
      correctCount: 15,
      incorrectCount: 3,
      unansweredCount: 7,
      percentage: 56,
      completedAt: "2026-12-14T11:00:00.000Z",
      answers: { q1: 0 }, // must be stripped immediately
    });
    const pendingBefore = readPendingSyncState("user-a");
    assert.equal(pendingBefore.results["att-retry-1"].answers, undefined);

    // Retry succeeds -> cloud map replaces localStorage and sets owner
    replaceSyncedResultsMap("user-a", {
      "logic-10-pkg-01": {
        packageId: "logic-10-pkg-01",
        attemptId: "guest-att-1",
        mode: "practice",
        correctCount: 20,
        incorrectCount: 5,
        unansweredCount: 0,
        percentage: 80,
        completedAt: "2026-12-14T10:00:00.000Z",
        answers: { q1: 1 },
      },
    });
    clearPendingSyncItems("user-a", ["guest-att-1", "att-retry-1"], [], true);
    assert.equal(getResultsOwner(), "user-a");
    assert.equal(Object.keys(readPendingSyncState("user-a").results).length, 0);

    // Pending reset queues cleanly
    enqueuePendingPackageReset("user-a", "logic-10-pkg-01", "2026-12-14T12:00:00.000Z");
    assert.ok(readPendingSyncState("user-a").resets["logic-10-pkg-01"]);

    // Sign out clears user-a results, name, pending sync, and exam storage so user-b never inherits them
    clearUserScopedStorageOnSignOut("user-a");
    assert.deepEqual(getCompletedResultsMap(), {});
    assert.equal(getResultsOwner(), "guest");
    assert.equal(localStore.get(RESULTS_KEY), undefined);
    assert.equal(localStore.get(NAME_KEY), undefined);
    assert.equal(localStore.get(RESULTS_OWNER_KEY), "guest");
    assert.equal(localStore.get(`${ACTIVE_EXAM_PREFIX}logic-10-pkg-03`), undefined);
    assert.equal(localStore.get(FINALIZED_ATTEMPTS_KEY), undefined);
    assert.equal(sessionStore.get(`${EXAM_REVIEW_PREFIX}logic-10-pkg-03`), undefined);

    // Direct user switch on shared browser wipes previous user's cache immediately
    replaceSyncedResultsMap("user-a", {
      "logic-10-pkg-01": {
        packageId: "logic-10-pkg-01",
        attemptId: "att-a",
        mode: "practice",
        correctCount: 25,
        incorrectCount: 0,
        unansweredCount: 0,
        percentage: 100,
        completedAt: "2026-12-14T12:00:00.000Z",
      },
    });
    prepareStorageForAuthenticatedUser("user-b");
    assert.equal(getResultsOwner(), "user-b");
    assert.deepEqual(getCompletedResultsMap(), {});

    // Pure guest mode sign-out check does not wipe unmigrated guest progress
    clearUserScopedStorageOnSignOut("user-b");
    setResultsOwner("guest");
    saveCompletedResult({
      packageId: "philosophy-11-pkg-01",
      attemptId: "guest-att-2",
      mode: "practice",
      correctCount: 18,
      incorrectCount: 7,
      unansweredCount: 0,
      percentage: 72,
      completedAt: "2026-12-14T13:00:00.000Z",
      answers: { q1: 2 },
    });
    clearUserScopedStorageOnSignOut("user-b");
    assert.ok(getCompletedResultsMap()["philosophy-11-pkg-01"]);
  });
});

test("Student API routes delegate to authorized handlers and ignore client-supplied identity", () => {
  const handlersSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "student-api-handlers.ts"),
    "utf-8"
  );
  const profileRoute = fs.readFileSync(
    path.join(ROOT, "src", "app", "api", "student", "profile", "route.ts"),
    "utf-8"
  );
  const syncRoute = fs.readFileSync(
    path.join(ROOT, "src", "app", "api", "student", "sync", "route.ts"),
    "utf-8"
  );
  const resetRoute = fs.readFileSync(
    path.join(ROOT, "src", "app", "api", "student", "progress", "reset", "route.ts"),
    "utf-8"
  );

  assert.ok(profileRoute.includes("handleStudentProfileGet"));
  assert.ok(profileRoute.includes("handleStudentProfilePut"));
  assert.ok(syncRoute.includes("handleStudentSyncGet"));
  assert.ok(syncRoute.includes("handleStudentSyncPost"));
  assert.ok(resetRoute.includes("handleStudentProgressResetPost"));

  assert.ok(handlersSrc.includes("authenticateStudent(deps)"));
  assert.ok(handlersSrc.includes("_ignoredEmail"));
  assert.ok(handlersSrc.includes("_ignoredUserId"));
});
