import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import type {
  Adapter,
  AdapterAccount,
  AdapterSession,
  AdapterUser,
} from "next-auth/adapters";
import { ensureSchema, withDbWriteLock } from "./db.ts";
import { normalizeEmail } from "./student-profile.ts";

interface ExtendedAdapterUser extends AdapterUser {
  givenName?: string | null;
  familyName?: string | null;
  verifiedByGoogle?: boolean;
}

const EXPIRED_SESSION_CLEANUP_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
export const ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours
const lastCleanupByDb = new WeakMap<Client, number>();

export async function createDatabaseSessionWithMethod(
  params: {
    sessionToken: string;
    userId: string;
    expires: Date;
    authMethod: "google" | "credentials";
  },
  getDb: () => Promise<Client> = ensureSchema
): Promise<AdapterSession> {
  const db = await getDb();
  const now = new Date().toISOString();
  const expiresIso = params.expires.toISOString();

  await withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      if (params.authMethod === "credentials") {
        const eligibleRes = await tx.execute({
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
          args: [params.userId],
        });
        const row = eligibleRes.rows[0];
        const isEligible = Boolean(
          row &&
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
        if (!isEligible) {
          await tx.rollback().catch(() => {});
          throw new Error(
            "Credentials session creation is restricted to eligible SUPER_ADMIN accounts."
          );
        }
      }

      await tx.execute({
        sql: `INSERT INTO student_sessions (session_token, user_id, expires, auth_method, created_at)
              VALUES (?, ?, ?, ?, ?)`,
        args: [params.sessionToken, params.userId, expiresIso, params.authMethod, now],
      });
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });

  triggerThrottledSessionCleanup(db);

  return {
    sessionToken: params.sessionToken,
    userId: params.userId,
    expires: params.expires,
  };
}

