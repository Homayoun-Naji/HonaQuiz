import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import { ensureSchema, withDbWriteLock } from "./db.ts";

export interface RateLimitBucketSpec {
  bucketKey: string;
  maxAttempts: number;
  windowMs: number;
  lockMs: number;
}

export type RateLimitCheckResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export const ADMIN_LOGIN_EMAIL_WINDOW_MS = 15 * 60 * 1000;
export const ADMIN_LOGIN_EMAIL_MAX_ATTEMPTS = 5;
export const ADMIN_LOGIN_EMAIL_LOCK_MS = 15 * 60 * 1000;

export const ADMIN_LOGIN_IP_WINDOW_MS = 15 * 60 * 1000;
export const ADMIN_LOGIN_IP_MAX_ATTEMPTS = 15;
export const ADMIN_LOGIN_IP_LOCK_MS = 15 * 60 * 1000;

export const ADMIN_PASSWORD_CHANGE_WINDOW_MS = 15 * 60 * 1000;
export const ADMIN_PASSWORD_CHANGE_MAX_ATTEMPTS = 5;
export const ADMIN_PASSWORD_CHANGE_LOCK_MS = 15 * 60 * 1000;

export const PUBLIC_REPORT_IP_WINDOW_MS = 15 * 60 * 1000;
export const PUBLIC_REPORT_IP_MAX_ATTEMPTS = 20;
export const PUBLIC_REPORT_IP_LOCK_MS = 15 * 60 * 1000;

export const PUBLIC_VISIT_IP_WINDOW_MS = 15 * 60 * 1000;
export const PUBLIC_VISIT_IP_MAX_ATTEMPTS = 60;
export const PUBLIC_VISIT_IP_LOCK_MS = 5 * 60 * 1000;

const RATE_LIMIT_CLEANUP_INTERVAL_MS = 30 * 60 * 1000;
const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;
const lastRateLimitCleanupByDb = new WeakMap<Client, number>();

