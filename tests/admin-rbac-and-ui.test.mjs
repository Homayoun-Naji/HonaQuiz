import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { runSchemaInit } from "../src/lib/db.ts";
import { createLibsqlStudentAdapter } from "../src/lib/student-auth-adapter.ts";
import { validateAndNormalizeAdminGmail } from "../src/lib/student-auth-helpers.ts";
import {
  bootstrapSuperAdmin,
  createAdminAccount,
  deleteAdminAccount,
  listAdminAccounts,
  resolveAdminAccessFromUser,
  updateAdminRole,
} from "../src/lib/admin-auth-repository.ts";
import {
  handleAdminAdminDelete,
  handleAdminAdminPatch,
  handleAdminAdminsGet,
  handleAdminAdminsPost,
  handleAdminUsersGet,
} from "../src/lib/admin-api-handlers.ts";
import {
  buildPaginationRange,
  clampPage,
  paginateArray,
} from "../src/lib/pagination.ts";

const ROOT = process.cwd();

async function withIsolatedDb(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "honaquiz-admin-rbac-"));
  const dbPath = path.join(tmpDir, "admin.db");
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

async function createGoogleAccount(getDb, { email, verified = true, name = "کاربر تست" }) {
  const adapter = createLibsqlStudentAdapter(getDb);
  const user = await adapter.createUser({
    id: "ignored",
    email,
    emailVerified: verified ? new Date("2026-12-01T10:00:00Z") : null,
    name,
    image: "https://lh3.googleusercontent.com/a/example",
  });
  await adapter.linkAccount({
    userId: user.id,
    type: "oidc",
    provider: "google",
    providerAccountId: `sub-${email}`,
    access_token: "sensitive-oauth-token-must-not-be-stored",
    refresh_token: "sensitive-refresh-token-must-not-be-stored",
  });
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

test("Gmail validation normalizes whitespace/case and rejects non-Gmail or malformed addresses", () => {
  assert.deepEqual(validateAndNormalizeAdminGmail("  Super.Admin@GMAIL.com "), {
    ok: true,
    email: "super.admin@gmail.com",
  });
  assert.equal(validateAndNormalizeAdminGmail("user@yahoo.com").ok, false);
  assert.equal(validateAndNormalizeAdminGmail("user@company.org").ok, false);
  assert.equal(validateAndNormalizeAdminGmail("bad..dots@gmail.com").ok, false);
  assert.equal(validateAndNormalizeAdminGmail("not-an-email").ok, false);
  assert.equal(validateAndNormalizeAdminGmail("").ok, false);
});

test("Initial SUPER_ADMIN bootstrap is single-use, concurrency-safe, and leaves password unconfigured", async () => {
  await withIsolatedDb(async (db, getDb) => {
    // Invalid email rejected
    const bad = await bootstrapSuperAdmin("not-gmail@example.com", getDb);
    assert.equal(bad.ok, false);
    assert.equal(bad.code, "INVALID_EMAIL");

    // Concurrent bootstrap attempts: only one succeeds, the other refuses
    const [r1, r2] = await Promise.all([
      bootstrapSuperAdmin("  First.Admin@GMAIL.com ", getDb),
      bootstrapSuperAdmin("second.admin@gmail.com", getDb),
    ]);
    const successes = [r1, r2].filter((r) => r.ok);
    const failures = [r1, r2].filter((r) => !r.ok);
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].code, "ALREADY_INITIALIZED");

    // Subsequent bootstrap always refuses once admin_accounts is non-empty
    const third = await bootstrapSuperAdmin("third.admin@gmail.com", getDb);
    assert.equal(third.ok, false);
    assert.equal(third.code, "ALREADY_INITIALIZED");

    const admins = await listAdminAccounts(getDb);
    assert.equal(admins.length, 1);
    assert.equal(admins[0].role, "SUPER_ADMIN");
    assert.equal(admins[0].grantedByEmail, "bootstrap");
    assert.equal("passwordHash" in admins[0], false);
    assert.equal("password_hash" in admins[0], false);

    // Confirm bootstrap never pre-populates a password hash
    const rawRow = await db.execute(
      "SELECT password_hash, password_configured_at FROM admin_accounts LIMIT 1"
    );
    assert.equal(rawRow.rows[0].password_hash, null);
    assert.equal(rawRow.rows[0].password_configured_at, null);
  });
});

