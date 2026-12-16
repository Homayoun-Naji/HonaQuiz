import crypto from "node:crypto";
import type { Client } from "@libsql/client";
import type { Question } from "@/types/quiz";
import type { StudentSessionUser } from "@/types/student";
import {
  buildPublicErrorPayload,
  classifyUnexpectedError,
  createRequestId,
} from "./app-errors.ts";
import {
  buildPublicReportIpBucket,
  extractClientIpFromHeaders,
  reserveRateLimitAttempt,
} from "./auth-rate-limit.ts";
import { ensureSchema } from "./db.ts";
import { logError, logWarn, type LogSubsystem } from "./logger.ts";
import { isValidReportCategory } from "./reports.ts";
import { verifySameOriginMutationRequest } from "./request-security.ts";
import {
  getStudentAccountAndProfile,
  upsertStudentProfile,
} from "./student-profile-repository.ts";
import {
  getStudentProgressMap,
  resetStudentPackageProgress,
  syncStudentProgress,
  type SyncRepositoryOptions,
} from "./student-sync-repository.ts";

export interface StudentApiDeps {
  getSessionUser: () => Promise<StudentSessionUser | null>;
  getDb?: () => Promise<Client>;
  syncOptions?: SyncRepositoryOptions;
}

export interface ReportApiDeps {
  getSessionUser: () => Promise<StudentSessionUser | null>;
  getQuestionById: (questionId: string, packageId: string) => Promise<Question | null>;
  getDb?: () => Promise<Client>;
}

function jsonNoStore(body: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store");
  return Response.json(body, { status, headers });
}

function handleStudentRouteError(
  err: unknown,
  params: {
    operation: string;
    subsystem?: LogSubsystem;
    fallbackMessage: string;
    resourceId?: string;
  }
): Response {
  const requestId = createRequestId();
  const classified = classifyUnexpectedError(err, {
    fallbackMessage: params.fallbackMessage,
    resourceId: params.resourceId,
  });

  logError(params.subsystem ?? "student-api", params.operation, {
    requestId,
    errorCode: classified.code,
    category: classified.category,
    retryable: classified.retryable,
    resourceId: params.resourceId,
    error: err,
  });

  return jsonNoStore(
    buildPublicErrorPayload({
      error: classified.userMessage,
      status: classified.status,
      code: classified.code,
      category: classified.category,
      retryable: classified.retryable,
      requestId,
    }),
    classified.status
  );
}

async function authenticateStudent(
  deps: Pick<StudentApiDeps, "getSessionUser">
): Promise<
  | { ok: true; user: StudentSessionUser }
  | { ok: false; response: Response }
> {
  const user = await deps.getSessionUser();
  if (!user || !user.id || !user.email) {
    return {
      ok: false,
      response: jsonNoStore(
        buildPublicErrorPayload({
          error: "نشست کاربری شما معتبر نیست یا منقضی شده است. لطفاً دوباره با حساب گوگل وارد شوید.",
          status: 401,
          code: "AUTH_REQUIRED",
        }),
        401
      ),
    };
  }
  return { ok: true, user };
}

export async function handleStudentProfileGet(
  deps: StudentApiDeps
): Promise<Response> {
  try {
    const authResult = await authenticateStudent(deps);
    if (!authResult.ok) return authResult.response;

    const getDb = deps.getDb ?? ensureSchema;
    const loaded = await getStudentAccountAndProfile(authResult.user.id, getDb);
    if (!loaded) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "حساب کاربری یافت نشد.",
          status: 404,
          code: "NOT_FOUND",
        }),
        404
      );
    }

    return jsonNoStore({
      ok: true,
      account: {
        id: loaded.account.id,
        email: loaded.account.email,
        googleName: loaded.account.googleName,
        googleGivenName: loaded.account.googleGivenName,
        googleFamilyName: loaded.account.googleFamilyName,
      },
      profile: loaded.profile,
    });
  } catch (err) {
    return handleStudentRouteError(err, {
      operation: "student.profile.get",
      fallbackMessage: "خطا در دریافت اطلاعات پروفایل.",
    });
  }
}

