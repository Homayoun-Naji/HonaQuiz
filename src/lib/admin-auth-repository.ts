import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import type { StudentSessionUser } from "../types/student.ts";
import { ensureSchema, withDbWriteLock } from "./db.ts";
import { normalizeEmail } from "./student-profile.ts";
import { validateAndNormalizeAdminGmail } from "./student-auth-helpers.ts";
import {
  DUMMY_ADMIN_PASSWORD_HASH,
  MAX_ADMIN_PASSWORD_LENGTH,
  hashAdminPassword,
  validateAdminPasswordPolicy,
  verifyAdminPassword,
} from "./admin-password.ts";
import {
  buildAdminPasswordChangeBucket,
  buildAdminPasswordLoginBuckets,
  finalizeReservedRateLimitFailure,
  releaseReservedRateLimitSuccess,
  reserveRateLimitAttempt,
} from "./auth-rate-limit.ts";

export type AdminRole = "SUPER_ADMIN" | "ADMIN";
export type AdminAuthMethod = "google" | "credentials";

export interface SuperAdminSecurityStatus {
  passwordConfigured: boolean;
  googleLoginCompleted: boolean;
  authMethod: AdminAuthMethod;
}

export interface AdminSessionContext {
  userId: string;
  adminId: string;
  email: string;
  name: string | null;
  image: string | null;
  role: AdminRole;
}

export type AdminPageAuthState =
  | { status: "unauthenticated" }
  | { status: "forbidden"; email: string }
  | {
      status: "error";
      error: string;
      requestId: string;
      retryable: boolean;
    }
  | {
      status: "authorized";
      admin: AdminSessionContext;
      superAdminSecurity?: SuperAdminSecurityStatus;
    };

export type AdminAuthCheckResult =
  | { ok: true; session: AdminSessionContext }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Authorizes an authenticated Auth.js user against the live `admin_accounts`
 * database table and verifies that their Google email is confirmed in `student_accounts`.
 */
export async function resolveAdminAccessFromUser(
  user: StudentSessionUser | null | undefined,
  getDb: () => Promise<Client> = ensureSchema
): Promise<AdminAuthCheckResult> {
  if (!user || !user.id || !user.email) {
    return {
      ok: false,
      status: 401,
      error: "برای دسترسی به پنل مدیریت ابتدا باید با حساب گوگل وارد شوید.",
    };
  }

  if (!user.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: "ایمیل حساب گوگل شما تایید نشده است.",
    };
  }

  const emailCheck = validateAndNormalizeAdminGmail(user.email);
  if (!emailCheck.ok) {
    return {
      ok: false,
      status: 403,
      error: "حساب گوگل شما مجوز دسترسی به پنل مدیریت را ندارد.",
    };
  }

  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT a.id AS user_id,
                 a.email_verified,
                 a.email_normalized,
                 adm.id AS admin_id,
                 adm.email AS admin_email,
                 adm.role AS admin_role
          FROM student_accounts a
          INNER JOIN admin_accounts adm
            ON adm.email_normalized = a.email_normalized
          WHERE a.id = ?
          LIMIT 1`,
    args: [user.id],
  });

  if (res.rows.length === 0) {
    return {
      ok: false,
      status: 403,
      error: "حساب گوگل شما مجوز دسترسی به پنل مدیریت را ندارد.",
    };
  }

  const row = res.rows[0];
  const dbEmailVerified =
    typeof row.email_verified === "string" &&
    row.email_verified.trim().length > 0;
  if (!dbEmailVerified) {
    return {
      ok: false,
      status: 403,
      error: "ایمیل حساب گوگل شما در پایگاه داده تایید نشده است.",
    };
  }

  if (String(row.email_normalized) !== emailCheck.email) {
    return {
      ok: false,
      status: 403,
      error: "نشانی ایمیل نشست با مجوز مدیریتی همخوانی ندارد.",
    };
  }

  const role: AdminRole =
    row.admin_role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "ADMIN";

  return {
    ok: true,
    session: {
      userId: String(row.user_id),
      adminId: String(row.admin_id),
      email: String(row.admin_email),
      name: user.name ?? null,
      image: user.image ?? null,
      role,
    },
  };
}

export interface AdminAccountRecord {
  id: string;
  email: string;
  role: AdminRole;
  grantedByEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export function isValidAdminRole(value: unknown): value is AdminRole {
  return value === "SUPER_ADMIN" || value === "ADMIN";
}

function rowToAdminRecord(row: Record<string, unknown>): AdminAccountRecord {
  return {
    id: String(row.id),
    email: String(row.email),
    role: row.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "ADMIN",
    grantedByEmail: row.granted_by_email ? String(row.granted_by_email) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listAdminAccounts(
  getDb: () => Promise<Client> = ensureSchema
): Promise<AdminAccountRecord[]> {
  const db = await getDb();
  const res = await db.execute(
    `SELECT id, email, role, granted_by_email, created_at, updated_at
     FROM admin_accounts
     ORDER BY CASE WHEN role = 'SUPER_ADMIN' THEN 0 ELSE 1 END, created_at ASC`
  );
  return res.rows.map((row) => rowToAdminRecord(row as Record<string, unknown>));
}

export async function getAdminAccountByEmail(
  rawEmail: string,
  getDb: () => Promise<Client> = ensureSchema
): Promise<AdminAccountRecord | null> {
  const check = validateAndNormalizeAdminGmail(rawEmail);
  if (!check.ok) return null;

  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT id, email, role, granted_by_email, created_at, updated_at
          FROM admin_accounts
          WHERE email_normalized = ?
          LIMIT 1`,
    args: [check.email],
  });
  if (res.rows.length === 0) return null;
  return rowToAdminRecord(res.rows[0] as Record<string, unknown>);
}

