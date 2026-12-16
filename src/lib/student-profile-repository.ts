import type { Client } from "@libsql/client";
import type { Grade } from "@/types/quiz";
import type { StudentGender, StudentProfile } from "@/types/student";
import { ensureSchema, withDbWriteLock } from "./db.ts";
import { normalizeEmail, validateStudentProfileInput } from "./student-profile.ts";

export interface StudentAccountRecord {
  id: string;
  email: string;
  emailVerified: string | null;
  googleName: string | null;
  googleGivenName: string | null;
  googleFamilyName: string | null;
  avatarUrl: string | null;
}

export interface StudentAccountWithProfile {
  account: StudentAccountRecord;
  profile: StudentProfile | null;
}

export async function getStudentAccountAndProfile(
  userId: string,
  getDb: () => Promise<Client> = ensureSchema
): Promise<StudentAccountWithProfile | null> {
  if (!userId) return null;
  const db = await getDb();

  const res = await db.execute({
    sql: `SELECT a.id, a.email, a.email_verified, a.google_name, a.google_given_name,
                 a.google_family_name, a.avatar_url,
                 p.first_name, p.last_name, p.gender, p.grade, p.birth_year,
                 p.created_at AS profile_created_at, p.updated_at AS profile_updated_at
          FROM student_accounts a
          LEFT JOIN student_profiles p ON p.user_id = a.id
          WHERE a.id = ?
          LIMIT 1`,
    args: [userId],
  });

  if (res.rows.length === 0) return null;
  const row = res.rows[0] as Record<string, unknown>;

  const account: StudentAccountRecord = {
    id: String(row.id),
    email: String(row.email),
    emailVerified: row.email_verified ? String(row.email_verified) : null,
    googleName: row.google_name ? String(row.google_name) : null,
    googleGivenName: row.google_given_name ? String(row.google_given_name) : null,
    googleFamilyName: row.google_family_name ? String(row.google_family_name) : null,
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
  };

  const hasProfile =
    typeof row.first_name === "string" &&
    typeof row.last_name === "string" &&
    (row.gender === "female" || row.gender === "male");

  const profile: StudentProfile | null = hasProfile
    ? {
        userId: account.id,
        email: account.email,
        firstName: String(row.first_name),
        lastName: String(row.last_name),
        gender: row.gender as StudentGender,
        grade:
          row.grade !== null && row.grade !== undefined
            ? (Number(row.grade) as Grade)
            : null,
        birthYear:
          row.birth_year !== null && row.birth_year !== undefined
            ? Number(row.birth_year)
            : null,
        createdAt: String(row.profile_created_at),
        updatedAt: String(row.profile_updated_at),
      }
    : null;

  return { account, profile };
}

export async function upsertStudentProfile(
  userId: string,
  rawInput: unknown,
  getDb: () => Promise<Client> = ensureSchema
): Promise<
  | { ok: true; profile: StudentProfile }
  | { ok: false; status: 400 | 401 | 403; error: string; fieldErrors?: Record<string, string> }
