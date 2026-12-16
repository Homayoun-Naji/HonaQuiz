import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { Auth } from "@auth/core";
import { runSchemaInit } from "../src/lib/db.ts";
import {
  DUMMY_ADMIN_PASSWORD_HASH,
  hashAdminPassword,
  validateAdminPasswordPolicy,
  verifyAdminPassword,
} from "../src/lib/admin-password.ts";
import {
  ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS,
  createDatabaseSessionWithMethod,
  createLibsqlStudentAdapter,
  getSessionAuthMethod,
} from "../src/lib/student-auth-adapter.ts";
import { createStudentAuthConfig } from "../src/lib/student-auth-config.ts";
import { recordGoogleSignInMetadata } from "../src/lib/student-profile-repository.ts";
import {
  authenticateSuperAdminWithPassword,
  bootstrapSuperAdmin,
  changeSuperAdminPassword,
  createAdminAccount,
  getSuperAdminSecurityStatus,
  listAdminAccounts,
  resolveAdminAccessFromUser,
  resolveAdminPasswordSessionEligibility,
  setupSuperAdminPassword,
  updateAdminRole,
} from "../src/lib/admin-auth-repository.ts";
import {
  handleAdminAdminsGet,
  handleAdminPasswordGet,
  handleAdminPasswordPatch,
  handleAdminPasswordPost,
  handleAdminUsersGet,
} from "../src/lib/admin-api-handlers.ts";

const ROOT = process.cwd();
const VALID_PW_1 = "StrongFallback!2026";
const VALID_PW_2 = "RotatedVaultKey#2027";