export async function handleStudentProfilePut(
  request: Request,
  deps: StudentApiDeps
): Promise<Response> {
  try {
    const originCheck = verifySameOriginMutationRequest(request);
    if (!originCheck.ok) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: originCheck.error,
          status: originCheck.status,
          code: "ORIGIN_FORBIDDEN",
        }),
        originCheck.status
      );
    }

    const authResult = await authenticateStudent(deps);
    if (!authResult.ok) return authResult.response;

    const rawBody = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "ساختار درخواست نامعتبر است.",
          status: 400,
          code: "INVALID_JSON_BODY",
        }),
        400
      );
    }

    // Never trust client-supplied email or userId; strip them before validation.
    const {
      email: _ignoredEmail,
      userId: _ignoredUserId,
      id: _ignoredId,
      ...sanitizedInput
    } = rawBody;
    void _ignoredEmail;
    void _ignoredUserId;
    void _ignoredId;

    const getDb = deps.getDb ?? ensureSchema;
    const result = await upsertStudentProfile(
      authResult.user.id,
      sanitizedInput,
      getDb
    );
    if (!result.ok) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: result.error,
          status: result.status,
          fieldErrors: result.fieldErrors,
        }),
        result.status
      );
    }

    return jsonNoStore({ ok: true, profile: result.profile });
  } catch (err) {
    return handleStudentRouteError(err, {
      operation: "student.profile.put",
      fallbackMessage: "خطا در ذخیره اطلاعات پروفایل.",
    });
  }
}

export async function handleStudentSyncGet(deps: StudentApiDeps): Promise<Response> {
  try {
    const authResult = await authenticateStudent(deps);
    if (!authResult.ok) return authResult.response;

    const getDb = deps.getDb ?? ensureSchema;
    const resultsMap = await getStudentProgressMap(authResult.user.id, getDb);
    return jsonNoStore({
      ok: true,
      resultsMap,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    return handleStudentRouteError(err, {
      operation: "student.sync.get",
      fallbackMessage: "خطا در دریافت وضعیت پیشرفت از سرور.",
    });
  }
}

export async function handleStudentSyncPost(
  request: Request,
  deps: StudentApiDeps
): Promise<Response> {
  try {
    const originCheck = verifySameOriginMutationRequest(request);
    if (!originCheck.ok) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: originCheck.error,
          status: originCheck.status,
          code: "ORIGIN_FORBIDDEN",
        }),
        originCheck.status
      );
    }

    const authResult = await authenticateStudent(deps);
    if (!authResult.ok) return authResult.response;

    const body = (await request.json().catch(() => null)) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "بدنه درخواست همگام‌سازی معتبر نیست.",
          status: 400,
          code: "INVALID_JSON_BODY",
        }),
        400
      );
    }

    const getDb = deps.getDb ?? ensureSchema;
    const outcome = await syncStudentProgress(
      authResult.user.id,
      body,
      getDb,
      deps.syncOptions
    );

    if (!outcome.ok) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: outcome.error,
          status: outcome.status,
          code: outcome.status === 403 ? "PROFILE_INCOMPLETE" : undefined,
        }),
        outcome.status
      );
    }

    return jsonNoStore({
      ok: true,
      resultsMap: outcome.resultsMap,
      summary: outcome.summary,
      syncedAt: outcome.syncedAt,
    });
  } catch (err) {
    return handleStudentRouteError(err, {
      operation: "student.sync.post",
      fallbackMessage: "خطا در همگام‌سازی اطلاعات با سرور.",
    });
  }
}

