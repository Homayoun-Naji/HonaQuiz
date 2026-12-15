import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import type {
  Adapter,
  AdapterAccount,
  AdapterSession,
  AdapterUser,
} from "next-auth/adapters";
import { ensureSchema } from "./db.ts";
import { normalizeEmail } from "./student-profile.ts";

interface ExtendedAdapterUser extends AdapterUser {
  givenName?: string | null;
  familyName?: string | null;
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
      const emailVerifiedIso =
        user.emailVerified instanceof Date && Number.isFinite(user.emailVerified.getTime())
          ? user.emailVerified.toISOString()
          : null;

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
        sql: `SELECT id, email, email_verified, google_name, avatar_url
              FROM student_accounts
              WHERE email_normalized = ?
              LIMIT 1`,
        args: [emailNorm],
      });
      if (res.rows.length === 0) return null;
      return rowToAdapterUser(res.rows[0] as Record<string, unknown>);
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
    },

    async deleteUser(userId) {
      const db = await getDb();
      await db.execute({
        sql: "DELETE FROM student_accounts WHERE id = ?",
        args: [userId],
      });
    },

    async linkAccount(account: AdapterAccount) {
      if (account.provider !== "google" || !account.providerAccountId) {
        throw new Error("Only verified Google OAuth accounts may be linked.");
      }

      const db = await getDb();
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
        await tx.rollback();
        throw err;
      }
    },

    async unlinkAccount({ provider, providerAccountId }) {
      const db = await getDb();
      await db.execute({
        sql: `DELETE FROM student_oauth_accounts
              WHERE provider = ? AND provider_account_id = ?`,
        args: [provider, providerAccountId],
      });
    },

    async createSession(session) {
      const db = await getDb();
      const now = new Date().toISOString();
      const expiresIso = session.expires.toISOString();

      await db.execute({
        sql: `INSERT INTO student_sessions (session_token, user_id, expires, created_at)
              VALUES (?, ?, ?, ?)`,
        args: [session.sessionToken, session.userId, expiresIso, now],
      });

      return {
        sessionToken: session.sessionToken,
        userId: session.userId,
        expires: session.expires,
      };
    },

    async getSessionAndUser(sessionToken) {
      if (!sessionToken) return null;
      const db = await getDb();
      const res = await db.execute({
        sql: `SELECT s.session_token, s.user_id, s.expires,
                     a.id, a.email, a.email_verified, a.google_name, a.avatar_url
              FROM student_sessions s
              INNER JOIN student_accounts a ON a.id = s.user_id
              WHERE s.session_token = ?
              LIMIT 1`,
        args: [sessionToken],
      });

      if (res.rows.length === 0) return null;
      const row = res.rows[0] as Record<string, unknown>;
      const expiresDate = new Date(String(row.expires));

      if (!Number.isFinite(expiresDate.getTime()) || expiresDate.getTime() <= Date.now()) {
        await db.execute({
          sql: "DELETE FROM student_sessions WHERE session_token = ?",
          args: [sessionToken],
        });
        return null;
      }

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
      const existing = await db.execute({
        sql: `SELECT session_token, user_id, expires
              FROM student_sessions
              WHERE session_token = ?
              LIMIT 1`,
        args: [session.sessionToken],
      });
      if (existing.rows.length === 0) return null;

      const row = existing.rows[0];
      const nextExpires =
        session.expires instanceof Date ? session.expires : new Date(String(row.expires));
      const nextUserId = session.userId ?? String(row.user_id);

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
    },

    async deleteSession(sessionToken) {
      const db = await getDb();
      await db.execute({
        sql: "DELETE FROM student_sessions WHERE session_token = ?",
        args: [sessionToken],
      });
    },
  };
}
