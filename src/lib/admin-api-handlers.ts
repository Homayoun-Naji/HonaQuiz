import type { Client } from "@libsql/client";
import {
  changeSuperAdminPassword,
  createAdminAccount,
  deleteAdminAccount,
  getSuperAdminSecurityStatus,
  listAdminAccounts,
  setupSuperAdminPassword,
  updateAdminRole,
  type AdminAuthCheckResult,
  type AdminAuthMethod,
} from "./admin-auth-repository.ts";
import {
  buildAdminErrorPayload,
  classifyUnexpectedError,
  createRequestId,
  type OperationExecutionStatus,
} from "./app-errors.ts";
import { ensureSchema } from "./db.ts";
import { logError, type LogSubsystem } from "./logger.ts";
import { verifySameOriginMutationRequest } from "./request-security.ts";

export interface AdminApiDeps {
  requireAdmin: () => Promise<AdminAuthCheckResult>;
  requireSuperAdmin?: () => Promise<AdminAuthCheckResult>;
  getAuthMethod?: () => Promise<AdminAuthMethod>;
  getDb?: () => Promise<Client>;
}

export function jsonNoStore(body: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store");
  return Response.json(body, { status, headers });
}

export function handleAdminRouteError(
  err: unknown,
  params: {
    operation: string;
    subsystem?: LogSubsystem;
    fallbackMessage: string;
    resourceId?: string;
    operationStatus?: OperationExecutionStatus;
    recommendedAction?: string;
    requestId?: string;
    extraErrors?: string[];
  }
): Response {
  const requestId = params.requestId ?? createRequestId();
  const classified = classifyUnexpectedError(err, {
    fallbackMessage: params.fallbackMessage,
    resourceId: params.resourceId,
    operationStatus: params.operationStatus,
  });

  logError(params.subsystem ?? "admin-api", params.operation, {
    requestId,
    errorCode: classified.code,
    category: classified.category,
    retryable: classified.retryable,
    operationStatus: params.operationStatus ?? classified.operationStatus,
    resourceId: params.resourceId,
    error: err,
  });

  return jsonNoStore(
    buildAdminErrorPayload({
      error: classified.userMessage,
      status: classified.status,
      operation: params.operation,
      code: classified.code,
      category: classified.category,
      retryable: classified.retryable,
      requestId,
      operationStatus: params.operationStatus ?? classified.operationStatus,
      recommendedAction: params.recommendedAction ?? classified.recommendedAction,
      resourceId: params.resourceId,
      errors: params.extraErrors ?? [classified.userMessage],
    }),
    classified.status
  );
}

async function authorizeSuperAdmin(
  deps: AdminApiDeps,
  operation: string
): Promise<
  | { ok: true; session: Extract<AdminAuthCheckResult, { ok: true }>["session"] }
  | { ok: false; response: Response }
> {
  try {
    const authResult = deps.requireSuperAdmin
      ? await deps.requireSuperAdmin()
      : await deps.requireAdmin();

    if (!authResult.ok) {
      return {
        ok: false,
        response: jsonNoStore(
          buildAdminErrorPayload({
            error: authResult.error,
            status: authResult.status,
            operation,
            code: authResult.status === 401 ? "AUTH_REQUIRED" : "FORBIDDEN",
          }),
          authResult.status
        ),
      };
    }

    if (authResult.session.role !== "SUPER_ADMIN") {
      return {
        ok: false,
        response: jsonNoStore(
          buildAdminErrorPayload({
            error: "این عملیات فقط برای مدیر کل سیستم (SUPER_ADMIN) مجاز است.",
            status: 403,
            operation,
            code: "SUPER_ADMIN_REQUIRED",
          }),
          403
        ),
      };
    }

    return { ok: true, session: authResult.session };
  } catch (err) {
    return {
      ok: false,
      response: handleAdminRouteError(err, {
        operation: `${operation}.auth`,
        subsystem: "auth",
        fallbackMessage: "خطا در بررسی دسترسی مدیر کل.",
      }),
    };
  }
}