export async function handleStudentProgressResetPost(
  request: Request,
  deps: StudentApiDeps
): Promise<Response> {
  try {
    const originCheck = verifySameOriginMutationRequest(request);
    if (!originCheck.ok) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: originCheck.error,
          status: originCheck.status,
          code: "ORIGIN_FORBIDDEN",
        }),
        originCheck.status
      );
    }

    const authResult = await authenticateStudent(deps);
    if (!authResult.ok) return authResult.response;

    const body = (await request.json().catch(() => null)) as {
      packageId?: unknown;
      resetAt?: unknown;
    } | null;

    const packageId = typeof body?.packageId === "string" ? body.packageId : "";
    const resetAt =
      typeof body?.resetAt === "string" ? body.resetAt : new Date().toISOString();

    const getDb = deps.getDb ?? ensureSchema;
    const outcome = await resetStudentPackageProgress(
      authResult.user.id,
      packageId,
      resetAt,
      getDb,
      deps.syncOptions
    );

    if (!outcome.ok) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: outcome.error,
          status: outcome.status,
          code: outcome.status === 403 ? "PROFILE_INCOMPLETE" : undefined,
        }),
        outcome.status
      );
    }

    return jsonNoStore({ ok: true, resetAt: outcome.resetAt });
  } catch (err) {
    return handleStudentRouteError(err, {
      operation: "student.progress.reset",
      fallbackMessage: "خطا در بازنشانی وضعیت بسته آموزشی.",
    });
  }
}

interface ReportRequestBody {
  questionId?: string;
  packageId?: string;
  category?: string;
  description?: string;
  reporterName?: string;
  visitorToken?: string;
  clientReportId?: string;
  userId?: string;
}

