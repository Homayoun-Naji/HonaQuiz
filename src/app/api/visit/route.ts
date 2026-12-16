import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildPublicErrorPayload,
  classifyUnexpectedError,
  createRequestId,
} from "@/lib/app-errors";
import {
  buildPublicVisitIpBucket,
  extractClientIpFromHeaders,
  reserveRateLimitAttempt,
} from "@/lib/auth-rate-limit";
import { ensureSchema, withDbWriteLock } from "@/lib/db";
import { logError } from "@/lib/logger";
import { verifySameOriginMutationRequest } from "@/lib/request-security";

export const dynamic = "force-dynamic";

interface VisitBody {
  visitorToken?: string;
  firstName?: string;
  countVisit?: boolean;
}

export async function POST(request: Request) {
  try {
    const originCheck = verifySameOriginMutationRequest(request);
    if (!originCheck.ok) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: originCheck.error,
          status: originCheck.status,
          code: "ORIGIN_FORBIDDEN",
        }),
        { status: originCheck.status }
      );
    }

    const db = await ensureSchema();
    const clientIp = extractClientIpFromHeaders(request.headers);
    const rateCheck = await reserveRateLimitAttempt(
      [buildPublicVisitIpBucket(clientIp)],
      async () => db
    );
    if (!rateCheck.allowed) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: "تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.",
          status: 429,
          code: "RATE_LIMITED",
          retryable: true,
        }),
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.retryAfterSeconds) },
        }
      );
    }

    const body = (await request.json().catch(() => ({}))) as VisitBody;
    const now = new Date().toISOString();

    const rawToken = typeof body.visitorToken === "string" ? body.visitorToken.trim() : "";
    const countVisit = body.countVisit !== false;
    const tokenHash =
      rawToken.length >= 8
        ? crypto.createHash("sha256").update(rawToken).digest("hex")
        : null;

    await withDbWriteLock(db, async () => {
      const tx = await db.transaction("write");
      try {
        if (countVisit) {
          await tx.execute({
            sql: "UPDATE counters SET value = value + 1 WHERE key = 'total_visits'",
            args: [],
          });
        }

        if (tokenHash) {
          const insertRes = await tx.execute({
            sql: "INSERT OR IGNORE INTO visitor_tokens (token_hash, created_at, last_activity_at) VALUES (?, ?, ?)",
            args: [tokenHash, now, now],
          });
          if ((insertRes.rowsAffected ?? 0) > 0) {
            await tx.execute({
              sql: "UPDATE counters SET value = value + 1 WHERE key = 'unique_visitors'",
              args: [],
            });
          } else {
            await tx.execute({
              sql: "UPDATE visitor_tokens SET last_activity_at = ? WHERE token_hash = ?",
              args: [now, tokenHash],
            });
          }
        }

        const cleanName =
          typeof body.firstName === "string" ? body.firstName.trim().slice(0, 60) : "";

        if (cleanName.length > 0) {
          if (tokenHash) {
            const existingUser = await tx.execute({
              sql: "SELECT id FROM visitor_names WHERE token_hash = ? LIMIT 1",
              args: [tokenHash],
            });
            if (existingUser.rows.length > 0) {
              await tx.execute({
                sql: "UPDATE visitor_names SET first_name = ?, last_activity_at = ? WHERE id = ?",
                args: [cleanName, now, Number(existingUser.rows[0].id)],
              });
            } else if (!countVisit) {
              await tx.execute({
                sql: "INSERT INTO visitor_names (first_name, created_at, token_hash, last_activity_at) VALUES (?, ?, ?, ?)",
                args: [cleanName, now, tokenHash, now],
              });
            }
          } else if (!countVisit) {
            await tx.execute({
              sql: "INSERT INTO visitor_names (first_name, created_at, last_activity_at) VALUES (?, ?, ?)",
              args: [cleanName, now, now],
            });
          }
        } else if (tokenHash) {
          await tx.execute({
            sql: "UPDATE visitor_names SET last_activity_at = ? WHERE token_hash = ?",
            args: [now, tokenHash],
          });
        }

        await tx.commit();
      } catch (err) {
        await tx.rollback().catch(() => {});
        throw err;
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    const requestId = createRequestId();
    const classified = classifyUnexpectedError(err, {
      fallbackMessage: "ثبت بازدید با خطا مواجه شد.",
    });
    logError("student-api", "visit_track", {
      requestId,
      errorCode: classified.code,
      category: classified.category,
      retryable: classified.retryable,
      error: err,
    });
    return NextResponse.json(
      buildPublicErrorPayload({
        error: classified.userMessage,
        status: classified.status,
        code: classified.code,
        category: classified.category,
        retryable: classified.retryable,
        requestId,
      }),
      { status: classified.status }
    );
  }
}