export async function handleAdminAdminsGet(
  deps: AdminApiDeps
): Promise<Response> {
  const operation = "admin.admins.list";
  const auth = await authorizeSuperAdmin(deps, operation);
  if (!auth.ok) return auth.response;

  try {
    const getDb = deps.getDb ?? ensureSchema;
    const admins = await listAdminAccounts(getDb);
    return jsonNoStore({
      ok: true,
      admins,
      currentAdminId: auth.session.adminId,
    });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      fallbackMessage: "خطا در دریافت فهرست مدیران سیستم.",
    });
  }
}

export async function handleAdminAdminsPost(
  request: Request,
  deps: AdminApiDeps
): Promise<Response> {
  const operation = "admin.admins.create";
  const originCheck = verifySameOriginMutationRequest(request);
  if (!originCheck.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: originCheck.error,
        status: originCheck.status,
        operation,
        code: "ORIGIN_FORBIDDEN",
      }),
      originCheck.status
    );
  }

  const auth = await authorizeSuperAdmin(deps, operation);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json().catch(() => null)) as {
      email?: unknown;
      role?: unknown;
    } | null;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "ساختار درخواست نامعتبر است.",
          status: 400,
          operation,
          code: "INVALID_JSON_BODY",
        }),
        400
      );
    }

    const getDb = deps.getDb ?? ensureSchema;
    const created = await createAdminAccount(
      {
        email: body.email,
        role: body.role ?? "ADMIN",
        grantedByEmail: auth.session.email,
      },
      getDb
    );

    if (!created.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: created.error,
          status: created.status,
          operation,
          code: created.status === 409 ? "DUPLICATE_RECORD" : "VALIDATION_ERROR",
        }),
        created.status
      );
    }

    return jsonNoStore({ ok: true, admin: created.admin }, 201);
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      fallbackMessage: "خطا در ثبت مدیر جدید.",
      operationStatus: "rolled_back",
    });
  }
}

export async function handleAdminAdminPatch(
  request: Request,
  targetId: string,
  deps: AdminApiDeps
): Promise<Response> {
  const operation = "admin.admins.update_role";
  const originCheck = verifySameOriginMutationRequest(request);
  if (!originCheck.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: originCheck.error,
        status: originCheck.status,
        operation,
        code: "ORIGIN_FORBIDDEN",
        resourceId: targetId,
      }),
      originCheck.status
    );
  }

  const auth = await authorizeSuperAdmin(deps, operation);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json().catch(() => null)) as {
      role?: unknown;
    } | null;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "ساختار درخواست نامعتبر است.",
          status: 400,
          operation,
          code: "INVALID_JSON_BODY",
          resourceId: targetId,
        }),
        400
      );
    }

    const getDb = deps.getDb ?? ensureSchema;
    const updated = await updateAdminRole(
      {
        targetId,
        nextRole: body.role,
        actorAdminId: auth.session.adminId,
        actorRole: auth.session.role,
      },
      getDb
    );

    if (!updated.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: updated.error,
          status: updated.status,
          operation,
          resourceId: targetId,
        }),
        updated.status
      );
    }

    return jsonNoStore({ ok: true, admin: updated.admin });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      fallbackMessage: "خطا در تغییر سطح دسترسی مدیر.",
      resourceId: targetId,
      operationStatus: "rolled_back",
    });
  }
}