export async function handleCreateReportPost(
  request: Request,
  deps: ReportApiDeps
): Promise<Response> {
  try {
    const originCheck = verifySameOriginMutationRequest(request);
    if (!originCheck.ok) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: originCheck.error,
          status: originCheck.status,
          code: "ORIGIN_FORBIDDEN",
        }),
        originCheck.status
      );
    }

    const db = await (deps.getDb ?? ensureSchema)();
    const clientIp = extractClientIpFromHeaders(request.headers);
    const rateCheck = await reserveRateLimitAttempt(
      [buildPublicReportIpBucket(clientIp)],
      async () => db
    );
    if (!rateCheck.allowed) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "تعداد گزارش‌های ارسالی بیش از حد مجاز است. لطفاً دقایقی دیگر دوباره تلاش کنید.",
          status: 429,
          code: "RATE_LIMITED",
          retryable: true,
        }),
        429,
        { "Retry-After": String(rateCheck.retryAfterSeconds) }
      );
    }

    const body = (await request.json().catch(() => null)) as ReportRequestBody | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "ساختار درخواست گزارش معتبر نیست.",
          status: 400,
          code: "INVALID_JSON_BODY",
        }),
        400
      );
    }

    const questionId =
      typeof body.questionId === "string" ? body.questionId.trim().slice(0, 120) : "";
    const packageId =
      typeof body.packageId === "string" ? body.packageId.trim().slice(0, 120) : "";
    const category = body.category;
    const description =
      typeof body.description === "string" ? body.description.trim().slice(0, 1000) : "";
    const reporterName =
      typeof body.reporterName === "string"
        ? body.reporterName.trim().slice(0, 60)
        : "";
    const rawToken =
      typeof body.visitorToken === "string" ? body.visitorToken.trim() : "";
    const rawClientReportId =
      typeof body.clientReportId === "string" ? body.clientReportId.trim() : "";
    const clientReportId =
      rawClientReportId && /^[a-zA-Z0-9_-]{8,128}$/.test(rawClientReportId)
        ? rawClientReportId
        : null;

    if (!questionId || !packageId) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "اطلاعات سؤال معتبر نیست.",
          status: 400,
          code: "VALIDATION_ERROR",
        }),
        400
      );
    }

    if (!isValidReportCategory(category)) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "دسته گزارش انتخاب‌شده معتبر نیست.",
          status: 400,
          code: "VALIDATION_ERROR",
        }),
        400
      );
    }

    if (category === "other" && description.length === 0) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "برای گزینه «غیره»، نوشتن توضیحات الزامی است.",
          status: 400,
          code: "VALIDATION_ERROR",
        }),
        400
      );
    }

    const question = await deps.getQuestionById(questionId, packageId);
    if (!question) {
      return jsonNoStore(
        buildPublicErrorPayload({
          error: "سؤال مورد نظر یافت نشد.",
          status: 404,
          code: "NOT_FOUND",
        }),
        404
      );
    }

    const now = new Date().toISOString();

    if (clientReportId) {
      const existingByClientId = await db.execute({
        sql: "SELECT id FROM question_reports WHERE client_report_id = ? LIMIT 1",
        args: [clientReportId],
      });
      if (existingByClientId.rows.length > 0) {
        return jsonNoStore(
          {
            ok: true,
            id: Number(existingByClientId.rows[0].id ?? 0),
            deduplicated: true,
          },
          200
        );
      }
    }

    // Never trust client-supplied userId; derive strictly from verified session.
    let authenticatedUserId: string | null = null;
    let sessionFirstName: string | null = null;
    try {
      const sessionUser = await deps.getSessionUser();
      if (sessionUser?.id) {
        authenticatedUserId = sessionUser.id;
        sessionFirstName = sessionUser.profile?.firstName ?? null;
      }
    } catch (sessionErr) {
      logWarn("reports", "report_optional_session_lookup", {
        errorCode: "AUTH_REQUIRED",
        category: "authentication",
        retryable: false,
        error: sessionErr,
      });
    }
    const effectiveReporterName = reporterName || sessionFirstName || "";

    const tokenHash =
      rawToken.length >= 8
        ? crypto.createHash("sha256").update(rawToken).digest("hex")
        : null;

    if (tokenHash || authenticatedUserId) {
      const duplicateCheck = authenticatedUserId
        ? await db.execute({
            sql: `SELECT id FROM question_reports
                  WHERE question_id = ? AND category = ? AND user_id = ? AND status = 'new'
                  LIMIT 1`,
            args: [questionId, category, authenticatedUserId],
          })
        : await db.execute({
            sql: `SELECT id FROM question_reports
                  WHERE question_id = ? AND category = ? AND reporter_token_hash = ? AND status = 'new'
                  LIMIT 1`,
            args: [questionId, category, tokenHash],
          });
      if (duplicateCheck.rows.length > 0) {
        return jsonNoStore(
          buildPublicErrorPayload({
            error: "شما قبلاً این مورد را برای این سؤال گزارش کرده‌اید.",
            status: 409,
            code: "DUPLICATE_RECORD",
          }),
          409
        );
      }
    }

    let insertedId = 0;
    try {
      const insertRes = await db.execute({
        sql: `INSERT INTO question_reports
              (question_id, package_id, subject, grade, category, description, reporter_name, reporter_token_hash, user_id, client_report_id, status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
        args: [
          question.id,
          packageId,
          question.subject,
          question.grade,
          category,
          description || null,
          effectiveReporterName || null,
          tokenHash,
          authenticatedUserId,
          clientReportId,
          now,
        ],
      });
      insertedId = Number(insertRes.lastInsertRowid ?? 0);
    } catch (insertErr) {
      // Handle concurrent duplicate retries with the same client_report_id idempotently
      if (clientReportId) {
        const raced = await db.execute({
          sql: "SELECT id FROM question_reports WHERE client_report_id = ? LIMIT 1",
          args: [clientReportId],
        });
        if (raced.rows.length > 0) {
          return jsonNoStore(
            {
              ok: true,
              id: Number(raced.rows[0].id ?? 0),
              deduplicated: true,
            },
            200
          );
        }
      }
      throw insertErr;
    }

    if (tokenHash) {
      await Promise.all([
        db.execute({
          sql: "UPDATE visitor_tokens SET last_activity_at = ? WHERE token_hash = ?",
          args: [now, tokenHash],
        }),
        db.execute({
          sql: "UPDATE visitor_names SET last_activity_at = ? WHERE token_hash = ?",
          args: [now, tokenHash],
        }),
      ]).catch((activityErr) => {
        logWarn("reports", "update_visitor_activity_after_report", {
          errorCode: "DB_WRITE_FAILED",
          category: "database",
          retryable: true,
          error: activityErr,
        });
      });
    }

    return jsonNoStore({ ok: true, id: insertedId }, 201);
  } catch (err) {
    return handleStudentRouteError(err, {
      operation: "reports.create",
      subsystem: "reports",
      fallbackMessage: "خطا در ثبت گزارش. لطفاً دوباره تلاش کنید.",
    });
  }
}