function hashIdentifier(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function normalizeCandidateIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64 || !/^[a-fA-F0-9.:%_/-]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function extractClientIpFromHeaders(
  headers?: Headers | Record<string, string | string[] | undefined> | null
): string {
  if (!headers) return "unknown";

  const readHeader = (name: string): string | null => {
    if (typeof (headers as Headers).get === "function") {
      return (headers as Headers).get(name);
    }
    const record = headers as Record<string, string | string[] | undefined>;
    const raw = record[name] ?? record[name.toLowerCase()];
    if (Array.isArray(raw)) return raw[0] ?? null;
    return typeof raw === "string" ? raw : null;
  };

  // Prefer single-IP proxy-authoritative headers before X-Forwarded-For to prevent
  // trivial rate-limit bypass via forged leftmost X-Forwarded-For entries.
  const trustedSingleIp =
    normalizeCandidateIp(readHeader("x-vercel-forwarded-for")) ??
    normalizeCandidateIp(readHeader("cf-connecting-ip")) ??
    normalizeCandidateIp(readHeader("x-real-ip"));
  if (trustedSingleIp) {
    return trustedSingleIp;
  }

  const xForwardedFor = readHeader("x-forwarded-for");
  if (xForwardedFor) {
    const parts = xForwardedFor
      .split(",")
      .map((part) => normalizeCandidateIp(part))
      .filter((part): part is string => Boolean(part));
    if (parts.length > 0) {
      // Edge proxies append the peer IP on the right; leftmost entries can be client-supplied.
      return parts[parts.length - 1];
    }
  }

  return "unknown";
}

export function buildPublicReportIpBucket(clientIp: string): RateLimitBucketSpec {
  return {
    bucketKey: `pub_report_ip:${hashIdentifier(clientIp || "unknown")}`,
    maxAttempts: PUBLIC_REPORT_IP_MAX_ATTEMPTS,
    windowMs: PUBLIC_REPORT_IP_WINDOW_MS,
    lockMs: PUBLIC_REPORT_IP_LOCK_MS,
  };
}

export function buildPublicVisitIpBucket(clientIp: string): RateLimitBucketSpec {
  return {
    bucketKey: `pub_visit_ip:${hashIdentifier(clientIp || "unknown")}`,
    maxAttempts: PUBLIC_VISIT_IP_MAX_ATTEMPTS,
    windowMs: PUBLIC_VISIT_IP_WINDOW_MS,
    lockMs: PUBLIC_VISIT_IP_LOCK_MS,
  };
}

export function buildAdminPasswordLoginBuckets(params: {
  normalizedEmail: string;
  clientIp: string;
}): RateLimitBucketSpec[] {
  const emailBucketKey = `admin_pw_email:${hashIdentifier(params.normalizedEmail || "empty")}`;
  const ipBucketKey = `admin_pw_ip:${hashIdentifier(params.clientIp || "unknown")}`;

  return [
    {
      bucketKey: emailBucketKey,
      maxAttempts: ADMIN_LOGIN_EMAIL_MAX_ATTEMPTS,
      windowMs: ADMIN_LOGIN_EMAIL_WINDOW_MS,
      lockMs: ADMIN_LOGIN_EMAIL_LOCK_MS,
    },
    {
      bucketKey: ipBucketKey,
      maxAttempts: ADMIN_LOGIN_IP_MAX_ATTEMPTS,
      windowMs: ADMIN_LOGIN_IP_WINDOW_MS,
      lockMs: ADMIN_LOGIN_IP_LOCK_MS,
    },
  ];
}

export function buildAdminPasswordChangeBucket(adminId: string): RateLimitBucketSpec {
  return {
    bucketKey: `admin_pw_change:${hashIdentifier(adminId)}`,
    maxAttempts: ADMIN_PASSWORD_CHANGE_MAX_ATTEMPTS,
    windowMs: ADMIN_PASSWORD_CHANGE_WINDOW_MS,
    lockMs: ADMIN_PASSWORD_CHANGE_LOCK_MS,
  };
}

function triggerThrottledRateLimitCleanup(db: Client, nowMs: number): void {
  const lastRun = lastRateLimitCleanupByDb.get(db) ?? 0;
  if (nowMs - lastRun < RATE_LIMIT_CLEANUP_INTERVAL_MS) return;
  lastRateLimitCleanupByDb.set(db, nowMs);

  const staleCutoffIso = new Date(nowMs - RATE_LIMIT_RETENTION_MS).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  void withDbWriteLock(db, async () => {
    await db.execute({
      sql: `DELETE FROM auth_rate_limits
            WHERE updated_at < ?
              AND (locked_until IS NULL OR locked_until < ?)`,
      args: [staleCutoffIso, nowIso],
    });
  }).catch(() => {
    // Non-fatal cleanup must never interfere with authentication requests.
  });
}

export async function checkRateLimitBuckets(
  buckets: RateLimitBucketSpec[],
  getDb: () => Promise<Client> = ensureSchema,
  nowMs: number = Date.now()
): Promise<RateLimitCheckResult> {
  if (buckets.length === 0) return { allowed: true };

  const db = await getDb();
  const placeholders = buckets.map(() => "?").join(", ");
  const res = await db.execute({
    sql: `SELECT bucket_key, attempt_count, window_started_at, locked_until
          FROM auth_rate_limits
          WHERE bucket_key IN (${placeholders})`,
    args: buckets.map((b) => b.bucketKey),
  });

  const specByKey = new Map(buckets.map((b) => [b.bucketKey, b]));
  let maxRetrySeconds = 0;

  for (const row of res.rows) {
    const key = String(row.bucket_key);
    const spec = specByKey.get(key);
    if (!spec) continue;

    const lockedUntilMs =
      typeof row.locked_until === "string" && row.locked_until.trim()
        ? Date.parse(row.locked_until)
        : NaN;

    if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
      const remaining = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000));
      if (remaining > maxRetrySeconds) {
        maxRetrySeconds = remaining;
      }
      continue;
    }

    const windowStartMs =
      typeof row.window_started_at === "string"
        ? Date.parse(row.window_started_at)
        : NaN;
    const count = Number(row.attempt_count ?? 0);
    if (
      Number.isFinite(windowStartMs) &&
      windowStartMs + spec.windowMs > nowMs &&
      count >= spec.maxAttempts
    ) {
      const remaining = Math.max(
        1,
        Math.ceil((windowStartMs + spec.windowMs - nowMs) / 1000)
      );
      if (remaining > maxRetrySeconds) {
        maxRetrySeconds = remaining;
      }
    }
  }

  triggerThrottledRateLimitCleanup(db, nowMs);

  if (maxRetrySeconds > 0) {
    return { allowed: false, retryAfterSeconds: maxRetrySeconds };
  }

  return { allowed: true };
}