export async function handleAdminAdminDelete(
  targetId: string,
  deps: AdminApiDeps,
  request?: Request
): Promise<Response> {
  const operation = "admin.admins.delete";
  if (request) {
    const originCheck = verifySameOriginMutationRequest(request);
    if (!originCheck.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: originCheck.error,
          status: originCheck.status,
          operation,
          code: "ORIGIN_FORBIDDEN",
          resourceId: targetId,
        }),
        originCheck.status
      );
    }
  }

  const auth = await authorizeSuperAdmin(deps, operation);
  if (!auth.ok) return auth.response;

  try {
    const getDb = deps.getDb ?? ensureSchema;
    const removed = await deleteAdminAccount(
      {
        targetId,
        actorAdminId: auth.session.adminId,
        actorRole: auth.session.role,
      },
      getDb
    );

    if (!removed.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: removed.error,
          status: removed.status,
          operation,
          resourceId: targetId,
        }),
        removed.status
      );
    }

    return jsonNoStore({ ok: true });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      fallbackMessage: "خطا در حذف مدیر.",
      resourceId: targetId,
      operationStatus: "rolled_back",
    });
  }
}

export async function handleAdminPasswordGet(
  deps: AdminApiDeps
): Promise<Response> {
  const operation = "admin.password.status";
  const auth = await authorizeSuperAdmin(deps, operation);
  if (!auth.ok) return auth.response;

  try {
    const getDb = deps.getDb ?? ensureSchema;
    const authMethod = deps.getAuthMethod ? await deps.getAuthMethod() : "google";
    const status = await getSuperAdminSecurityStatus(
      {
        adminId: auth.session.adminId,
        userId: auth.session.userId,
        authMethod,
      },
      getDb
    );

    if (!status) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "حساب مدیر کل یافت نشد.",
          status: 403,
          operation,
          code: "FORBIDDEN",
        }),
        403
      );
    }

    return jsonNoStore({
      ok: true,
      passwordConfigured: status.passwordConfigured,
      googleLoginCompleted: status.googleLoginCompleted,
      authMethod: status.authMethod,
    });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "auth",
      fallbackMessage: "خطا در دریافت وضعیت امنیتی حساب.",
    });
  }
}

export async function handleAdminPasswordPost(
  request: Request,
  deps: AdminApiDeps
): Promise<Response> {
  const operation = "admin.password.setup";
  const originCheck = verifySameOriginMutationRequest(request);
  if (!originCheck.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: originCheck.error,
        status: originCheck.status,
        operation,
        code: "ORIGIN_FORBIDDEN",
      }),
      originCheck.status
    );
  }

  const auth = await authorizeSuperAdmin(deps, operation);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json().catch(() => null)) as {
      newPassword?: unknown;
      confirmPassword?: unknown;
    } | null;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "ساختار درخواست نامعتبر است.",
          status: 400,
          operation,
          code: "INVALID_JSON_BODY",
        }),
        400
      );
    }

    const getDb = deps.getDb ?? ensureSchema;
    const result = await setupSuperAdminPassword(
      {
        adminId: auth.session.adminId,
        userId: auth.session.userId,
        email: auth.session.email,
        newPassword: body.newPassword,
        confirmPassword: body.confirmPassword,
      },
      getDb
    );

    if (!result.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: result.error,
          status: result.status,
          operation,
        }),
        result.status
      );
    }

    return jsonNoStore(
      { ok: true, passwordConfigured: true },
      201
    );
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "auth",
      fallbackMessage: "خطا در تنظیم رمز عبور مدیر کل.",
      operationStatus: "rolled_back",
    });
  }
}