export async function bootstrapSuperAdmin(
  rawEmail: unknown,
  getDb: () => Promise<Client> = ensureSchema
): Promise<
  | { ok: true; admin: AdminAccountRecord }
  | {
      ok: false;
      code: "INVALID_EMAIL" | "ALREADY_INITIALIZED" | "CONFLICT";
      error: string;
    }
> {
  const validated = validateAndNormalizeAdminGmail(rawEmail);
  if (!validated.ok) {
    return { ok: false, code: "INVALID_EMAIL", error: validated.error };
  }

  const db = await getDb();
  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      const countRes = await tx.execute(
        "SELECT COUNT(*) AS cnt FROM admin_accounts"
      );
      const count = Number(countRes.rows[0]?.cnt ?? 0);
      if (count > 0) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          code: "ALREADY_INITIALIZED",
          error:
            "سیستم مدیریت قبلاً راه‌اندازی شده است؛ اجرای مجدد bootstrap مجاز نیست.",
        };
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await tx.execute({
        sql: `INSERT INTO admin_accounts (
                id, email, email_normalized, role, granted_by_email, created_at, updated_at
              ) VALUES (?, ?, ?, 'SUPER_ADMIN', 'bootstrap', ?, ?)`,
        args: [id, validated.email, validated.email, now, now],
      });

      await tx.commit();
      return {
        ok: true,
        admin: {
          id,
          email: validated.email,
          role: "SUPER_ADMIN",
          grantedByEmail: "bootstrap",
          createdAt: now,
          updatedAt: now,
        },
      };
    } catch (err) {
      await tx.rollback().catch(() => {});
      const message = err instanceof Error ? err.message : "";
      if (/UNIQUE|CONSTRAINT/i.test(message)) {
        return {
          ok: false,
          code: "CONFLICT",
          error: "این حساب مدیر قبلاً ثبت شده است.",
        };
      }
      throw err;
    }
  });
}

export async function createAdminAccount(
  params: {
    email: unknown;
    role: unknown;
    grantedByEmail: string;
  },
  getDb: () => Promise<Client> = ensureSchema
): Promise<
  | { ok: true; admin: AdminAccountRecord }
  | { ok: false; status: 400 | 409; error: string }