async function withIsolatedDb(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-super-pw-"));
  const dbPath = path.join(tmpDir, "auth.db");
  const db = createClient({ url: `file:${dbPath}` });
  await runSchemaInit(db);
  const getDb = async () => db;
  try {
    await fn(db, getDb, dbPath);
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function createGoogleUserAndSignIn(
  getDb,
  { email, verified = true, name = "کاربر تست", linkGoogle = true }
) {
  const adapter = createLibsqlStudentAdapter(getDb);
  const user = await adapter.createUser({
    id: "ignored",
    email,
    emailVerified: verified ? new Date("2026-12-01T10:00:00Z") : null,
    name,
    image: "https://lh3.googleusercontent.com/a/example",
  });
  if (linkGoogle) {
    await adapter.linkAccount({
      userId: user.id,
      type: "oidc",
      provider: "google",
      providerAccountId: `sub-${email}`,
    });
  }
  if (verified) {
    await recordGoogleSignInMetadata(
      {
        userId: user.id,
        email,
        emailVerified: true,
        googleName: name,
      },
      getDb
    );
  }
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    name: user.name ?? null,
    image: user.image ?? null,
    googleGivenName: null,
    googleFamilyName: null,
    profileCompleted: false,
    profile: null,
  };
}

test("Password policy and scrypt hashing enforce strong passwords and timing-safe verification", async () => {
  assert.equal(validateAdminPasswordPolicy("short1A!").ok, false);
  assert.equal(validateAdminPasswordPolicy("alllowercase1234!").ok, false);
  assert.equal(validateAdminPasswordPolicy("ALLUPPERCASE1234!").ok, false);
  assert.equal(validateAdminPasswordPolicy("NoDigitsOrSymbolsHere").ok, false);
  assert.equal(
    validateAdminPasswordPolicy("SuperBoss123!@", "superboss@gmail.com").ok,
    false
  );
  assert.equal(
    validateAdminPasswordPolicy("   ").ok,
    false
  );

  const okPolicy = validateAdminPasswordPolicy(VALID_PW_1, "boss@gmail.com");
  assert.equal(okPolicy.ok, true);

  const hash = await hashAdminPassword(VALID_PW_1);
  assert.ok(hash.startsWith("scrypt$N=32768,r=8,p=1$"));
  assert.equal(hash.includes(VALID_PW_1), false);
  assert.equal(await verifyAdminPassword(VALID_PW_1, hash), true);
  assert.equal(await verifyAdminPassword("WrongPass!2026", hash), false);
  assert.equal(await verifyAdminPassword(VALID_PW_1, DUMMY_ADMIN_PASSWORD_HASH), false);
  assert.equal(await verifyAdminPassword(VALID_PW_1, "malformed-hash"), false);
});

test("Legacy schema upgrade adds password and session auth_method columns without breaking existing rows", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-legacy-admin-"));
  const dbPath = path.join(tmpDir, "legacy.db");
  const db = createClient({ url: `file:${dbPath}` });
  try {
    await db.batch([
      `CREATE TABLE admin_accounts (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        email_normalized TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN')),
        granted_by_email TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `INSERT INTO admin_accounts (id, email, email_normalized, role, granted_by_email, created_at, updated_at)
       VALUES ('adm-1', 'boss@gmail.com', 'boss@gmail.com', 'SUPER_ADMIN', 'bootstrap', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')`,
      `CREATE TABLE student_accounts (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        email_normalized TEXT NOT NULL UNIQUE,
        email_verified TEXT,
        google_name TEXT,
        google_given_name TEXT,
        google_family_name TEXT,
        avatar_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT
      )`,
      `INSERT INTO student_accounts (id, email, email_normalized, email_verified, created_at, updated_at)
       VALUES ('usr-1', 'boss@gmail.com', 'boss@gmail.com', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')`,
      `CREATE TABLE student_sessions (
        session_token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `INSERT INTO student_sessions (session_token, user_id, expires, created_at)
       VALUES ('legacy-sess', 'usr-1', '2099-01-01T00:00:00Z', '2026-12-01T00:00:00Z')`,
    ]);

    await runSchemaInit(db, { isLocalFile: true });

    const admCols = await db.execute("PRAGMA table_info(admin_accounts)");
    const admColNames = new Set(admCols.rows.map((r) => String(r.name)));
    assert.ok(admColNames.has("password_hash"));
    assert.ok(admColNames.has("password_configured_at"));
    assert.ok(admColNames.has("password_updated_at"));
    assert.ok(admColNames.has("first_google_login_at"));

    const sessCols = await db.execute("PRAGMA table_info(student_sessions)");
    assert.ok(sessCols.rows.some((r) => String(r.name) === "auth_method"));

    const existingAdmins = await listAdminAccounts(async () => db);
    assert.equal(existingAdmins.length, 1);
    assert.equal(existingAdmins[0].email, "boss@gmail.com");

    const method = await getSessionAuthMethod("legacy-sess", async () => db);
    assert.equal(method, "google");
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Initial setup: Google verification required, single-shot atomic setup, ordinary ADMIN/students blocked", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const boot = await bootstrapSuperAdmin("Boss.Admin@GMAIL.com", getDb);
    assert.equal(boot.ok, true);

    // Before first Google login, password login fails
    const preGoogleLogin = await authenticateSuperAdminWithPassword(
      { email: "boss.admin@gmail.com", password: VALID_PW_1, clientIp: "1.1.1.1" },
      getDb
    );
    assert.equal(preGoogleLogin.ok, false);
    assert.equal(preGoogleLogin.code, "INVALID_CREDENTIALS");

    // Unrelated Google user cannot access SUPER_ADMIN
    const unrelatedUser = await createGoogleUserAndSignIn(getDb, {
      email: "intruder@gmail.com",
      verified: true,
    });
    const unrelatedAccess = await resolveAdminAccessFromUser(unrelatedUser, getDb);
    assert.equal(unrelatedAccess.ok, false);
    assert.equal(unrelatedAccess.status, 403);

    // Unverified Google user matching bootstrap email cannot access SUPER_ADMIN or set password
    const unverifiedUser = await createGoogleUserAndSignIn(getDb, {
      email: "boss.admin@gmail.com",
      verified: false,
      linkGoogle: false,
    });
    const unverifiedAccess = await resolveAdminAccessFromUser(unverifiedUser, getDb);
    assert.equal(unverifiedAccess.ok, false);
    assert.equal(unverifiedAccess.status, 403);

    const setupBeforeVerify = await setupSuperAdminPassword(
      {
        adminId: boot.admin.id,
        userId: unverifiedUser.id,
        email: boot.admin.email,
        newPassword: VALID_PW_1,
        confirmPassword: VALID_PW_1,
      },
      getDb
    );
    assert.equal(setupBeforeVerify.ok, false);
    assert.equal(setupBeforeVerify.status, 403);

    // Verify Google login completes cleanly for designated SUPER_ADMIN
    await recordGoogleSignInMetadata(
      {
        userId: unverifiedUser.id,
        email: "boss.admin@gmail.com",
        emailVerified: true,
        googleName: "مدیر کل",
      },
      getDb
    );
    const adapter = createLibsqlStudentAdapter(getDb);
    await adapter.linkAccount({
      userId: unverifiedUser.id,
      type: "oidc",
      provider: "google",
      providerAccountId: "sub-boss-real",
    });
    const verifiedSuperUser = {
      ...unverifiedUser,
      emailVerified: new Date(),
    };

    const superAccess = await resolveAdminAccessFromUser(verifiedSuperUser, getDb);
    assert.equal(superAccess.ok, true);
    assert.equal(superAccess.session.role, "SUPER_ADMIN");

    const statusBefore = await getSuperAdminSecurityStatus(
      {
        adminId: boot.admin.id,
        userId: verifiedSuperUser.id,
        authMethod: "google",
      },
      getDb
    );
    assert.deepEqual(statusBefore, {
      passwordConfigured: false,
      googleLoginCompleted: true,
      authMethod: "google",
    });

    // Create ordinary ADMIN and student accounts and ensure neither can setup SUPER_ADMIN password
    const createdAdmin = await createAdminAccount(
      { email: "editor@gmail.com", role: "ADMIN", grantedByEmail: boot.admin.email },
      getDb
    );
    assert.equal(createdAdmin.ok, true);
    const editorUser = await createGoogleUserAndSignIn(getDb, {
      email: "editor@gmail.com",
      verified: true,
    });

    const adminPostRes = await handleAdminPasswordPost(
      new Request("http://localhost/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: VALID_PW_1, confirmPassword: VALID_PW_1 }),
      }),
      {
        requireAdmin: () => resolveAdminAccessFromUser(editorUser, getDb),
        requireSuperAdmin: () => resolveAdminAccessFromUser(editorUser, getDb),
        getDb,
      }
    );
    assert.equal(adminPostRes.status, 403);

    const studentPostRes = await handleAdminPasswordPost(
      new Request("http://localhost/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: VALID_PW_1, confirmPassword: VALID_PW_1 }),
      }),
      {
        requireAdmin: () => resolveAdminAccessFromUser(unrelatedUser, getDb),
        requireSuperAdmin: () => resolveAdminAccessFromUser(unrelatedUser, getDb),
        getDb,
      }
    );
    assert.equal(studentPostRes.status, 403);

    // Concurrent setup attempts: only 1 succeeds, the second gets 409 (no overwrite)
    const [s1, s2] = await Promise.all([
      handleAdminPasswordPost(
        new Request("http://localhost/api/admin/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newPassword: VALID_PW_1, confirmPassword: VALID_PW_1 }),
        }),
        {
          requireAdmin: () => resolveAdminAccessFromUser(verifiedSuperUser, getDb),
          requireSuperAdmin: () => resolveAdminAccessFromUser(verifiedSuperUser, getDb),
          getDb,
        }
      ),
      handleAdminPasswordPost(
        new Request("http://localhost/api/admin/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newPassword: VALID_PW_2, confirmPassword: VALID_PW_2 }),
        }),
        {
          requireAdmin: () => resolveAdminAccessFromUser(verifiedSuperUser, getDb),
          requireSuperAdmin: () => resolveAdminAccessFromUser(verifiedSuperUser, getDb),
          getDb,
        }
      ),
    ]);
    const statuses = [s1.status, s2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    // Repeated setup refuses with 409 and preserves original password
    const repeatSetup = await handleAdminPasswordPost(
      new Request("http://localhost/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: VALID_PW_2, confirmPassword: VALID_PW_2 }),
      }),
      {
        requireAdmin: () => resolveAdminAccessFromUser(verifiedSuperUser, getDb),
        requireSuperAdmin: () => resolveAdminAccessFromUser(verifiedSuperUser, getDb),
        getDb,
      }
    );
    assert.equal(repeatSetup.status, 409);

    // Confirm stored hash is NOT plaintext and matches whichever concurrent setup won
    const row = await db.execute({
      sql: "SELECT password_hash FROM admin_accounts WHERE id = ?",
      args: [boot.admin.id],
    });
    const storedHash = String(row.rows[0].password_hash);
    assert.ok(storedHash.startsWith("scrypt$"));
    assert.equal(storedHash.includes(VALID_PW_1), false);
    assert.equal(storedHash.includes(VALID_PW_2), false);
  });
});

test("Password login, RBAC enforcement, session lifecycle, and demotion cleanup", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const boot = await bootstrapSuperAdmin("super@gmail.com", getDb);
    const superUser = await createGoogleUserAndSignIn(getDb, {
      email: "super@gmail.com",
      verified: true,
      name: "مدیر کل",
    });
    await createAdminAccount(
      { email: "ordinary.admin@gmail.com", role: "ADMIN", grantedByEmail: "super@gmail.com" },
      getDb
    );
    await createGoogleUserAndSignIn(getDb, {
      email: "ordinary.admin@gmail.com",
      verified: true,
    });
    await createGoogleUserAndSignIn(getDb, {
      email: "student@gmail.com",
      verified: true,
    });

    // Unconfigured SUPER_ADMIN cannot login via password yet
    const unconfiguredAttempt = await authenticateSuperAdminWithPassword(
      { email: "super@gmail.com", password: VALID_PW_1, clientIp: "10.0.0.1" },
      getDb
    );
    assert.equal(unconfiguredAttempt.ok, false);
    assert.equal(unconfiguredAttempt.code, "INVALID_CREDENTIALS");

    // Configure password
    const setupRes = await setupSuperAdminPassword(
      {
        adminId: boot.admin.id,
        userId: superUser.id,
        email: boot.admin.email,
        newPassword: VALID_PW_1,
        confirmPassword: VALID_PW_1,
      },
      getDb
    );
    assert.equal(setupRes.ok, true);

    // Correct SUPER_ADMIN credentials succeed (case/whitespace normalized)
    const loginOk = await authenticateSuperAdminWithPassword(
      { email: "  SUPER@gmail.COM ", password: VALID_PW_1, clientIp: "10.0.0.1" },
      getDb
    );
    assert.equal(loginOk.ok, true);
    if (loginOk.ok) {
      assert.equal(loginOk.user.id, superUser.id);
      assert.equal(loginOk.user.email, "super@gmail.com");
      assert.equal(await resolveAdminPasswordSessionEligibility(loginOk.user.id, getDb), true);
    }

    // Wrong password fails with generic error
    const wrongPw = await authenticateSuperAdminWithPassword(
      { email: "super@gmail.com", password: "WrongPassword!99", clientIp: "10.0.0.2" },
      getDb
    );
    assert.equal(wrongPw.ok, false);
    assert.equal(wrongPw.code, "INVALID_CREDENTIALS");

    // Ordinary ADMIN and student fail with identical generic error
    const adminAttempt = await authenticateSuperAdminWithPassword(
      { email: "ordinary.admin@gmail.com", password: VALID_PW_1, clientIp: "10.0.0.3" },
      getDb
    );
    assert.deepEqual(adminAttempt, wrongPw);

    const studentAttempt = await authenticateSuperAdminWithPassword(
      { email: "student@gmail.com", password: VALID_PW_1, clientIp: "10.0.0.4" },
      getDb
    );
    assert.deepEqual(studentAttempt, wrongPw);

    const unknownAttempt = await authenticateSuperAdminWithPassword(
      { email: "nobody@gmail.com", password: VALID_PW_1, clientIp: "10.0.0.5" },
      getDb
    );
    assert.deepEqual(unknownAttempt, wrongPw);

    // Credentials session expiry is capped at 12h even when updateSession requests 30d
    const adapter = createLibsqlStudentAdapter(getDb);
    const credToken = "cred-session-token-1";
    await createDatabaseSessionWithMethod(
      {
        sessionToken: credToken,
        userId: superUser.id,
        expires: new Date(Date.now() + ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS * 1000),
        authMethod: "credentials",
      },
      getDb
    );
    const thirtyDaysLater = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const updatedCred = await adapter.updateSession({
      sessionToken: credToken,
      expires: thirtyDaysLater,
    });
    assert.ok(updatedCred);
    assert.ok(
      updatedCred.expires.getTime() <=
        Date.now() + (ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS + 5) * 1000
    );

    // Add a second SUPER_ADMIN so we can demote the first and verify password/sessions are wiped
    const secondSuper = await createAdminAccount(
      { email: "second.super@gmail.com", role: "SUPER_ADMIN", grantedByEmail: "super@gmail.com" },
      getDb
    );
    assert.equal(secondSuper.ok, true);

    const demoteRes = await updateAdminRole(
      {
        targetId: boot.admin.id,
        nextRole: "ADMIN",
        actorAdminId: secondSuper.admin.id,
        actorRole: "SUPER_ADMIN",
      },
      getDb
    );
    assert.equal(demoteRes.ok, true);

    // Demoted admin's password_hash is cleared, credentials session is deleted, and password login fails
    const rawDemoted = await db.execute({
      sql: "SELECT password_hash FROM admin_accounts WHERE id = ?",
      args: [boot.admin.id],
    });
    assert.equal(rawDemoted.rows[0].password_hash, null);
    assert.equal(await adapter.getSessionAndUser(credToken), null);

    const demotedLogin = await authenticateSuperAdminWithPassword(
      { email: "super@gmail.com", password: VALID_PW_1, clientIp: "10.0.0.6" },
      getDb
    );
    assert.equal(demotedLogin.ok, false);
  });
});

test("Password management enforces current password, invalidates password sessions while keeping Google OAuth, and hides sensitive data", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const boot = await bootstrapSuperAdmin("owner@gmail.com", getDb);
    const superUser = await createGoogleUserAndSignIn(getDb, {
      email: "owner@gmail.com",
      verified: true,
    });
    const ordinaryAdminRes = await createAdminAccount(
      { email: "staff@gmail.com", role: "ADMIN", grantedByEmail: "owner@gmail.com" },
      getDb
    );
    assert.equal(ordinaryAdminRes.ok, true);
    const staffUser = await createGoogleUserAndSignIn(getDb, {
      email: "staff@gmail.com",
      verified: true,
    });

    await setupSuperAdminPassword(
      {
        adminId: boot.admin.id,
        userId: superUser.id,
        email: boot.admin.email,
        newPassword: VALID_PW_1,
        confirmPassword: VALID_PW_1,
      },
      getDb
    );

    const adapter = createLibsqlStudentAdapter(getDb);
    const googleSessionToken = "sess-google-keep";
    const pwSessionToken1 = "sess-pw-invalidate-1";
    const pwSessionToken2 = "sess-pw-invalidate-2";
    const expires = new Date(Date.now() + 60 * 60 * 1000);

    await createDatabaseSessionWithMethod(
      { sessionToken: googleSessionToken, userId: superUser.id, expires, authMethod: "google" },
      getDb
    );
    await createDatabaseSessionWithMethod(
      { sessionToken: pwSessionToken1, userId: superUser.id, expires, authMethod: "credentials" },
      getDb
    );
    await createDatabaseSessionWithMethod(
      { sessionToken: pwSessionToken2, userId: superUser.id, expires, authMethod: "credentials" },
      getDb
    );

    // Unauthenticated -> 401
    const unauthGet = await handleAdminPasswordGet({
      requireAdmin: () => resolveAdminAccessFromUser(null, getDb),
      requireSuperAdmin: () => resolveAdminAccessFromUser(null, getDb),
      getDb,
    });
    assert.equal(unauthGet.status, 401);

    // Ordinary ADMIN -> 403
    const staffPatch = await handleAdminPasswordPatch(
      new Request("http://localhost/api/admin/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: VALID_PW_1,
          newPassword: VALID_PW_2,
          confirmPassword: VALID_PW_2,
        }),
      }),
      {
        requireAdmin: () => resolveAdminAccessFromUser(staffUser, getDb),
        requireSuperAdmin: () => resolveAdminAccessFromUser(staffUser, getDb),
        getDb,
      }
    );
    assert.equal(staffPatch.status, 403);

    // Wrong current password -> 403
    const wrongCurrent = await handleAdminPasswordPatch(
      new Request("http://localhost/api/admin/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: "WrongCurrentPass!1",
          newPassword: VALID_PW_2,
          confirmPassword: VALID_PW_2,
        }),
      }),
      {
        requireAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
        requireSuperAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
        getAuthMethod: async () => "google",
        getDb,
      }
    );
    assert.equal(wrongCurrent.status, 403);

    // Valid password change from Google session preserves Google session & invalidates all password sessions
    const validChange = await handleAdminPasswordPatch(
      new Request("http://localhost/api/admin/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: VALID_PW_1,
          newPassword: VALID_PW_2,
          confirmPassword: VALID_PW_2,
        }),
      }),
      {
        requireAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
        requireSuperAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
        getAuthMethod: async () => "google",
        getDb,
      }
    );
    assert.equal(validChange.status, 200);
    const validChangeJson = await validChange.json();
    assert.equal(validChangeJson.reauthRequired, false);

    assert.ok(await adapter.getSessionAndUser(googleSessionToken));
    assert.equal(await adapter.getSessionAndUser(pwSessionToken1), null);
    assert.equal(await adapter.getSessionAndUser(pwSessionToken2), null);

    // Old password fails, new password succeeds
    const oldLogin = await authenticateSuperAdminWithPassword(
      { email: "owner@gmail.com", password: VALID_PW_1, clientIp: "10.0.1.1" },
      getDb
    );
    assert.equal(oldLogin.ok, false);
    const newLogin = await authenticateSuperAdminWithPassword(
      { email: "owner@gmail.com", password: VALID_PW_2, clientIp: "10.0.1.1" },
      getDb
    );
    assert.equal(newLogin.ok, true);

    // Changing password from a credentials session sets reauthRequired: true and deletes that session too
    await createDatabaseSessionWithMethod(
      { sessionToken: "sess-pw-active", userId: superUser.id, expires, authMethod: "credentials" },
      getDb
    );
    const credChange = await handleAdminPasswordPatch(
      new Request("http://localhost/api/admin/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: VALID_PW_2,
          newPassword: VALID_PW_1,
          confirmPassword: VALID_PW_1,
        }),
      }),
      {
        requireAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
        requireSuperAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
        getAuthMethod: async () => "credentials",
        getDb,
      }
    );
    assert.equal(credChange.status, 200);
    const credChangeJson = await credChange.json();
    assert.equal(credChangeJson.reauthRequired, true);
    assert.equal(await adapter.getSessionAndUser("sess-pw-active"), null);

    // Verify zero sensitive password data in API responses
    const superDeps = {
      requireAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
      requireSuperAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
      getAuthMethod: async () => "google",
      getDb,
    };
    const [adminsRes, usersRes, pwStatusRes] = await Promise.all([
      handleAdminAdminsGet(superDeps),
      handleAdminUsersGet(new Request("http://localhost/api/admin/users?view=accounts"), superDeps),
      handleAdminPasswordGet(superDeps),
    ]);

    for (const res of [adminsRes, usersRes, pwStatusRes]) {
      assert.equal(res.status, 200);
      const serialized = JSON.stringify(await res.json());
      assert.equal(serialized.includes("scrypt$"), false);
      assert.equal(serialized.includes("passwordHash"), false);
      assert.equal(serialized.includes("password_hash"), false);
      assert.equal(serialized.includes("passwordConfiguredAt"), false);
      assert.equal(serialized.includes("password_configured_at"), false);
    }

    // Current-password rate limit triggers after 5 wrong currentPassword attempts
    for (let i = 0; i < 5; i++) {
      const attempt = await changeSuperAdminPassword(
        {
          adminId: boot.admin.id,
          userId: superUser.id,
          email: boot.admin.email,
          currentPassword: "BadCurrentPass!123",
          newPassword: VALID_PW_2,
          confirmPassword: VALID_PW_2,
        },
        getDb,
        1_700_000_000_000 + i * 1000
      );
      assert.equal(attempt.ok, false);
    }
    const lockedChange = await changeSuperAdminPassword(
      {
        adminId: boot.admin.id,
        userId: superUser.id,
        email: boot.admin.email,
        currentPassword: VALID_PW_1,
        newPassword: VALID_PW_2,
        confirmPassword: VALID_PW_2,
      },
      getDb,
      1_700_000_010_000
    );
    assert.equal(lockedChange.ok, false);
    assert.equal(lockedChange.status, 429);
  });
});

test("Distributed rate limiting works across independent DB client instances without leaking account existence", async () => {
  await withIsolatedDb(async (_db, getDb, dbPath) => {
    const boot = await bootstrapSuperAdmin("dist.super@gmail.com", getDb);
    const superUser = await createGoogleUserAndSignIn(getDb, {
      email: "dist.super@gmail.com",
      verified: true,
    });
    await setupSuperAdminPassword(
      {
        adminId: boot.admin.id,
        userId: superUser.id,
        email: boot.admin.email,
        newPassword: VALID_PW_1,
        confirmPassword: VALID_PW_1,
      },
      getDb
    );

    // Two independent libSQL clients simulate two separate Vercel serverless function instances
    const instanceA = createClient({ url: `file:${dbPath}` });
    const instanceB = createClient({ url: `file:${dbPath}` });
    const baseMs = 1_700_100_000_000;

    try {
      // 4 failures on instance A, 1 failure on instance B (rotating IPs targeting same email)
      for (let i = 0; i < 4; i++) {
        const resA = await authenticateSuperAdminWithPassword(
          { email: "dist.super@gmail.com", password: "Wrong!1234567", clientIp: `198.51.100.${i}` },
          async () => instanceA,
          baseMs + i * 1000
        );
        assert.equal(resA.ok, false);
        assert.equal(resA.code, "INVALID_CREDENTIALS");
      }

      const fifthOnB = await authenticateSuperAdminWithPassword(
        { email: "dist.super@gmail.com", password: "Wrong!1234567", clientIp: "198.51.100.99" },
        async () => instanceB,
        baseMs + 5000
      );
      assert.equal(fifthOnB.ok, false);
      assert.equal(fifthOnB.code, "RATE_LIMITED");

      // Even the correct password is blocked on instance A during the lockout window
      const lockedOnA = await authenticateSuperAdminWithPassword(
        { email: "dist.super@gmail.com", password: VALID_PW_1, clientIp: "203.0.113.10" },
        async () => instanceA,
        baseMs + 60_000
      );
      assert.equal(lockedOnA.ok, false);
      assert.equal(lockedOnA.code, "RATE_LIMITED");

      // Non-existent email triggers the exact same rate-limit behavior (no enumeration oracle)
      for (let i = 0; i < 4; i++) {
        const fakeRes = await authenticateSuperAdminWithPassword(
          { email: "does.not.exist@gmail.com", password: "Wrong!1234567", clientIp: `192.0.2.${i}` },
          async () => instanceA,
          baseMs + i * 1000
        );
        assert.equal(fakeRes.ok, false);
        assert.equal(fakeRes.code, "INVALID_CREDENTIALS");
      }
      const fakeFifth = await authenticateSuperAdminWithPassword(
        { email: "does.not.exist@gmail.com", password: "Wrong!1234567", clientIp: "192.0.2.99" },
        async () => instanceB,
        baseMs + 5000
      );
      assert.equal(fakeFifth.ok, false);
      assert.equal(fakeFifth.code, "RATE_LIMITED");

      // After 15-minute lockout expires, valid credentials succeed again
      const afterWindow = await authenticateSuperAdminWithPassword(
        { email: "dist.super@gmail.com", password: VALID_PW_1, clientIp: "203.0.113.10" },
        async () => instanceB,
        baseMs + 16 * 60 * 1000
      );
      assert.equal(afterWindow.ok, true);
    } finally {
      instanceA.close();
      instanceB.close();
    }
  });
});

test("Admin UI, student profile isolation, and route authorization checks", () => {
  const adminClientSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "AdminDashboardClient.tsx"),
    "utf-8"
  );
  assert.ok(adminClientSrc.includes('signIn("google"'));
  assert.ok(adminClientSrc.includes('signIn("admin-credentials"'));
  assert.ok(adminClientSrc.includes("SuperAdminPasswordSection"));
  assert.ok(!adminClientSrc.includes("ADMIN_BOOTSTRAP_EMAIL"));

  const pwRouteSrc = fs.readFileSync(
    path.join(ROOT, "src", "app", "api", "admin", "password", "route.ts"),
    "utf-8"
  );
  assert.ok(pwRouteSrc.includes("requireSuperAdminSession"));

  // Student profile login remains strictly Google OAuth with no password form
  const studentProfileClientSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "StudentProfilePageClient.tsx"),
    "utf-8"
  );
  assert.ok(!studentProfileClientSrc.includes("admin-credentials"));
  assert.ok(!studentProfileClientSrc.includes('type="password"'));
});

function applySetCookiesToJar(jar, headers) {
  const setCookies =
    typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const [pair, ...attrs] = raw.split(";");
    const eqIdx = pair.indexOf("=");
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();
    const lowerAttrs = attrs.map((a) => a.trim().toLowerCase());
    const maxAgeZero = lowerAttrs.some((a) => a === "max-age=0");
    if (maxAgeZero || value === "") {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
}

function serializeCookieJar(jar) {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function performAuthHttp(getDb, pathAndQuery, init = {}, jar = new Map()) {
  const headers = new Headers(init.headers ?? {});
  const cookieHeader = serializeCookieJar(jar);
  if (cookieHeader) {
    headers.set("cookie", cookieHeader);
  }
  const req = new Request(`http://localhost:3000${pathAndQuery}`, {
    ...init,
    headers,
  });
  const res = await Auth(req, createStudentAuthConfig(getDb));
  applySetCookiesToJar(jar, res.headers);
  return res;
}

async function fetchCsrfToken(getDb, jar) {
  const csrfRes = await performAuthHttp(getDb, "/api/auth/csrf", { method: "GET" }, jar);
  assert.equal(csrfRes.status, 200);
  const json = await csrfRes.json();
  assert.ok(typeof json.csrfToken === "string" && json.csrfToken.length > 0);
  return json.csrfToken;
}

test("Real Auth.js (@auth/core) HTTP lifecycle: credentials login, cookie, session read, admin APIs, signout, password change, 12h expiry, RBAC & cross-instance", async () => {
  const prevSecret = process.env.AUTH_SECRET;
  const prevGoogleId = process.env.AUTH_GOOGLE_ID;
  const prevGoogleSecret = process.env.AUTH_GOOGLE_SECRET;
  const prevTrustHost = process.env.AUTH_TRUST_HOST;

  process.env.AUTH_SECRET = "test-auth-secret-at-least-32-characters-long-123456";
  process.env.AUTH_GOOGLE_ID = "test-google-client-id";
  process.env.AUTH_GOOGLE_SECRET = "test-google-client-secret";
  process.env.AUTH_TRUST_HOST = "true";

  try {
    await withIsolatedDb(async (db, getDb, dbPath) => {
      const boot = await bootstrapSuperAdmin("super.http@gmail.com", getDb);
      assert.equal(boot.ok, true);
      const superUser = await createGoogleUserAndSignIn(getDb, {
        email: "super.http@gmail.com",
        verified: true,
        name: "مدیر کل HTTP",
      });
      await createAdminAccount(
        { email: "ordinary.http@gmail.com", role: "ADMIN", grantedByEmail: "super.http@gmail.com" },
        getDb
      );
      await createGoogleUserAndSignIn(getDb, {
        email: "ordinary.http@gmail.com",
        verified: true,
      });
      await createGoogleUserAndSignIn(getDb, {
        email: "student.http@gmail.com",
        verified: true,
      });

      const setupRes = await setupSuperAdminPassword(
        {
          adminId: boot.admin.id,
          userId: superUser.id,
          email: boot.admin.email,
          newPassword: VALID_PW_1,
          confirmPassword: VALID_PW_1,
        },
        getDb
      );
      assert.equal(setupRes.ok, true);

      // 1. Ordinary ADMIN and student cannot authenticate via Auth.js admin-credentials endpoint
      for (const blockedEmail of ["ordinary.http@gmail.com", "student.http@gmail.com", "unknown@gmail.com"]) {
        const blockedJar = new Map();
        const csrf = await fetchCsrfToken(getDb, blockedJar);
        const res = await performAuthHttp(
          getDb,
          "/api/auth/callback/admin-credentials",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "X-Auth-Return-Redirect": "1",
              "x-forwarded-for": "198.51.100.1",
            },
            body: new URLSearchParams({
              csrfToken: csrf,
              email: blockedEmail,
              password: VALID_PW_1,
              callbackUrl: "/admin",
            }),
          },
          blockedJar
        );
        assert.equal(res.status, 200);
        const body = await res.json();
        const redirectUrl = new URL(body.url);
        assert.equal(redirectUrl.searchParams.get("error"), "CredentialsSignin");
        assert.equal(redirectUrl.searchParams.get("code"), "credentials");
        assert.equal(blockedJar.has("authjs.session-token"), false);
      }

      // 2. Valid SUPER_ADMIN credentials sign-in issues DB session cookie via jwt.encode override
      const jar = new Map();
      const csrf1 = await fetchCsrfToken(getDb, jar);
      const loginRes = await performAuthHttp(
        getDb,
        "/api/auth/callback/admin-credentials",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Auth-Return-Redirect": "1",
            "x-forwarded-for": "203.0.113.5",
          },
          body: new URLSearchParams({
            csrfToken: csrf1,
            email: "super.http@gmail.com",
            password: VALID_PW_1,
            callbackUrl: "/admin",
          }),
        },
        jar
      );
      assert.equal(loginRes.status, 200);
      const loginJson = await loginRes.json();
      assert.equal(loginJson.url, "http://localhost:3000/admin");

      const sessionToken1 = jar.get("authjs.session-token");
      assert.ok(sessionToken1 && /^[0-9a-f-]{36}$/i.test(sessionToken1));

      const sessRow1 = await db.execute({
        sql: "SELECT user_id, auth_method, expires, created_at FROM student_sessions WHERE session_token = ?",
        args: [sessionToken1],
      });
      assert.equal(sessRow1.rows.length, 1);
      assert.equal(sessRow1.rows[0].user_id, superUser.id);
      assert.equal(sessRow1.rows[0].auth_method, "credentials");
      const initialExpires = String(sessRow1.rows[0].expires);

      // 3. Independent serverless instance reads the session cookie through the DB adapter and accesses admin APIs
      const instanceB = createClient({ url: `file:${dbPath}` });
      try {
        const getDbB = async () => instanceB;
        const sessionRes = await performAuthHttp(
          getDbB,
          "/api/auth/session",
          { method: "GET" },
          jar
        );
        assert.equal(sessionRes.status, 200);
        const sessionPayload = await sessionRes.json();
        assert.equal(sessionPayload?.user?.id, superUser.id);
        assert.equal(sessionPayload?.user?.email, "super.http@gmail.com");

        // Verify routine session read did NOT extend expires in DB
        const sessRowAfterRead = await instanceB.execute({
          sql: "SELECT expires FROM student_sessions WHERE session_token = ?",
          args: [sessionToken1],
        });
        assert.equal(String(sessRowAfterRead.rows[0].expires), initialExpires);

        // Verify authorization against admin APIs using the resolved Auth.js session user
        const adminDepsB = {
          requireAdmin: () => resolveAdminAccessFromUser(sessionPayload.user, getDbB),
          requireSuperAdmin: () => resolveAdminAccessFromUser(sessionPayload.user, getDbB),
          getAuthMethod: () => getSessionAuthMethod(jar.get("authjs.session-token"), getDbB),
          getDb: getDbB,
        };
        assert.equal((await handleAdminAdminsGet(adminDepsB)).status, 200);
        assert.equal(
          (await handleAdminUsersGet(new Request("http://localhost/api/admin/users"), adminDepsB)).status,
          200
        );
        const pwStatus = await (await handleAdminPasswordGet(adminDepsB)).json();
        assert.equal(pwStatus.passwordConfigured, true);
        assert.equal(pwStatus.authMethod, "credentials");

        // 4. Sign out via Auth.js deletes DB row and clears cookie
        const signoutCsrf = await fetchCsrfToken(getDbB, jar);
        const signoutRes = await performAuthHttp(
          getDbB,
          "/api/auth/signout",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "X-Auth-Return-Redirect": "1",
            },
            body: new URLSearchParams({
              csrfToken: signoutCsrf,
              callbackUrl: "/admin",
            }),
          },
          jar
        );
        assert.equal(signoutRes.status, 200);
        assert.equal(jar.has("authjs.session-token"), false);

        const deletedRowCheck = await instanceB.execute({
          sql: "SELECT session_token FROM student_sessions WHERE session_token = ?",
          args: [sessionToken1],
        });
        assert.equal(deletedRowCheck.rows.length, 0);

        // Replaying old cookie after signout returns null session
        const staleJar = new Map([["authjs.session-token", sessionToken1]]);
        const staleSessRes = await performAuthHttp(
          getDbB,
          "/api/auth/session",
          { method: "GET" },
          staleJar
        );
        assert.equal(await staleSessRes.json(), null);

        // 5. Password change invalidates active credentials session while preserving Google OAuth session
        const googleToken = "http-google-oauth-sess";
        await createDatabaseSessionWithMethod(
          {
            sessionToken: googleToken,
            userId: superUser.id,
            expires: new Date(Date.now() + 24 * 60 * 60 * 1000),
            authMethod: "google",
          },
          getDbB
        );

        const jar2 = new Map();
        const csrf2 = await fetchCsrfToken(getDb, jar2);
        await performAuthHttp(
          getDb,
          "/api/auth/callback/admin-credentials",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "X-Auth-Return-Redirect": "1",
              "x-forwarded-for": "203.0.113.5",
            },
            body: new URLSearchParams({
              csrfToken: csrf2,
              email: "super.http@gmail.com",
              password: VALID_PW_1,
              callbackUrl: "/admin",
            }),
          },
          jar2
        );
        const sessionToken2 = jar2.get("authjs.session-token");
        assert.ok(sessionToken2);

        const sess2BeforeChange = await (
          await performAuthHttp(getDb, "/api/auth/session", { method: "GET" }, jar2)
        ).json();
        const changeRes = await handleAdminPasswordPatch(
          new Request("http://localhost/api/admin/password", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              currentPassword: VALID_PW_1,
              newPassword: VALID_PW_2,
              confirmPassword: VALID_PW_2,
            }),
          }),
          {
            requireAdmin: () => resolveAdminAccessFromUser(sess2BeforeChange.user, getDb),
            requireSuperAdmin: () => resolveAdminAccessFromUser(sess2BeforeChange.user, getDb),
            getAuthMethod: () => getSessionAuthMethod(sessionToken2, getDb),
            getDb,
          }
        );
        assert.equal(changeRes.status, 200);
        assert.equal((await changeRes.json()).reauthRequired, true);

        // Old credentials session cookie is rejected and cleared by Auth.js
        const sess2AfterChange = await performAuthHttp(
          getDbB,
          "/api/auth/session",
          { method: "GET" },
          jar2
        );
        assert.equal(await sess2AfterChange.json(), null);
        assert.equal(jar2.has("authjs.session-token"), false);

        // Google OAuth session still resolves normally
        const googleJar = new Map([["authjs.session-token", googleToken]]);
        const googleSessPayload = await (
          await performAuthHttp(getDbB, "/api/auth/session", { method: "GET" }, googleJar)
        ).json();
        assert.equal(googleSessPayload?.user?.id, superUser.id);

        // 6. Hard 12-hour maximum lifetime: even if expires is > now, created_at > 12h invalidates & purges session
        const jar3 = new Map();
        const csrf3 = await fetchCsrfToken(getDb, jar3);
        await performAuthHttp(
          getDb,
          "/api/auth/callback/admin-credentials",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "X-Auth-Return-Redirect": "1",
              "x-forwarded-for": "203.0.113.5",
            },
            body: new URLSearchParams({
              csrfToken: csrf3,
              email: "super.http@gmail.com",
              password: VALID_PW_2,
              callbackUrl: "/admin",
            }),
          },
          jar3
        );
        const sessionToken3 = jar3.get("authjs.session-token");
        assert.ok(sessionToken3);

        const expiredCreatedAt = new Date(
          Date.now() - (ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS + 60) * 1000
        ).toISOString();
        await db.execute({
          sql: "UPDATE student_sessions SET created_at = ? WHERE session_token = ?",
          args: [expiredCreatedAt, sessionToken3],
        });

        const expiredHttpRes = await performAuthHttp(
          getDbB,
          "/api/auth/session",
          { method: "GET" },
          jar3
        );
        assert.equal(await expiredHttpRes.json(), null);
        assert.equal(jar3.has("authjs.session-token"), false);
        const expiredDbCheck = await db.execute({
          sql: "SELECT session_token FROM student_sessions WHERE session_token = ?",
          args: [sessionToken3],
        });
        assert.equal(expiredDbCheck.rows.length, 0);

        // 7. Distributed rate limiting across HTTP Auth() calls on instanceA & instanceB
        for (let i = 0; i < 5; i++) {
          const targetGetDb = i % 2 === 0 ? getDb : getDbB;
          const failJar = new Map();
          const failCsrf = await fetchCsrfToken(targetGetDb, failJar);
          const failRes = await performAuthHttp(
            targetGetDb,
            "/api/auth/callback/admin-credentials",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "X-Auth-Return-Redirect": "1",
                "x-forwarded-for": `198.51.100.${50 + i}`,
              },
              body: new URLSearchParams({
                csrfToken: failCsrf,
                email: "super.http@gmail.com",
                password: "WrongHttpPassword!1",
                callbackUrl: "/admin",
              }),
            },
            failJar
          );
          const failBody = await failRes.json();
          const failUrl = new URL(failBody.url);
          assert.equal(failUrl.searchParams.get("error"), "CredentialsSignin");
          assert.equal(
            failUrl.searchParams.get("code"),
            i === 4 ? "rate_limited" : "credentials"
          );
        }
      } finally {
        instanceB.close();
      }
    });
  } finally {
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
    if (prevGoogleId === undefined) delete process.env.AUTH_GOOGLE_ID;
    else process.env.AUTH_GOOGLE_ID = prevGoogleId;
    if (prevGoogleSecret === undefined) delete process.env.AUTH_GOOGLE_SECRET;
    else process.env.AUTH_GOOGLE_SECRET = prevGoogleSecret;
    if (prevTrustHost === undefined) delete process.env.AUTH_TRUST_HOST;
    else process.env.AUTH_TRUST_HOST = prevTrustHost;
  }
});

test("Concurrent cold-start runSchemaInit migrations safely tolerate racing ADD COLUMN calls", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-coldstart-"));
  const dbPath = path.join(tmpDir, "cold.db");
  const clientA = createClient({ url: `file:${dbPath}` });
  const clientB = createClient({ url: `file:${dbPath}` });
  try {
    await clientA.batch([
      `CREATE TABLE admin_accounts (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        email_normalized TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN')),
        granted_by_email TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE student_sessions (
        session_token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
    ]);

    await Promise.all([
      runSchemaInit(clientA, { isLocalFile: true }),
      runSchemaInit(clientB, { isLocalFile: true }),
    ]);

    const admCols = await clientA.execute("PRAGMA table_info(admin_accounts)");
    const colSet = new Set(admCols.rows.map((r) => String(r.name)));
    assert.ok(colSet.has("password_hash"));
    assert.ok(colSet.has("first_google_login_at"));
  } finally {
    clientA.close();
    clientB.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