test("Google OAuth + DB RBAC: verified admin allowed, unverified/unregistered/ordinary users denied, removal revokes immediately", async () => {
  await withIsolatedDb(async (db, getDb) => {
    const boot = await bootstrapSuperAdmin("boss@gmail.com", getDb);
    assert.equal(boot.ok, true);

    const superUser = await createGoogleAccount(getDb, {
      email: "boss@gmail.com",
      verified: true,
      name: "مدیر کل",
    });
    const adminUser = await createGoogleAccount(getDb, {
      email: "editor@gmail.com",
      verified: true,
      name: "ویراستار",
    });
    const ordinaryUser = await createGoogleAccount(getDb, {
      email: "student@gmail.com",
      verified: true,
      name: "دانش‌آموز عادی",
    });
    const unverifiedAdminEmailUser = await createGoogleAccount(getDb, {
      email: "unverified.admin@gmail.com",
      verified: false,
      name: "ایمیل تاییدنشده",
    });

    // Register editor@gmail.com as ADMIN and unverified.admin@gmail.com as ADMIN
    const createdEditor = await createAdminAccount(
      { email: "EDITOR@gmail.com", role: "ADMIN", grantedByEmail: "boss@gmail.com" },
      getDb
    );
    assert.equal(createdEditor.ok, true);

    const createdUnverifiedTarget = await createAdminAccount(
      { email: "unverified.admin@gmail.com", role: "ADMIN", grantedByEmail: "boss@gmail.com" },
      getDb
    );
    assert.equal(createdUnverifiedTarget.ok, true);

    // 1. Unauthenticated -> 401
    const unauth = await resolveAdminAccessFromUser(null, getDb);
    assert.equal(unauth.ok, false);
    assert.equal(unauth.status, 401);

    // 2. Ordinary Google user -> 403
    const ordinaryAccess = await resolveAdminAccessFromUser(ordinaryUser, getDb);
    assert.equal(ordinaryAccess.ok, false);
    assert.equal(ordinaryAccess.status, 403);

    // 3. Unverified email even if email matches admin_accounts -> 403
    const unverifiedAccess = await resolveAdminAccessFromUser(
      unverifiedAdminEmailUser,
      getDb
    );
    assert.equal(unverifiedAccess.ok, false);
    assert.equal(unverifiedAccess.status, 403);

    // 4. Verified SUPER_ADMIN & ADMIN succeed
    const superAccess = await resolveAdminAccessFromUser(superUser, getDb);
    assert.equal(superAccess.ok, true);
    assert.equal(superAccess.session.role, "SUPER_ADMIN");

    const editorAccess = await resolveAdminAccessFromUser(adminUser, getDb);
    assert.equal(editorAccess.ok, true);
    assert.equal(editorAccess.session.role, "ADMIN");

    // 5. ADMIN cannot list, add, promote, or remove admins (403)
    const adminDeps = {
      requireAdmin: () => resolveAdminAccessFromUser(adminUser, getDb),
      requireSuperAdmin: () => resolveAdminAccessFromUser(adminUser, getDb),
      getDb,
    };
    assert.equal((await handleAdminAdminsGet(adminDeps)).status, 403);
    assert.equal(
      (
        await handleAdminAdminsPost(
          new Request("http://localhost/api/admin/admins", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: "rogue@gmail.com", role: "SUPER_ADMIN" }),
          }),
          adminDeps
        )
      ).status,
      403
    );
    assert.equal(
      (
        await handleAdminAdminPatch(
          new Request("http://localhost/api/admin/admins/1", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role: "SUPER_ADMIN" }),
          }),
          createdEditor.admin.id,
          adminDeps
        )
      ).status,
      403
    );
    assert.equal(
      (await handleAdminAdminDelete(createdEditor.admin.id, adminDeps)).status,
      403
    );

    // 6. SUPER_ADMIN cannot demote or delete the last remaining SUPER_ADMIN or delete self
    const superDeps = {
      requireAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
      requireSuperAdmin: () => resolveAdminAccessFromUser(superUser, getDb),
      getDb,
    };
    const selfDemote = await handleAdminAdminPatch(
      new Request("http://localhost/api/admin/admins/self", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "ADMIN" }),
      }),
      boot.admin.id,
      superDeps
    );
    assert.equal(selfDemote.status, 409);

    const selfDelete = await handleAdminAdminDelete(boot.admin.id, superDeps);
    assert.equal(selfDelete.status, 409);

    // 7. SUPER_ADMIN can remove ADMIN, and removal immediately revokes access
    const removeEditor = await handleAdminAdminDelete(createdEditor.admin.id, superDeps);
    assert.equal(removeEditor.status, 200);

    const afterRemovalAccess = await resolveAdminAccessFromUser(adminUser, getDb);
    assert.equal(afterRemovalAccess.ok, false);
    assert.equal(afterRemovalAccess.status, 403);

    // 8. Even ADMIN_BOOTSTRAP_EMAIL does not act as permanent backdoor if deleted from DB
    process.env.ADMIN_BOOTSTRAP_EMAIL = "boss@gmail.com";
    await db.execute({
      sql: "DELETE FROM admin_accounts WHERE id = ?",
      args: [boot.admin.id],
    });
    const afterBootstrapRemoval = await resolveAdminAccessFromUser(superUser, getDb);
    assert.equal(afterBootstrapRemoval.ok, false);
    assert.equal(afterBootstrapRemoval.status, 403);
    delete process.env.ADMIN_BOOTSTRAP_EMAIL;

    // 9. Explicit role update guard prevents non-SUPER_ADMIN self-promotion
    const promoteAttempt = await updateAdminRole(
      {
        targetId: createdUnverifiedTarget.admin.id,
        nextRole: "SUPER_ADMIN",
        actorAdminId: createdUnverifiedTarget.admin.id,
        actorRole: "ADMIN",
      },
      getDb
    );
    assert.equal(promoteAttempt.ok, false);
    assert.equal(promoteAttempt.status, 403);

    // Delete last super-admin guard directly at repository level
    await createAdminAccount(
      { email: "only.super@gmail.com", role: "SUPER_ADMIN", grantedByEmail: "test" },
      getDb
    );
    const listNow = await listAdminAccounts(getDb);
    const onlySuper = listNow.find((a) => a.role === "SUPER_ADMIN");
    const deleteLastSuper = await deleteAdminAccount(
      {
        targetId: onlySuper.id,
        actorAdminId: "different-actor-id",
        actorRole: "SUPER_ADMIN",
      },
      getDb
    );
    assert.equal(deleteLastSuper.ok, false);
    assert.equal(deleteLastSuper.status, 409);
  });
});