> {
  const emailCheck = validateAndNormalizeAdminGmail(params.email);
  if (!emailCheck.ok) {
    return { ok: false, status: 400, error: emailCheck.error };
  }

  if (!isValidAdminRole(params.role)) {
    return {
      ok: false,
      status: 400,
      error: "نقش مدیریتی انتخاب‌شده معتبر نیست.",
    };
  }
  const validatedRole: AdminRole = params.role;

  const db = await getDb();
  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      const existing = await tx.execute({
        sql: "SELECT id FROM admin_accounts WHERE email_normalized = ? LIMIT 1",
        args: [emailCheck.email],
      });
      if (existing.rows.length > 0) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 409,
          error: "این نشانی جیمیل قبلاً به عنوان مدیر ثبت شده است.",
        };
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await tx.execute({
        sql: `INSERT INTO admin_accounts (
                id, email, email_normalized, role, granted_by_email, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          emailCheck.email,
          emailCheck.email,
          validatedRole,
          params.grantedByEmail,
          now,
          now,
        ],
      });

      await tx.commit();
      return {
        ok: true,
        admin: {
          id,
          email: emailCheck.email,
          role: validatedRole,
          grantedByEmail: params.grantedByEmail,
          createdAt: now,
          updatedAt: now,
        },
      };
    } catch (err) {
      await tx.rollback().catch(() => {});
      const message = err instanceof Error ? err.message : "";
      if (/UNIQUE|CONSTRAINT/i.test(message)) {
        return {
          ok: false,
          status: 409,
          error: "این نشانی جیمیل قبلاً به عنوان مدیر ثبت شده است.",
        };
      }
      throw err;
    }
  });
}

export async function updateAdminRole(
  params: {
    targetId: string;
    nextRole: unknown;
    actorAdminId: string;
    actorRole: AdminRole;
  },
  getDb: () => Promise<Client> = ensureSchema
): Promise<
  | { ok: true; admin: AdminAccountRecord }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string }
> {
  if (params.actorRole !== "SUPER_ADMIN") {
    return {
      ok: false,
      status: 403,
      error: "فقط مدیر کل (SUPER_ADMIN) مجاز به تغییر نقش مدیران است.",
    };
  }

  if (!isValidAdminRole(params.nextRole)) {
    return {
      ok: false,
      status: 400,
      error: "نقش مدیریتی انتخاب‌شده معتبر نیست.",
    };
  }
  const validatedNextRole: AdminRole = params.nextRole;

  const db = await getDb();
  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      const targetRes = await tx.execute({
        sql: `SELECT id, email, role, granted_by_email, created_at, updated_at
              FROM admin_accounts
              WHERE id = ?
              LIMIT 1`,
        args: [params.targetId],
      });
      if (targetRes.rows.length === 0) {
        await tx.rollback().catch(() => {});
        return { ok: false, status: 404, error: "مدیر مورد نظر یافت نشد." };
      }

      const target = rowToAdminRecord(
        targetRes.rows[0] as Record<string, unknown>
      );

      if (target.id === params.actorAdminId && target.role !== "SUPER_ADMIN") {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 403,
          error: "امکان ارتقای سطح دسترسی توسط خود مدیر وجود ندارد.",
        };
      }

      if (target.role === "SUPER_ADMIN" && validatedNextRole !== "SUPER_ADMIN") {
        const superCountRes = await tx.execute(
          "SELECT COUNT(*) AS cnt FROM admin_accounts WHERE role = 'SUPER_ADMIN'"
        );
        const superCount = Number(superCountRes.rows[0]?.cnt ?? 0);
        if (superCount <= 1) {
          await tx.rollback().catch(() => {});
          return {
            ok: false,
            status: 409,
            error:
              "امکان تغییر نقش آخرین مدیر کل (SUPER_ADMIN) سیستم وجود ندارد. برای انتقال مالکیت، ابتدا یک مدیر کل جدید اضافه کنید.",
          };
        }
      }

      const now = new Date().toISOString();
      const isDemotingSuper =
        target.role === "SUPER_ADMIN" && validatedNextRole !== "SUPER_ADMIN";

      if (isDemotingSuper) {
        await tx.execute({
          sql: `UPDATE admin_accounts
                SET role = ?,
                    password_hash = NULL,
                    password_configured_at = NULL,
                    password_updated_at = NULL,
                    updated_at = ?
                WHERE id = ?`,
          args: [validatedNextRole, now, target.id],
        });
        await tx.execute({
          sql: `DELETE FROM student_sessions
                WHERE auth_method = 'credentials'
                  AND user_id IN (
                    SELECT id FROM student_accounts WHERE email_normalized = ?
                  )`,
          args: [normalizeEmail(target.email)],
        });
      } else {
        await tx.execute({
          sql: "UPDATE admin_accounts SET role = ?, updated_at = ? WHERE id = ?",
          args: [validatedNextRole, now, target.id],
        });
      }
      await tx.commit();

      return {
        ok: true,
        admin: {
          ...target,
          role: validatedNextRole,
          updatedAt: now,
        },
      };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}

export async function deleteAdminAccount(
  params: {
    targetId: string;
    actorAdminId: string;
    actorRole: AdminRole;
  },
  getDb: () => Promise<Client> = ensureSchema
): Promise<
  | { ok: true }
  | { ok: false; status: 403 | 404 | 409; error: string }
> {
  if (params.actorRole !== "SUPER_ADMIN") {
    return {
      ok: false,
      status: 403,
      error: "فقط مدیر کل (SUPER_ADMIN) مجاز به حذف مدیران است.",
    };
  }

  const db = await getDb();
  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      const targetRes = await tx.execute({
        sql: "SELECT id, role, email_normalized FROM admin_accounts WHERE id = ? LIMIT 1",
        args: [params.targetId],
      });
      if (targetRes.rows.length === 0) {
        await tx.rollback().catch(() => {});
        return { ok: false, status: 404, error: "مدیر مورد نظر یافت نشد." };
      }

      const targetId = String(targetRes.rows[0].id);
      const targetRole = String(targetRes.rows[0].role);
      const targetEmailNorm = String(targetRes.rows[0].email_normalized);

      if (targetId === params.actorAdminId) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 409,
          error:
            "برای جلوگیری از قفل شدن دسترسی مدیریت، امکان حذف حساب خودتان وجود ندارد. ابتدا مدیر کل دیگری اضافه کرده و از طریق آن حساب اقدام کنید.",
        };
      }

      if (targetRole === "SUPER_ADMIN") {
        const superCountRes = await tx.execute(
          "SELECT COUNT(*) AS cnt FROM admin_accounts WHERE role = 'SUPER_ADMIN'"
        );
        const superCount = Number(superCountRes.rows[0]?.cnt ?? 0);
        if (superCount <= 1) {
          await tx.rollback().catch(() => {});
          return {
            ok: false,
            status: 409,
            error:
              "امکان حذف آخرین مدیر کل (SUPER_ADMIN) سیستم وجود ندارد. برای انتقال مالکیت، ابتدا یک مدیر کل جدید ثبت کنید.",
          };
        }
      }

      await tx.execute({
        sql: `DELETE FROM student_sessions
              WHERE auth_method = 'credentials'
                AND user_id IN (
                  SELECT id FROM student_accounts WHERE email_normalized = ?
                )`,
        args: [targetEmailNorm],
      });
      await tx.execute({
        sql: "DELETE FROM admin_accounts WHERE id = ?",
        args: [targetId],
      });
      await tx.commit();
      return { ok: true };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}

export async function markAdminGoogleLogin(
  rawEmail: string,
  getDb: () => Promise<Client> = ensureSchema,
  nowIso: string = new Date().toISOString()
): Promise<void> {
  const emailCheck = validateAndNormalizeAdminGmail(rawEmail);
  if (!emailCheck.ok) return;

  const db = await getDb();
  await withDbWriteLock(db, async () => {
    await db.execute({
      sql: `UPDATE admin_accounts
            SET first_google_login_at = COALESCE(first_google_login_at, ?)
            WHERE email_normalized = ?`,
      args: [nowIso, emailCheck.email],
    });
  });
}

export async function getSuperAdminSecurityStatus(
  params: {
    adminId: string;
    userId: string;
    authMethod: AdminAuthMethod;
  },
  getDb: () => Promise<Client> = ensureSchema
): Promise<SuperAdminSecurityStatus | null> {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT adm.role,
                 adm.password_hash,
                 adm.password_configured_at,
                 adm.first_google_login_at,
                 a.email_verified,
                 (
                   SELECT COUNT(*)
                   FROM student_oauth_accounts o
                   WHERE o.user_id = a.id AND o.provider = 'google'
                 ) AS google_oauth_count
          FROM admin_accounts adm
          INNER JOIN student_accounts a
            ON a.email_normalized = adm.email_normalized
          WHERE adm.id = ? AND a.id = ?
          LIMIT 1`,
    args: [params.adminId, params.userId],
  });

  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  if (row.role !== "SUPER_ADMIN") return null;

  const passwordConfigured =
    typeof row.password_hash === "string" &&
    row.password_hash.length > 0 &&
    typeof row.password_configured_at === "string" &&
    row.password_configured_at.length > 0;

  const emailVerified =
    typeof row.email_verified === "string" && row.email_verified.trim().length > 0;
  const hasGoogleOAuth = Number(row.google_oauth_count ?? 0) > 0;
  const hasRecordedGoogleLogin =
    typeof row.first_google_login_at === "string" &&
    row.first_google_login_at.trim().length > 0;
  const googleLoginCompleted =
    emailVerified && (hasRecordedGoogleLogin || hasGoogleOAuth);

  if (params.authMethod === "google" && emailVerified && !hasRecordedGoogleLogin) {
    const now = new Date().toISOString();
    await withDbWriteLock(db, async () => {
      await db.execute({
        sql: `UPDATE admin_accounts
              SET first_google_login_at = COALESCE(first_google_login_at, ?)
              WHERE id = ?`,
        args: [now, params.adminId],
      });
    });
  }

  return {
    passwordConfigured,
    googleLoginCompleted,
    authMethod: params.authMethod,
  };
}