export async function recordRateLimitFailures(
  buckets: RateLimitBucketSpec[],
  getDb: () => Promise<Client> = ensureSchema,
  nowMs: number = Date.now()
): Promise<RateLimitCheckResult> {
  if (buckets.length === 0) return { allowed: true };

  const db = await getDb();
  const nowIso = new Date(nowMs).toISOString();

  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      let maxRetrySeconds = 0;

      for (const spec of buckets) {
        const existingRes = await tx.execute({
          sql: `SELECT attempt_count, window_started_at, locked_until
                FROM auth_rate_limits
                WHERE bucket_key = ?
                LIMIT 1`,
          args: [spec.bucketKey],
        });

        let nextCount = 1;
        let nextWindowStartIso = nowIso;
        let nextLockedUntilIso: string | null = null;

        if (existingRes.rows.length > 0) {
          const row = existingRes.rows[0];
          const prevCount = Number(row.attempt_count ?? 0);
          const windowStartMs =
            typeof row.window_started_at === "string"
              ? Date.parse(row.window_started_at)
              : NaN;
          const lockedUntilMs =
            typeof row.locked_until === "string" && row.locked_until.trim()
              ? Date.parse(row.locked_until)
              : NaN;

          if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
            nextCount = prevCount + 1;
            nextWindowStartIso =
              typeof row.window_started_at === "string"
                ? row.window_started_at
                : nowIso;
            nextLockedUntilIso = String(row.locked_until);
            maxRetrySeconds = Math.max(
              maxRetrySeconds,
              Math.ceil((lockedUntilMs - nowMs) / 1000)
            );
          } else if (
            Number.isFinite(windowStartMs) &&
            windowStartMs + spec.windowMs > nowMs
          ) {
            nextCount = prevCount + 1;
            nextWindowStartIso = String(row.window_started_at);
            if (nextCount >= spec.maxAttempts) {
              const lockUntilMs = nowMs + spec.lockMs;
              nextLockedUntilIso = new Date(lockUntilMs).toISOString();
              maxRetrySeconds = Math.max(
                maxRetrySeconds,
                Math.ceil(spec.lockMs / 1000)
              );
            }
          }
        }

        if (nextCount >= spec.maxAttempts && !nextLockedUntilIso) {
          nextLockedUntilIso = new Date(nowMs + spec.lockMs).toISOString();
          maxRetrySeconds = Math.max(
            maxRetrySeconds,
            Math.ceil(spec.lockMs / 1000)
          );
        }

        await tx.execute({
          sql: `INSERT INTO auth_rate_limits (
                  bucket_key, attempt_count, window_started_at, locked_until, updated_at
                ) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(bucket_key) DO UPDATE SET
                  attempt_count = excluded.attempt_count,
                  window_started_at = excluded.window_started_at,
                  locked_until = excluded.locked_until,
                  updated_at = excluded.updated_at`,
          args: [
            spec.bucketKey,
            nextCount,
            nextWindowStartIso,
            nextLockedUntilIso,
            nowIso,
          ],
        });
      }

      await tx.commit();

      if (maxRetrySeconds > 0) {
        return { allowed: false, retryAfterSeconds: maxRetrySeconds };
      }
      return { allowed: true };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}

export async function clearRateLimitBuckets(
  bucketKeys: string[],
  getDb: () => Promise<Client> = ensureSchema
): Promise<void> {
  if (bucketKeys.length === 0) return;

  const db = await getDb();
  const placeholders = bucketKeys.map(() => "?").join(", ");
  await withDbWriteLock(db, async () => {
    await db.execute({
      sql: `DELETE FROM auth_rate_limits WHERE bucket_key IN (${placeholders})`,
      args: bucketKeys,
    });
  });
}

/**
 * Atomically checks rate-limit buckets and reserves an attempt slot inside a
 * write transaction BEFORE executing expensive password verification (`scrypt`),
 * preventing concurrent burst requests from bypassing limits or exhausting memory.
 */
export async function reserveRateLimitAttempt(
  buckets: RateLimitBucketSpec[],
  getDb: () => Promise<Client> = ensureSchema,
  nowMs: number = Date.now()
): Promise<RateLimitCheckResult> {
  if (buckets.length === 0) return { allowed: true };

  const db = await getDb();
  const nowIso = new Date(nowMs).toISOString();

  const outcome = await withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      let maxRetrySeconds = 0;
      const pendingUpdates: Array<{
        bucketKey: string;
        nextCount: number;
        nextWindowStartIso: string;
      }> = [];

      for (const spec of buckets) {
        const existingRes = await tx.execute({
          sql: `SELECT attempt_count, window_started_at, locked_until
                FROM auth_rate_limits
                WHERE bucket_key = ?
                LIMIT 1`,
          args: [spec.bucketKey],
        });

        let nextCount = 1;
        let nextWindowStartIso = nowIso;

        if (existingRes.rows.length > 0) {
          const row = existingRes.rows[0];
          const lockedUntilMs =
            typeof row.locked_until === "string" && row.locked_until.trim()
              ? Date.parse(row.locked_until)
              : NaN;

          if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
            maxRetrySeconds = Math.max(
              maxRetrySeconds,
              Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000))
            );
            continue;
          }

          const windowStartMs =
            typeof row.window_started_at === "string"
              ? Date.parse(row.window_started_at)
              : NaN;
          const prevCount = Number(row.attempt_count ?? 0);

          if (
            Number.isFinite(windowStartMs) &&
            windowStartMs + spec.windowMs > nowMs
          ) {
            if (prevCount >= spec.maxAttempts) {
              maxRetrySeconds = Math.max(
                maxRetrySeconds,
                Math.max(1, Math.ceil((windowStartMs + spec.windowMs - nowMs) / 1000))
              );
              continue;
            }
            nextCount = prevCount + 1;
            nextWindowStartIso = String(row.window_started_at);
          }
        }

        pendingUpdates.push({
          bucketKey: spec.bucketKey,
          nextCount,
          nextWindowStartIso,
        });
      }

      if (maxRetrySeconds > 0) {
        await tx.rollback().catch(() => {});
        return { allowed: false as const, retryAfterSeconds: maxRetrySeconds };
      }

      for (const upd of pendingUpdates) {
        await tx.execute({
          sql: `INSERT INTO auth_rate_limits (
                  bucket_key, attempt_count, window_started_at, locked_until, updated_at
                ) VALUES (?, ?, ?, NULL, ?)
                ON CONFLICT(bucket_key) DO UPDATE SET
                  attempt_count = excluded.attempt_count,
                  window_started_at = excluded.window_started_at,
                  locked_until = NULL,
                  updated_at = excluded.updated_at`,
          args: [upd.bucketKey, upd.nextCount, upd.nextWindowStartIso, nowIso],
        });
      }

      await tx.commit();
      return { allowed: true as const };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });

  triggerThrottledRateLimitCleanup(db, nowMs);
  return outcome;
}