> {
  const validated = validateStudentProfileInput(rawInput);
  if (!validated.ok) {
    return {
      ok: false,
      status: 400,
      error: validated.error,
      fieldErrors: validated.fieldErrors as Record<string, string>,
    };
  }

  const db = await getDb();
  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      const accountRes = await tx.execute({
        sql: `SELECT id, email, email_verified
              FROM student_accounts
              WHERE id = ?
              LIMIT 1`,
        args: [userId],
      });

      if (accountRes.rows.length === 0) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 401,
          error: "حساب کاربری معتبر یافت نشد. لطفاً دوباره وارد شوید.",
        };
      }

      const accountRow = accountRes.rows[0];
      if (!accountRow.email_verified) {
        await tx.rollback().catch(() => {});
        return {
          ok: false,
          status: 403,
          error: "ایمیل حساب گوگل شما تایید نشده است.",
        };
      }

      const now = new Date().toISOString();
      const { firstName, lastName, gender, grade, birthYear } = validated.data;

      await tx.execute({
        sql: `INSERT INTO student_profiles (
                user_id, first_name, last_name, gender, grade, birth_year, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET
                first_name = excluded.first_name,
                last_name = excluded.last_name,
                gender = excluded.gender,
                grade = excluded.grade,
                birth_year = excluded.birth_year,
                updated_at = excluded.updated_at`,
        args: [userId, firstName, lastName, gender, grade, birthYear, now, now],
      });

      const readBack = await tx.execute({
        sql: `SELECT a.id, a.email, p.first_name, p.last_name, p.gender, p.grade, p.birth_year,
                     p.created_at AS profile_created_at, p.updated_at AS profile_updated_at
              FROM student_accounts a
              INNER JOIN student_profiles p ON p.user_id = a.id
              WHERE a.id = ?
              LIMIT 1`,
        args: [userId],
      });

      if (readBack.rows.length === 0) {
        throw new Error("Failed to load saved student profile.");
      }

      const row = readBack.rows[0] as Record<string, unknown>;
      await tx.commit();

      return {
        ok: true,
        profile: {
          userId: String(row.id),
          email: String(row.email),
          firstName: String(row.first_name),
          lastName: String(row.last_name),
          gender: row.gender as StudentGender,
          grade:
            row.grade !== null && row.grade !== undefined
              ? (Number(row.grade) as Grade)
              : null,
          birthYear:
            row.birth_year !== null && row.birth_year !== undefined
              ? Number(row.birth_year)
              : null,
          createdAt: String(row.profile_created_at),
          updatedAt: String(row.profile_updated_at),
        },
      };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}

export async function recordGoogleSignInMetadata(
  params: {
    userId: string;
    email: string;
    emailVerified: boolean;
    googleName?: string | null;
    googleGivenName?: string | null;
    googleFamilyName?: string | null;
    avatarUrl?: string | null;
  },
  getDb: () => Promise<Client> = ensureSchema
): Promise<void> {
  if (!params.emailVerified) {
    throw new Error("Cannot record unverified Google sign-in.");
  }

  const db = await getDb();
  const now = new Date().toISOString();
  const emailNorm = normalizeEmail(params.email);

  await withDbWriteLock(db, async () => {
    // Only update email if another account does not already own that normalized email.
    const collisionRes = await db.execute({
      sql: `SELECT id FROM student_accounts WHERE email_normalized = ? AND id != ? LIMIT 1`,
      args: [emailNorm, params.userId],
    });

    const canUpdateEmail = collisionRes.rows.length === 0;

    if (canUpdateEmail) {
      await db.execute({
        sql: `UPDATE student_accounts
              SET email = ?,
                  email_normalized = ?,
                  email_verified = COALESCE(email_verified, ?),
                  google_name = COALESCE(?, google_name),
                  google_given_name = COALESCE(?, google_given_name),
                  google_family_name = COALESCE(?, google_family_name),
                  avatar_url = COALESCE(?, avatar_url),
                  last_login_at = ?,
                  updated_at = ?
              WHERE id = ?`,
        args: [
          emailNorm,
          emailNorm,
          now,
          params.googleName?.trim().slice(0, 120) || null,
          params.googleGivenName?.trim().slice(0, 60) || null,
          params.googleFamilyName?.trim().slice(0, 60) || null,
          params.avatarUrl?.trim().slice(0, 500) || null,
          now,
          now,
          params.userId,
        ],
      });
    } else {
      await db.execute({
        sql: `UPDATE student_accounts
              SET email_verified = COALESCE(email_verified, ?),
                  google_name = COALESCE(?, google_name),
                  google_given_name = COALESCE(?, google_given_name),
                  google_family_name = COALESCE(?, google_family_name),
                  avatar_url = COALESCE(?, avatar_url),
                  last_login_at = ?,
                  updated_at = ?
              WHERE id = ?`,
        args: [
          now,
          params.googleName?.trim().slice(0, 120) || null,
          params.googleGivenName?.trim().slice(0, 60) || null,
          params.googleFamilyName?.trim().slice(0, 60) || null,
          params.avatarUrl?.trim().slice(0, 500) || null,
          now,
          now,
          params.userId,
        ],
      });
    }

    await db.execute({
      sql: `UPDATE admin_accounts
            SET first_google_login_at = COALESCE(first_google_login_at, ?)
            WHERE email_normalized = ?`,
      args: [now, emailNorm],
    });
  });
}