export async function setupSuperAdminPassword(
  params: {
    adminId: string;
    userId: string;
    email: string;
    newPassword: unknown;
    confirmPassword: unknown;
  },
  getDb: () => Promise<Client> = ensureSchema
): Promise<
  | { ok: true }
  | { ok: false; status: 400 | 403 | 409; error: string }
> {
  if (typeof params.confirmPassword !== "string") {
    return { ok: false, status: 400, error: "تکرار رمز عبور الزامی است." };
  }

  const policyCheck = validateAdminPasswordPolicy(params.newPassword, params.email);
  if (!policyCheck.ok) {
    return { ok: false, status: 400, error: policyCheck.error };
  }

  if (policyCheck.password !== params.confirmPassword) {
    return {
      ok: false,
      status: 400,
      error: "رمز عبور جدید و تکرار آن با یکدیگر مطابقت ندارند.",
    };
  }

  const passwordHash = await hashAdminPassword(policyCheck.password);
  const db = await getDb();

  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      const existingRes = await tx.execute({
        sql: `SELECT adm.id,
                     adm.role,
                     adm.password_hash,
                     adm.first_google_login_at,
                     a.email_verified,
                     (
                       SELECT COUNT(*)
                       FROM student_oauth_accounts o
                       WHERE o.user_id = a.id AND o.provider = 'google'
                     ) AS google_oauth_count
              FROM admin_accounts adm
              INNER JOIN student_accounts a
                ON a.email_normalized = adm.email_normalized
              WHERE adm.id = ? AND a.id = ?
              LIMIT 1`,
        args: [params.adminId, params.userId],
      });

      if (existingRes.rows.length === 0) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 403,
          error: "حساب مدیر کل معتبر یافت نشد.",
        };
      }

      const row = existingRes.rows[0];
      if (row.role !== "SUPER_ADMIN") {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 403,
          error: "تنظیم رمز عبور فقط برای مدیر کل سیستم (SUPER_ADMIN) مجاز است.",
        };
      }

      const emailVerified =
        typeof row.email_verified === "string" &&
        row.email_verified.trim().length > 0;
      const googleCompleted =
        emailVerified &&
        ((typeof row.first_google_login_at === "string" &&
          row.first_google_login_at.trim().length > 0) ||
          Number(row.google_oauth_count ?? 0) > 0);

      if (!googleCompleted) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 403,
          error: "تنظیم رمز عبور فقط پس از اولین ورود تاییدشده با گوگل مجاز است.",
        };
      }

      if (typeof row.password_hash === "string" && row.password_hash.length > 0) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 409,
          error: "رمز عبور قبلاً تنظیم شده است. برای تغییر آن از فرم تغییر رمز عبور استفاده کنید.",
        };
      }

      const now = new Date().toISOString();
      const updateRes = await tx.execute({
        sql: `UPDATE admin_accounts
              SET password_hash = ?,
                  password_configured_at = ?,
                  password_updated_at = ?,
                  first_google_login_at = COALESCE(first_google_login_at, ?),
                  updated_at = ?
              WHERE id = ?
                AND role = 'SUPER_ADMIN'
                AND password_hash IS NULL`,
        args: [passwordHash, now, now, now, now, params.adminId],
      });

      if ((updateRes.rowsAffected ?? 0) !== 1) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 409,
          error: "رمز عبور قبلاً تنظیم شده است.",
        };
      }

      await tx.commit();
      return { ok: true };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}