/**
 * Locks any reserved bucket whose recorded count has reached `maxAttempts`
 * after a failed password verification.
 */
export async function finalizeReservedRateLimitFailure(
  buckets: RateLimitBucketSpec[],
  getDb: () => Promise<Client> = ensureSchema,
  nowMs: number = Date.now()
): Promise<RateLimitCheckResult> {
  if (buckets.length === 0) return { allowed: true };

  const db = await getDb();
  const nowIso = new Date(nowMs).toISOString();

  return withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      let maxRetrySeconds = 0;

      for (const spec of buckets) {
        const existingRes = await tx.execute({
          sql: `SELECT attempt_count, window_started_at, locked_until
                FROM auth_rate_limits
                WHERE bucket_key = ?
                LIMIT 1`,
          args: [spec.bucketKey],
        });

        if (existingRes.rows.length === 0) continue;
        const row = existingRes.rows[0];
        const count = Number(row.attempt_count ?? 0);
        const windowStartMs =
          typeof row.window_started_at === "string"
            ? Date.parse(row.window_started_at)
            : NaN;
        const lockedUntilMs =
          typeof row.locked_until === "string" && row.locked_until.trim()
            ? Date.parse(row.locked_until)
            : NaN;

        if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
          maxRetrySeconds = Math.max(
            maxRetrySeconds,
            Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000))
          );
          continue;
        }

        if (
          Number.isFinite(windowStartMs) &&
          windowStartMs + spec.windowMs > nowMs &&
          count >= spec.maxAttempts
        ) {
          const lockUntilIso = new Date(nowMs + spec.lockMs).toISOString();
          await tx.execute({
            sql: `UPDATE auth_rate_limits
                  SET locked_until = ?, updated_at = ?
                  WHERE bucket_key = ?`,
            args: [lockUntilIso, nowIso, spec.bucketKey],
          });
          maxRetrySeconds = Math.max(
            maxRetrySeconds,
            Math.max(1, Math.ceil(spec.lockMs / 1000))
          );
        }
      }

      await tx.commit();
      if (maxRetrySeconds > 0) {
        return { allowed: false, retryAfterSeconds: maxRetrySeconds };
      }
      return { allowed: true };
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}

export async function releaseReservedRateLimitSuccess(
  params: {
    clearBucketKeys?: string[];
    decrementBucketKeys?: string[];
  },
  getDb: () => Promise<Client> = ensureSchema,
  nowMs: number = Date.now()
): Promise<void> {
  const clearKeys = params.clearBucketKeys ?? [];
  const decKeys = params.decrementBucketKeys ?? [];
  if (clearKeys.length === 0 && decKeys.length === 0) return;

  const db = await getDb();
  const nowIso = new Date(nowMs).toISOString();

  await withDbWriteLock(db, async () => {
    const tx = await db.transaction("write");
    try {
      if (clearKeys.length > 0) {
        const placeholders = clearKeys.map(() => "?").join(", ");
        await tx.execute({
          sql: `DELETE FROM auth_rate_limits WHERE bucket_key IN (${placeholders})`,
          args: clearKeys,
        });
      }

      for (const key of decKeys) {
        await tx.execute({
          sql: `UPDATE auth_rate_limits
                SET attempt_count = MAX(0, attempt_count - 1),
                    locked_until = NULL,
                    updated_at = ?
                WHERE bucket_key = ?`,
          args: [nowIso, key],
        });
      }

      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  });
}