test("Admin Users API exposes safe auth identity metadata, distinguishes admins, paginates, and blocks unauthorized access", async () => {
  await withIsolatedDb(async (db, getDb) => {
    await bootstrapSuperAdmin("admin.one@gmail.com", getDb);
    const adminUser = await createGoogleAccount(getDb, {
      email: "admin.one@gmail.com",
      verified: true,
      name: "مدیر اول",
    });
    const student1 = await createGoogleAccount(getDb, {
      email: "sara@gmail.com",
      verified: true,
      name: "سارا رضایی",
    });
    const student2 = await createGoogleAccount(getDb, {
      email: "ali@gmail.com",
      verified: false,
      name: "علی محمدی",
    });

    await db.execute({
      sql: "UPDATE student_accounts SET last_login_at = ? WHERE id = ?",
      args: ["2026-12-15T18:00:00.000Z", student1.id],
    });

    // Ordinary student cannot access /api/admin/users
    const forbiddenRes = await handleAdminUsersGet(
      new Request("http://localhost/api/admin/users?view=accounts"),
      {
        requireAdmin: () => resolveAdminAccessFromUser(student1, getDb),
        getDb,
      }
    );
    assert.equal(forbiddenRes.status, 403);

    // Authorized admin retrieves paginated user identity records
    const page1Res = await handleAdminUsersGet(
      new Request("http://localhost/api/admin/users?view=accounts&page=1&limit=2"),
      {
        requireAdmin: () => resolveAdminAccessFromUser(adminUser, getDb),
        getDb,
      }
    );
    assert.equal(page1Res.status, 200);
    const page1 = await page1Res.json();
    assert.equal(page1.ok, true);
    assert.equal(page1.total, 3);
    assert.equal(page1.totalPages, 2);
    assert.equal(page1.accounts.length, 2);

    // Search filters accurately and distinguishes admin vs ordinary user
    const searchRes = await handleAdminUsersGet(
      new Request("http://localhost/api/admin/users?view=accounts&search=sara"),
      {
        requireAdmin: () => resolveAdminAccessFromUser(adminUser, getDb),
        getDb,
      }
    );
    const searchJson = await searchRes.json();
    assert.equal(searchJson.accounts.length, 1);
    const saraRow = searchJson.accounts[0];
    assert.equal(saraRow.id, student1.id);
    assert.equal(saraRow.email, "sara@gmail.com");
    assert.equal(saraRow.emailVerified, true);
    assert.deepEqual(saraRow.providers, ["google"]);
    assert.equal(saraRow.adminRole, null);
    assert.equal(saraRow.lastLoginAt, "2026-12-15T18:00:00.000Z");

    // Verify no sensitive fields or exam activity leaked
    const serialized = JSON.stringify(page1);
    assert.equal(serialized.includes("sensitive-oauth-token"), false);
    assert.equal(serialized.includes("sensitive-refresh-token"), false);
    assert.equal(serialized.includes(`sub-${student1.email}`), false);
    assert.equal("passwordHash" in saraRow, false);
    assert.equal("answers" in saraRow, false);

    // Admin account is clearly labeled with adminRole
    const adminSearchRes = await handleAdminUsersGet(
      new Request("http://localhost/api/admin/users?view=accounts&search=admin.one"),
      {
        requireAdmin: () => resolveAdminAccessFromUser(adminUser, getDb),
        getDb,
      }
    );
    const adminSearch = await adminSearchRes.json();
    assert.equal(adminSearch.accounts[0].adminRole, "SUPER_ADMIN");

    // Unverified student row reflects emailVerified: false honestly
    const aliRes = await handleAdminUsersGet(
      new Request("http://localhost/api/admin/users?view=accounts&search=ali"),
      {
        requireAdmin: () => resolveAdminAccessFromUser(adminUser, getDb),
        getDb,
      }
    );
    const aliJson = await aliRes.json();
    assert.equal(aliJson.accounts[0].emailVerified, false);
    assert.equal(aliJson.accounts[0].lastLoginAt, null);
    assert.equal(student2.id, aliJson.accounts[0].id);
  });
});