export async function handleAdminPasswordPatch(
  request: Request,
  deps: AdminApiDeps
): Promise<Response> {
  const operation = "admin.password.change";
  const originCheck = verifySameOriginMutationRequest(request);
  if (!originCheck.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: originCheck.error,
        status: originCheck.status,
        operation,
        code: "ORIGIN_FORBIDDEN",
      }),
      originCheck.status
    );
  }

  const auth = await authorizeSuperAdmin(deps, operation);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json().catch(() => null)) as {
      currentPassword?: unknown;
      newPassword?: unknown;
      confirmPassword?: unknown;
    } | null;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "ساختار درخواست نامعتبر است.",
          status: 400,
          operation,
          code: "INVALID_JSON_BODY",
        }),
        400
      );
    }

    const getDb = deps.getDb ?? ensureSchema;
    const authMethod = deps.getAuthMethod ? await deps.getAuthMethod() : "google";
    const result = await changeSuperAdminPassword(
      {
        adminId: auth.session.adminId,
        userId: auth.session.userId,
        email: auth.session.email,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        confirmPassword: body.confirmPassword,
      },
      getDb
    );

    if (!result.ok) {
      const headers =
        result.status === 429 && result.retryAfterSeconds
          ? { "Retry-After": String(result.retryAfterSeconds) }
          : undefined;
      return jsonNoStore(
        buildAdminErrorPayload({
          error: result.error,
          status: result.status,
          operation,
          code: result.status === 429 ? "RATE_LIMITED" : undefined,
        }),
        result.status,
        headers
      );
    }

    return jsonNoStore({
      ok: true,
      passwordConfigured: true,
      reauthRequired: authMethod === "credentials",
    });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "auth",
      fallbackMessage: "خطا در تغییر رمز عبور مدیر کل.",
      operationStatus: "rolled_back",
    });
  }
}

export interface AdminAuthenticatedAccountRow {
  id: string;
  fullName: string | null;
  googleName: string | null;
  email: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  providers: string[];
  profileCompleted: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  adminRole: "SUPER_ADMIN" | "ADMIN" | null;
}

export interface AdminVisitorRow {
  id: number;
  firstName: string;
  firstVisitAt: string;
  lastActivityAt: string | null;
}

