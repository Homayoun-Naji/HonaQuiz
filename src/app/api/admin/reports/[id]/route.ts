import { NextResponse } from "next/server";
import { handleAdminRouteError, jsonNoStore } from "@/lib/admin-api-handlers";
import { buildAdminErrorPayload } from "@/lib/app-errors";
import { requireAdminSession } from "@/lib/auth";
import { ensureSchema } from "@/lib/db";
import { isValidReportStatus } from "@/lib/reports";
import { verifySameOriginMutationRequest } from "@/lib/request-security";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const operation = "admin.reports.update";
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

  let auth;
  try {
    auth = await requireAdminSession();
  } catch (err) {
    return handleAdminRouteError(err, {
      operation: `${operation}.auth`,
      subsystem: "auth",
      fallbackMessage: "خطا در بررسی دسترسی مدیر.",
    });
  }
  if (!auth.ok) {
    return jsonNoStore(
      buildAdminErrorPayload({
        error: auth.error,
        status: auth.status,
        operation,
        code: auth.status === 401 ? "AUTH_REQUIRED" : "FORBIDDEN",
      }),
      auth.status
    );
  }

  let reportIdStr: string | undefined;
  try {
    const { id } = await context.params;
    reportIdStr = id;
    const reportId = Number(id);
    if (!Number.isInteger(reportId) || reportId <= 0) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "شناسه گزارش معتبر نیست.",
          status: 400,
          operation,
          resourceId: id,
        }),
        400
      );
    }

    const body = (await request.json().catch(() => null)) as {
      status?: string;
      adminNote?: string;
    } | null;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "ساختار درخواست نامعتبر است.",
          status: 400,
          operation,
          code: "INVALID_JSON_BODY",
          resourceId: id,
        }),
        400
      );
    }

    if (!isValidReportStatus(body.status)) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "وضعیت انتخاب‌شده معتبر نیست.",
          status: 400,
          operation,
          resourceId: id,
        }),
        400
      );
    }

    const adminNote =
      typeof body.adminNote === "string" ? body.adminNote.trim().slice(0, 500) : null;
    const reviewedAt = body.status === "new" ? null : new Date().toISOString();

    const db = await ensureSchema();
    const existing = await db.execute({
      sql: "SELECT id FROM question_reports WHERE id = ?",
      args: [reportId],
    });
    if (existing.rows.length === 0) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "گزارش مورد نظر یافت نشد.",
          status: 404,
          operation,
          resourceId: id,
        }),
        404
      );
    }

    await db.execute({
      sql: `UPDATE question_reports
            SET status = ?, admin_note = COALESCE(?, admin_note), reviewed_at = ?
            WHERE id = ?`,
      args: [body.status, adminNote, reviewedAt, reportId],
    });

    return NextResponse.json({
      ok: true,
      status: body.status,
      reviewedAt,
    });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "reports",
      fallbackMessage: "خطا در به‌روزرسانی گزارش.",
      resourceId: reportIdStr,
      operationStatus: "rolled_back",
    });
  }
}