test("Pagination utilities handle boundaries, mobile/desktop ranges, and array slicing", () => {
  assert.equal(clampPage(0, 5), 1);
  assert.equal(clampPage(99, 5), 5);
  assert.equal(clampPage(3, 0), 1);

  assert.deepEqual(buildPaginationRange(1, 10, 5), [1, 2, 3, "ellipsis", 10]);
  assert.deepEqual(buildPaginationRange(5, 10, 5), [1, "ellipsis", 5, "ellipsis", 10]);
  assert.deepEqual(buildPaginationRange(10, 10, 5), [1, "ellipsis", 8, 9, 10]);
  assert.deepEqual(buildPaginationRange(5, 10, 7), [
    1,
    "ellipsis",
    4,
    5,
    6,
    "ellipsis",
    10,
  ]);

  const items = Array.from({ length: 25 }, (_, i) => i + 1);
  const p2 = paginateArray(items, 2, 12);
  assert.equal(p2.page, 2);
  assert.equal(p2.totalPages, 3);
  assert.deepEqual(p2.items, [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);

  const clamped = paginateArray(items, 10, 12);
  assert.equal(clamped.page, 3);
  assert.deepEqual(clamped.items, [25]);
});

test("UI & config checks: Footer, single search clear icon, consolidated review label, swapped icons, Auth.js config, and offline pagination", () => {
  const footerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "Footer.tsx"),
    "utf-8"
  );
  assert.ok(footerSrc.includes("تمامی حقوق محفوظ است"));
  assert.ok(!footerSrc.includes("همگام‌سازی نمی‌شود"));
  assert.ok(!footerSrc.includes('"use client"'));

  const globalsSrc = fs.readFileSync(
    path.join(ROOT, "src", "app", "globals.css"),
    "utf-8"
  );
  assert.ok(globalsSrc.includes("::-webkit-search-cancel-button"));

  const exploreSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "ExploreSearchClient.tsx"),
    "utf-8"
  );
  assert.ok(exploreSrc.includes("search-input-custom-clear"));
  assert.ok(exploreSrc.includes("<Pagination"));

  const offlineSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "OfflineManagerClient.tsx"),
    "utf-8"
  );
  assert.ok(offlineSrc.includes("paginateArray"));
  assert.ok(offlineSrc.includes("<Pagination"));
  assert.ok(offlineSrc.includes("setCatalogPage(1)"));

  const runnerSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "QuizRunner.tsx"),
    "utf-8"
  );
  assert.ok(runnerSrc.includes("مرور پاسخ‌ها"));
  assert.ok(!runnerSrc.includes("مرور پاسخ‌ها و پاسخنامه تشریحی"));

  const qbTabSrc = fs.readFileSync(
    path.join(ROOT, "src", "components", "admin", "AdminQuestionBankTab.tsx"),
    "utf-8"
  );
  const exportIdx = qbTabSrc.indexOf("خروجی فشرده (.json.gz)");
  const importIdx = qbTabSrc.indexOf("ورود آرشیو (.json.gz)");
  assert.ok(exportIdx > 0 && importIdx > 0);
  const exportSlice = qbTabSrc.slice(exportIdx - 200, exportIdx + 40);
  const importSlice = qbTabSrc.slice(importIdx - 200, importIdx + 40);
  assert.ok(exportSlice.includes("<Upload"), "Export button must use Upload icon");
  assert.ok(importSlice.includes("<Download"), "Import button must use Download icon");

  const studentAuthSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "student-auth.ts"),
    "utf-8"
  );
  const studentAuthConfigSrc = fs.readFileSync(
    path.join(ROOT, "src", "lib", "student-auth-config.ts"),
    "utf-8"
  );
  assert.ok(studentAuthSrc.includes("NextAuth(() =>"));
  assert.ok(studentAuthConfigSrc.includes("trustHost"));
  assert.ok(studentAuthConfigSrc.includes('basePath: "/api/auth"'));
});