export async function changeSuperAdminPassword(
  params: {
    adminId: string;
    userId: string;
    email: string;
    currentPassword: unknown;
    newPassword: unknown;
    confirmPassword: unknown;
  },
  getDb: () => Promise<Client> = ensureSchema,
  nowMs: number = Date.now()
): Promise<
  | { ok: true; invalidatedPasswordSessions: number }
  | { ok: false; status: 400 | 403 | 409 | 429; error: string; retryAfterSeconds?: number }
> {
  const rateBucket = buildAdminPasswordChangeBucket(params.adminId);

  if (typeof params.currentPassword !== "string" || params.currentPassword.length === 0) {
    return { ok: false, status: 400, error: "وارد کردن رمز عبور فعلی الزامی است." };
  }

  if (typeof params.confirmPassword !== "string") {
    return { ok: false, status: 400, error: "تکرار رمز عبور جدید الزامی است." };
  }

  const policyCheck = validateAdminPasswordPolicy(params.newPassword, params.email);
  if (!policyCheck.ok) {
    return { ok: false, status: 400, error: policyCheck.error };
  }

  if (policyCheck.password !== params.confirmPassword) {
    return {
      ok: false,
      status: 400,
      error: "رمز عبور جدید و تکرار آن با یکدیگر مطابقت ندارند.",
    };
  }

  if (policyCheck.password === params.currentPassword) {
    return {
      ok: false,
      status: 400,
      error: "رمز عبور جدید باید با رمز عبور فعلی متفاوت باشد.",
    };
  }

  const db = await getDb();
  const currentRes = await db.execute({
    sql: `SELECT adm.id, adm.role, adm.password_hash
          FROM admin_accounts adm
          INNER JOIN student_accounts a
            ON a.email_normalized = adm.email_normalized
          WHERE adm.id = ? AND a.id = ?
          LIMIT 1`,
    args: [params.adminId, params.userId],
  });

  if (currentRes.rows.length === 0 || currentRes.rows[0].role !== "SUPER_ADMIN") {
    return {
      ok: false,
      status: 403,
      error: "تغییر رمز عبور فقط برای مدیر کل سیستم (SUPER_ADMIN) مجاز است.",
    };
  }

  const existingHash = currentRes.rows[0].password_hash;
  if (typeof existingHash !== "string" || existingHash.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "هنوز رمز عبوری تنظیم نشده است. ابتدا رمز عبور اولیه را تنظیم کنید.",
    };
  }

  const rateReservation = await reserveRateLimitAttempt([rateBucket], getDb, nowMs);
  if (!rateReservation.allowed) {
    return {
      ok: false,
      status: 429,
      retryAfterSeconds: rateReservation.retryAfterSeconds,
      error: "تعداد تلاش‌های ناموفق برای تغییر رمز عبور بیش از حد مجاز است. لطفاً دقایقی دیگر دوباره تلاش کنید.",
    };
  }

  const currentMatches = await verifyAdminPassword(
    params.currentPassword,
    existingHash
  );
  if (!currentMatches) {
    const failureState = await finalizeReservedRateLimitFailure(
      [rateBucket],
      getDb,
      nowMs
    );
    if (!failureState.allowed) {
      return {
        ok: false,
        status: 429,
        retryAfterSeconds: failureState.retryAfterSeconds,
        error: "تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً دقایقی دیگر دوباره تلاش کنید.",
      };
    }
    return { ok: false, status: 403, error: "رمز عبور فعلی نادرست است." };
  }

  const nextHash = await hashAdminPassword(policyCheck.password);

  const txResult = await withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      const now = new Date(nowMs).toISOString();
      const updateRes = await tx.execute({
        sql: `UPDATE admin_accounts
              SET password_hash = ?,
                  password_updated_at = ?,
                  updated_at = ?
              WHERE id = ?
                AND role = 'SUPER_ADMIN'
                AND password_hash = ?`,
        args: [nextHash, now, now, params.adminId, existingHash],
      });

      if ((updateRes.rowsAffected ?? 0) !== 1) {
        await tx.rollback().catch(() => {});
        return {
          ok: false as const,
          status: 409 as const,
          error: "وضعیت رمز عبور هم‌زمان تغییر کرده است. لطفاً صفحه را تازه‌سازی کنید.",
        };
      }

      const deleteSessionsRes = await tx.execute({
        sql: `DELETE FROM student_sessions
              WHERE user_id = ? AND auth_method = 'credentials'`,
        args: [params.userId],
      });

      await tx.commit();
      return {
        ok: true as const,
        invalidatedPasswordSessions: deleteSessionsRes.rowsAffected ?? 0,
      };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });

  if (txResult.ok) {
    await releaseReservedRateLimitSuccess(
      { clearBucketKeys: [rateBucket.bucketKey] },
      getDb,
      nowMs
    ).catch(() => {});
  } else {
    await releaseReservedRateLimitSuccess(
      { decrementBucketKeys: [rateBucket.bucketKey] },
      getDb,
      nowMs
    ).catch(() => {});
  }

  return txResult;
}