export async function handleAdminUsersGet(
  request: Request,
  deps: AdminApiDeps
): Promise<Response> {
  const operation = "admin.users.list";
  let authResult: AdminAuthCheckResult;
  try {
    authResult = await deps.requireAdmin();
  } catch (err) {
    return handleAdminRouteError(err, {
      operation: `${operation}.auth`,
      subsystem: "auth",
      fallbackMessage: "خطا در بررسی دسترسی مدیر.",
    });
  }
  if (!authResult.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: authResult.error,
        status: authResult.status,
        operation,
        code: authResult.status === 401 ? "AUTH_REQUIRED" : "FORBIDDEN",
      }),
      authResult.status
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const view = searchParams.get("view") === "visitors" ? "visitors" : "accounts";
    const search = (searchParams.get("search") || "").trim();
    const sort = searchParams.get("sort") || "newest";
    const page = Math.max(1, Math.floor(Number(searchParams.get("page")) || 1));
    const limit = Math.min(
      50,
      Math.max(1, Math.floor(Number(searchParams.get("limit")) || 20))
    );

    const getDb = deps.getDb ?? ensureSchema;
    const db = await getDb();

    if (view === "visitors") {
      const whereClause = search ? "WHERE first_name LIKE ?" : "";
      const whereArgs = search ? [`%${search}%`] : [];

      let orderBy = "id DESC";
      if (sort === "oldest") orderBy = "id ASC";
      else if (sort === "activity") {
        orderBy = "COALESCE(last_activity_at, created_at) DESC, id DESC";
      } else if (sort === "name") {
        orderBy = "first_name ASC, id DESC";
      }

      const countRes = await db.execute({
        sql: `SELECT COUNT(*) AS cnt FROM visitor_names ${whereClause}`,
        args: whereArgs,
      });
      const total = Number(countRes.rows[0]?.cnt ?? 0);
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const offset = (safePage - 1) * limit;

      const rowsRes = await db.execute({
        sql: `SELECT id, first_name, created_at, last_activity_at
              FROM visitor_names
              ${whereClause}
              ORDER BY ${orderBy}
              LIMIT ? OFFSET ?`,
        args: [...whereArgs, limit, offset],
      });

      const visitors: AdminVisitorRow[] = rowsRes.rows.map((r) => ({
        id: Number(r.id),
        firstName: String(r.first_name),
        firstVisitAt: String(r.created_at),
        lastActivityAt: r.last_activity_at ? String(r.last_activity_at) : null,
      }));

      return jsonNoStore({
        ok: true,
        view: "visitors",
        users: visitors,
        total,
        page: safePage,
        limit,
        totalPages,
      });
    }

    const normalizedSearch = search.toLowerCase();
    const whereClause = normalizedSearch
      ? `WHERE (
           LOWER(a.id) LIKE ?
           OR a.email_normalized LIKE ?
           OR LOWER(COALESCE(a.google_name, '')) LIKE ?
           OR LOWER(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, ''))) LIKE ?
         )`
      : "";
    const pattern = `%${normalizedSearch}%`;
    const whereArgs = normalizedSearch
      ? [pattern, pattern, pattern, pattern]
      : [];

    let orderBy = "a.created_at DESC, a.id ASC";
    if (sort === "oldest") {
      orderBy = "a.created_at ASC, a.id ASC";
    } else if (sort === "last_login") {
      orderBy = "COALESCE(a.last_login_at, a.created_at) DESC, a.id ASC";
    } else if (sort === "name") {
      orderBy =
        "COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), a.google_name, a.email_normalized) ASC, a.id ASC";
    }

    const countRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt
            FROM student_accounts a
            LEFT JOIN student_profiles p ON p.user_id = a.id
            ${whereClause}`,
      args: whereArgs,
    });
    const total = Number(countRes.rows[0]?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    const rowsRes = await db.execute({
      sql: `SELECT a.id,
                   a.email,
                   a.email_verified,
                   a.google_name,
                   a.avatar_url,
                   a.created_at,
                   a.last_login_at,
                   p.first_name,
                   p.last_name,
                   adm.role AS admin_role,
                   (
                     SELECT GROUP_CONCAT(DISTINCT o.provider)
                     FROM student_oauth_accounts o
                     WHERE o.user_id = a.id
                   ) AS providers_csv
            FROM student_accounts a
            LEFT JOIN student_profiles p ON p.user_id = a.id
            LEFT JOIN admin_accounts adm ON adm.email_normalized = a.email_normalized
            ${whereClause}
            ORDER BY ${orderBy}
            LIMIT ? OFFSET ?`,
      args: [...whereArgs, limit, offset],
    });

    const accounts: AdminAuthenticatedAccountRow[] = rowsRes.rows.map((r) => {
      const profileFirst =
        typeof r.first_name === "string" ? r.first_name.trim() : "";
      const profileLast =
        typeof r.last_name === "string" ? r.last_name.trim() : "";
      const profileCompleted = Boolean(profileFirst && profileLast);
      const googleName =
        typeof r.google_name === "string" && r.google_name.trim()
          ? r.google_name.trim()
          : null;
      const fullName = profileCompleted
        ? `${profileFirst} ${profileLast}`.trim()
        : googleName;
      const emailVerifiedAt =
        typeof r.email_verified === "string" && r.email_verified.trim()
          ? r.email_verified
          : null;
      const providersRaw =
        typeof r.providers_csv === "string" ? r.providers_csv : "";
      const providers = providersRaw
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const rawAvatar =
        typeof r.avatar_url === "string" ? r.avatar_url.trim() : "";
      const avatarUrl = rawAvatar.startsWith("https://") ? rawAvatar : null;

      return {
        id: String(r.id),
        fullName,
        googleName,
        email: String(r.email),
        avatarUrl,
        emailVerified: Boolean(emailVerifiedAt),
        emailVerifiedAt,
        providers,
        profileCompleted,
        createdAt: String(r.created_at),
        lastLoginAt:
          typeof r.last_login_at === "string" && r.last_login_at.trim()
            ? r.last_login_at
            : null,
        adminRole:
          r.admin_role === "SUPER_ADMIN" || r.admin_role === "ADMIN"
            ? r.admin_role
            : null,
      };
    });

    return jsonNoStore({
      ok: true,
      view: "accounts",
      accounts,
      total,
      page: safePage,
      limit,
      totalPages,
    });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      fallbackMessage: "خطا در دریافت اطلاعات کاربران.",
    });
  }
}