export async function getSessionAuthMethod(
  sessionToken: string | null | undefined,
  getDb: () => Promise<Client> = ensureSchema
): Promise<"google" | "credentials" | null> {
  if (!sessionToken) return null;
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT s.auth_method, s.expires, s.created_at,
                 adm.role AS admin_role, adm.password_hash AS admin_password_hash
          FROM student_sessions s
          INNER JOIN student_accounts a ON a.id = s.user_id
          LEFT JOIN admin_accounts adm ON adm.email_normalized = a.email_normalized
          WHERE s.session_token = ?
          LIMIT 1`,
    args: [sessionToken],
  });
  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  const nowMs = Date.now();
  const expiresMs = Date.parse(String(row.expires));
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return null;
  }
  if (row.auth_method === "credentials") {
    const createdAtMs =
      typeof row.created_at === "string" ? Date.parse(row.created_at) : NaN;
    if (
      !Number.isFinite(createdAtMs) ||
      createdAtMs + ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS * 1000 <= nowMs ||
      row.admin_role !== "SUPER_ADMIN" ||
      typeof row.admin_password_hash !== "string" ||
      row.admin_password_hash.length === 0
    ) {
      return null;
    }
    return "credentials";
  }
  return "google";
}

export async function purgeExpiredStudentSessions(
  getDb: () => Promise<Client> = ensureSchema,
  nowMs = Date.now()
): Promise<number> {
  const db = await getDb();
  const cutoffIso = new Date(nowMs).toISOString();
  const res = await withDbWriteLock(db, async () =>
    db.execute({
      sql: "DELETE FROM student_sessions WHERE expires < ?",
      args: [cutoffIso],
    })
  );
  return res.rowsAffected ?? 0;
}

function triggerThrottledSessionCleanup(db: Client): void {
  const nowMs = Date.now();
  const lastRun = lastCleanupByDb.get(db) ?? 0;
  if (nowMs - lastRun < EXPIRED_SESSION_CLEANUP_INTERVAL_MS) {
    return;
  }
  lastCleanupByDb.set(db, nowMs);
  void purgeExpiredStudentSessions(async () => db, nowMs).catch(() => {
    // Non-fatal maintenance cleanup must never break normal auth requests.
  });
}

function rowToAdapterUser(row: Record<string, unknown>): AdapterUser {
  const emailVerifiedStr =
    typeof row.email_verified === "string" && row.email_verified.trim().length > 0
      ? row.email_verified
      : null;
  const emailVerifiedDate = emailVerifiedStr ? new Date(emailVerifiedStr) : null;

  return {
    id: String(row.id),
    email: String(row.email),
    emailVerified:
      emailVerifiedDate && Number.isFinite(emailVerifiedDate.getTime())
        ? emailVerifiedDate
        : null,
    name: typeof row.google_name === "string" ? row.google_name : null,
    image: typeof row.avatar_url === "string" ? row.avatar_url : null,
  };
}

export function createLibsqlStudentAdapter(
  getDb: () => Promise<Client> = ensureSchema
): Adapter {
  return {
    async createUser(user) {
      const extUser = user as ExtendedAdapterUser;
      const emailNorm = normalizeEmail(user.email || "");
      if (!emailNorm) {
        throw new Error("Verified email is required to create a student account.");
      }

      const db = await getDb();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      // Persist email_verified immediately when Google OIDC verified the email,
      // rather than relying solely on the post-session events.signIn hook.
      const emailVerifiedIso =
        user.emailVerified instanceof Date && Number.isFinite(user.emailVerified.getTime())
          ? user.emailVerified.toISOString()
          : extUser.verifiedByGoogle === true
            ? now
            : null;

      await withDbWriteLock(db, async () => {
        await db.execute({
          sql: `INSERT INTO student_accounts (
                  id, email, email_normalized, email_verified,
                  google_name, google_given_name, google_family_name, avatar_url,
                  created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            id,
            emailNorm,
            emailNorm,
            emailVerifiedIso,
            typeof user.name === "string" ? user.name.trim().slice(0, 120) : null,
            typeof extUser.givenName === "string" ? extUser.givenName.trim().slice(0, 60) : null,
            typeof extUser.familyName === "string" ? extUser.familyName.trim().slice(0, 60) : null,
            typeof user.image === "string" ? user.image.trim().slice(0, 500) : null,
            now,
            now,
          ],
        });
      });

      return {
        id,
        email: emailNorm,
        emailVerified: emailVerifiedIso ? new Date(emailVerifiedIso) : null,
        name: typeof user.name === "string" ? user.name.trim().slice(0, 120) : null,
        image: typeof user.image === "string" ? user.image.trim().slice(0, 500) : null,
      };
    },

    async getUser(id) {
      const db = await getDb();
      const res = await db.execute({
        sql: `SELECT id, email, email_verified, google_name, avatar_url
              FROM student_accounts
              WHERE id = ?
              LIMIT 1`,
        args: [id],
      });
      if (res.rows.length === 0) return null;
      return rowToAdapterUser(res.rows[0] as Record<string, unknown>);
    },

    async getUserByEmail(email) {
      const emailNorm = normalizeEmail(email || "");
      if (!emailNorm) return null;

      const db = await getDb();
      const res = await db.execute({
        sql: `SELECT a.id, a.email, a.email_verified, a.google_name, a.avatar_url,
                     (SELECT COUNT(*) FROM student_oauth_accounts o WHERE o.user_id = a.id) AS oauth_count,
                     (SELECT COUNT(*) FROM student_sessions s WHERE s.user_id = a.id) AS session_count
              FROM student_accounts a
              WHERE a.email_normalized = ?
              LIMIT 1`,
        args: [emailNorm],
      });
      if (res.rows.length === 0) return null;
      const row = res.rows[0] as Record<string, unknown>;

      // If a prior account creation crashed before linkAccount completed, clean up
      // the orphaned unlinked row so that email is not permanently locked out.
      if (Number(row.oauth_count) === 0 && Number(row.session_count) === 0) {
        const orphanId = String(row.id);
        await withDbWriteLock(db, async () => {
          await db.execute({
            sql: `DELETE FROM student_accounts
                  WHERE id = ?
                    AND NOT EXISTS (SELECT 1 FROM student_oauth_accounts WHERE user_id = ?)
                    AND NOT EXISTS (SELECT 1 FROM student_sessions WHERE user_id = ?)`,
            args: [orphanId, orphanId, orphanId],
          });
        });
        return null;
      }

      return rowToAdapterUser(row);
    },

    async getUserByAccount({ provider, providerAccountId }) {
      const db = await getDb();
      const res = await db.execute({
        sql: `SELECT a.id, a.email, a.email_verified, a.google_name, a.avatar_url
              FROM student_oauth_accounts o
              INNER JOIN student_accounts a ON a.id = o.user_id
              WHERE o.provider = ? AND o.provider_account_id = ?
              LIMIT 1`,
        args: [provider, providerAccountId],
      });
      if (res.rows.length === 0) return null;
      return rowToAdapterUser(res.rows[0] as Record<string, unknown>);
    },

    async updateUser(user) {
      const db = await getDb();
      return withDbWriteLock(db, async () => {
        const existingRes = await db.execute({
          sql: `SELECT id, email, email_verified, google_name, avatar_url
                FROM student_accounts
                WHERE id = ?
                LIMIT 1`,
          args: [user.id],
        });
        if (existingRes.rows.length === 0) {
          throw new Error("Student account not found.");
        }

        const existing = rowToAdapterUser(existingRes.rows[0] as Record<string, unknown>);
        const nextEmail = user.email ? normalizeEmail(user.email) : existing.email;
        const nextEmailVerified =
          user.emailVerified !== undefined
            ? user.emailVerified instanceof Date && Number.isFinite(user.emailVerified.getTime())
              ? user.emailVerified.toISOString()
              : null
            : existing.emailVerified
              ? existing.emailVerified.toISOString()
              : null;
        const nextName = user.name !== undefined ? user.name : existing.name ?? null;
        const nextImage = user.image !== undefined ? user.image : existing.image ?? null;
        const now = new Date().toISOString();

        await db.execute({
          sql: `UPDATE student_accounts
                SET email = ?, email_normalized = ?, email_verified = ?,
                    google_name = ?, avatar_url = ?, updated_at = ?
                WHERE id = ?`,
          args: [
            nextEmail,
            nextEmail,
            nextEmailVerified,
            nextName,
            nextImage,
            now,
            user.id,
          ],
        });

        return {
          id: user.id,
          email: nextEmail,
          emailVerified: nextEmailVerified ? new Date(nextEmailVerified) : null,
          name: nextName,
          image: nextImage,
        };
      });
    },

    async deleteUser(userId) {
      const db = await getDb();
      await withDbWriteLock(db, async () => {
        const tx = await db.transaction("write");
        try {
          // Explicit cascade cleanup so stateless remote Turso HTTP deployments
          // (where connection-level PRAGMA foreign_keys may not persist) stay consistent.
          await tx.execute({
            sql: "DELETE FROM student_sessions WHERE user_id = ?",
            args: [userId],
          });
          await tx.execute({
            sql: "DELETE FROM student_oauth_accounts WHERE user_id = ?",
            args: [userId],
          });
          await tx.execute({
            sql: "DELETE FROM student_profiles WHERE user_id = ?",
            args: [userId],
          });
          await tx.execute({
            sql: "DELETE FROM student_completed_attempts WHERE user_id = ?",
            args: [userId],
          });
          await tx.execute({
            sql: "DELETE FROM student_package_progress WHERE user_id = ?",
            args: [userId],
          });
          await tx.execute({
            sql: "DELETE FROM student_visitor_links WHERE user_id = ?",
            args: [userId],
          });
          await tx.execute({
            sql: "UPDATE question_reports SET user_id = NULL WHERE user_id = ?",
            args: [userId],
          });
          await tx.execute({
            sql: "DELETE FROM student_accounts WHERE id = ?",
            args: [userId],
          });
          await tx.commit();
        } catch (err) {
          await tx.rollback().catch(() => {});
          throw err;
        }
      });
    },

    async linkAccount(account: AdapterAccount) {
      if (account.provider !== "google" || !account.providerAccountId) {
        throw new Error("Only verified Google OAuth accounts may be linked.");
      }

      const db = await getDb();
      return withDbWriteLock(db, async () => {
        const tx = await db.transaction("write");
        try {
          const existingForUser = await tx.execute({
            sql: `SELECT provider_account_id
                  FROM student_oauth_accounts
                  WHERE user_id = ? AND provider = ?
                  LIMIT 1`,
            args: [account.userId, account.provider],
          });

          if (existingForUser.rows.length > 0) {
            const existingSub = String(existingForUser.rows[0].provider_account_id);
            if (existingSub !== account.providerAccountId) {
              throw new Error("Another Google identity is already linked to this account.");
            }
            await tx.commit();
            return account;
          }

          const existingForSub = await tx.execute({
            sql: `SELECT user_id
                  FROM student_oauth_accounts
                  WHERE provider = ? AND provider_account_id = ?
                  LIMIT 1`,
            args: [account.provider, account.providerAccountId],
          });

          if (existingForSub.rows.length > 0) {
            const linkedUserId = String(existingForSub.rows[0].user_id);
            if (linkedUserId !== account.userId) {
              throw new Error("This Google identity is already linked to another account.");
            }
            await tx.commit();
            return account;
          }

          const now = new Date().toISOString();
          // Do not persist raw OAuth access_token / refresh_token / id_token in the database.
          await tx.execute({
            sql: `INSERT INTO student_oauth_accounts (
                    id, user_id, provider, provider_account_id, type, created_at
                  ) VALUES (?, ?, ?, ?, ?, ?)`,
            args: [
              crypto.randomUUID(),
              account.userId,
              account.provider,
              account.providerAccountId,
              account.type,
              now,
            ],
          });

          await tx.commit();
          return account;
        } catch (err) {
          await tx.rollback().catch(() => {});
          throw err;
        }
      });
    },

    async unlinkAccount({ provider, providerAccountId }) {
      const db = await getDb();
      await withDbWriteLock(db, async () => {
        await db.execute({
          sql: `DELETE FROM student_oauth_accounts
                WHERE provider = ? AND provider_account_id = ?`,
          args: [provider, providerAccountId],
        });
      });
    },

    async createSession(session) {
      return createDatabaseSessionWithMethod(
        {
          sessionToken: session.sessionToken,
          userId: session.userId,
          expires: session.expires,
          authMethod: "google",
        },
        getDb
      );
    },

    async getSessionAndUser(sessionToken) {
      if (!sessionToken) return null;
      const db = await getDb();
      const res = await db.execute({
        sql: `SELECT s.session_token, s.user_id, s.expires, s.auth_method, s.created_at,
                     a.id, a.email, a.email_verified, a.google_name, a.avatar_url,
                     adm.role AS admin_role,
                     adm.password_hash AS admin_password_hash,
                     adm.password_configured_at AS admin_password_configured_at
              FROM student_sessions s
              INNER JOIN student_accounts a ON a.id = s.user_id
              LEFT JOIN admin_accounts adm ON adm.email_normalized = a.email_normalized
              WHERE s.session_token = ?
              LIMIT 1`,
        args: [sessionToken],
      });

      if (res.rows.length === 0) {
        triggerThrottledSessionCleanup(db);
        return null;
      }
      const row = res.rows[0] as Record<string, unknown>;
      const expiresDate = new Date(String(row.expires));
      const nowMs = Date.now();
      const isCredentials = row.auth_method === "credentials";
      const createdAtMs =
        typeof row.created_at === "string" ? Date.parse(row.created_at) : NaN;
      const exceededCredentialsAbsoluteTtl =
        isCredentials &&
        (!Number.isFinite(createdAtMs) ||
          createdAtMs + ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS * 1000 <= nowMs);
      const revokedCredentialsPrivilege =
        isCredentials &&
        (row.admin_role !== "SUPER_ADMIN" ||
          typeof row.admin_password_hash !== "string" ||
          row.admin_password_hash.length === 0 ||
          typeof row.admin_password_configured_at !== "string" ||
          row.admin_password_configured_at.length === 0 ||
          typeof row.email_verified !== "string" ||
          row.email_verified.trim().length === 0);

      if (
        !Number.isFinite(expiresDate.getTime()) ||
        expiresDate.getTime() <= nowMs ||
        exceededCredentialsAbsoluteTtl ||
        revokedCredentialsPrivilege
      ) {
        await withDbWriteLock(db, async () => {
          await db.execute({
            sql: "DELETE FROM student_sessions WHERE session_token = ?",
            args: [sessionToken],
          });
        });
        triggerThrottledSessionCleanup(db);
        return null;
      }

      triggerThrottledSessionCleanup(db);

      const session: AdapterSession = {
        sessionToken: String(row.session_token),
        userId: String(row.user_id),
        expires: expiresDate,
      };
      const user = rowToAdapterUser(row);

      return { session, user };
    },

    async updateSession(session) {
      const db = await getDb();
      return withDbWriteLock(db, async () => {
        const existing = await db.execute({
          sql: `SELECT session_token, user_id, expires, auth_method, created_at
                FROM student_sessions
                WHERE session_token = ?
                LIMIT 1`,
          args: [session.sessionToken],
        });
        if (existing.rows.length === 0) return null;

        const row = existing.rows[0];
        const existingExpires = new Date(String(row.expires));
        const existingUserId = String(row.user_id);

        if (row.auth_method === "credentials") {
          const createdAtMs =
            typeof row.created_at === "string" ? Date.parse(row.created_at) : NaN;
          const absoluteMaxMs = Number.isFinite(createdAtMs)
            ? createdAtMs + ADMIN_PASSWORD_SESSION_MAX_AGE_SECONDS * 1000
            : existingExpires.getTime();
          const requestedMs =
            session.expires instanceof Date
              ? session.expires.getTime()
              : existingExpires.getTime();
          const cappedExpires = new Date(Math.min(requestedMs, absoluteMaxMs));

          // Auth.js session.js invokes updateSession on every credentials session read
          // because 12h TTL < (30d maxAge - 24h updateAge). Skip redundant DB writes
          // and preserve the hard 12h absolute ceiling from created_at.
          if (
            (session.userId === undefined || session.userId === existingUserId) &&
            existingExpires.getTime() <= absoluteMaxMs
          ) {
            return {
              sessionToken: session.sessionToken,
              userId: existingUserId,
              expires: existingExpires,
            };
          }

          const nextUserId = session.userId ?? existingUserId;
          await db.execute({
            sql: `UPDATE student_sessions
                  SET user_id = ?, expires = ?
                  WHERE session_token = ?`,
            args: [nextUserId, cappedExpires.toISOString(), session.sessionToken],
          });

          return {
            sessionToken: session.sessionToken,
            userId: nextUserId,
            expires: cappedExpires,
          };
        }

        const nextExpires =
          session.expires instanceof Date ? session.expires : existingExpires;
        const nextUserId = session.userId ?? existingUserId;

        await db.execute({
          sql: `UPDATE student_sessions
                SET user_id = ?, expires = ?
                WHERE session_token = ?`,
          args: [nextUserId, nextExpires.toISOString(), session.sessionToken],
        });

        return {
          sessionToken: session.sessionToken,
          userId: nextUserId,
          expires: nextExpires,
        };
      });
    },

    async deleteSession(sessionToken) {
      const db = await getDb();
      await withDbWriteLock(db, async () => {
        await db.execute({
          sql: "DELETE FROM student_sessions WHERE session_token = ?",
          args: [sessionToken],
        });
      });
    },
  };
}