export type SuperAdminPasswordAuthResult =
  | {
      ok: true;
      user: {
        id: string;
        adminId: string;
        email: string;
        name: string | null;
        image: string | null;
      };
    }
  | {
      ok: false;
      code: "INVALID_CREDENTIALS" | "RATE_LIMITED";
      retryAfterSeconds?: number;
    };

export async function authenticateSuperAdminWithPassword(
  params: {
    email: unknown;
    password: unknown;
    clientIp?: string | null;
  },
  getDb: () => Promise<Client> = ensureSchema,
  nowMs: number = Date.now()
): Promise<SuperAdminPasswordAuthResult> {
  const rawNormalizedEmail =
    typeof params.email === "string" ? normalizeEmail(params.email) : "";
  const clientIp =
    typeof params.clientIp === "string" && params.clientIp.trim()
      ? params.clientIp.trim()
      : "unknown";

  const buckets = buildAdminPasswordLoginBuckets({
    normalizedEmail: rawNormalizedEmail,
    clientIp,
  });

  const rateCheck = await reserveRateLimitAttempt(buckets, getDb, nowMs);
  if (!rateCheck.allowed) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      retryAfterSeconds: rateCheck.retryAfterSeconds,
    };
  }

  const emailCheck = validateAndNormalizeAdminGmail(params.email);
  const candidatePassword =
    typeof params.password === "string" &&
    params.password.length > 0 &&
    params.password.length <= MAX_ADMIN_PASSWORD_LENGTH
      ? params.password
      : "";

  const db = await getDb();
  let row: Record<string, unknown> | null = null;

  if (emailCheck.ok) {
    const res = await db.execute({
      sql: `SELECT adm.id AS admin_id,
                   adm.email AS admin_email,
                   adm.role AS admin_role,
                   adm.password_hash,
                   adm.password_configured_at,
                   adm.first_google_login_at,
                   a.id AS user_id,
                   a.email_verified,
                   a.google_name,
                   a.avatar_url,
                   (
                     SELECT COUNT(*)
                     FROM student_oauth_accounts o
                     WHERE o.user_id = a.id AND o.provider = 'google'
                   ) AS google_oauth_count
            FROM admin_accounts adm
            INNER JOIN student_accounts a
              ON a.email_normalized = adm.email_normalized
            WHERE adm.email_normalized = ?
            LIMIT 1`,
      args: [emailCheck.email],
    });
    if (res.rows.length > 0) {
      row = res.rows[0] as Record<string, unknown>;
    }
  }

  const isEligible = Boolean(
    row &&
      row.admin_role === "SUPER_ADMIN" &&
      typeof row.password_hash === "string" &&
      row.password_hash.length > 0 &&
      typeof row.password_configured_at === "string" &&
      row.password_configured_at.length > 0 &&
      typeof row.user_id === "string" &&
      row.user_id.length > 0 &&
      typeof row.email_verified === "string" &&
      row.email_verified.trim().length > 0 &&
      ((typeof row.first_google_login_at === "string" &&
        row.first_google_login_at.trim().length > 0) ||
        Number(row.google_oauth_count ?? 0) > 0)
  );

  const hashToVerify = isEligible
    ? String(row?.password_hash)
    : DUMMY_ADMIN_PASSWORD_HASH;
  const passwordMatches = await verifyAdminPassword(candidatePassword, hashToVerify);

  if (!isEligible || !passwordMatches || candidatePassword.length === 0 || !row) {
    const failureState = await finalizeReservedRateLimitFailure(
      buckets,
      getDb,
      nowMs
    );
    if (!failureState.allowed) {
      return {
        ok: false,
        code: "RATE_LIMITED",
        retryAfterSeconds: failureState.retryAfterSeconds,
      };
    }
    return { ok: false, code: "INVALID_CREDENTIALS" };
  }

  const nowIso = new Date(nowMs).toISOString();
  const userId = String(row.user_id);

  await releaseReservedRateLimitSuccess(
    {
      clearBucketKeys: [buckets[0].bucketKey],
      decrementBucketKeys: [buckets[1].bucketKey],
    },
    getDb,
    nowMs
  ).catch(() => {});
  await withDbWriteLock(db, async () => {
    await db.execute({
      sql: "UPDATE student_accounts SET last_login_at = ?, updated_at = ? WHERE id = ?",
      args: [nowIso, nowIso, userId],
    });
  });

  return {
    ok: true,
    user: {
      id: userId,
      adminId: String(row.admin_id),
      email: String(row.admin_email),
      name: typeof row.google_name === "string" ? row.google_name : null,
      image: typeof row.avatar_url === "string" ? row.avatar_url : null,
    },
  };
}

export async function resolveAdminPasswordSessionEligibility(
  userId: string,
  getDb: () => Promise<Client> = ensureSchema
): Promise<boolean> {
  if (!userId) return false;
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT adm.role,
                 adm.password_hash,
                 adm.password_configured_at,
                 adm.first_google_login_at,
                 a.email_verified,
                 (
                   SELECT COUNT(*)
                   FROM student_oauth_accounts o
                   WHERE o.user_id = a.id AND o.provider = 'google'
                 ) AS google_oauth_count
          FROM student_accounts a
          INNER JOIN admin_accounts adm
            ON adm.email_normalized = a.email_normalized
          WHERE a.id = ?
          LIMIT 1`,
    args: [userId],
  });
  if (res.rows.length === 0) return false;
  const row = res.rows[0];
  return Boolean(
    row.role === "SUPER_ADMIN" &&
      typeof row.password_hash === "string" &&
      row.password_hash.length > 0 &&
      typeof row.password_configured_at === "string" &&
      row.password_configured_at.length > 0 &&
      typeof row.email_verified === "string" &&
      row.email_verified.trim().length > 0 &&
      ((typeof row.first_google_login_at === "string" &&
        row.first_google_login_at.trim().length > 0) ||
        Number(row.google_oauth_count ?? 0) > 0)
  );
}
