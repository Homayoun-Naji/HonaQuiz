import { NextResponse } from "next/server";
import { handleAdminRouteError, jsonNoStore } from "@/lib/admin-api-handlers";
import { buildAdminErrorPayload } from "@/lib/app-errors";
import { requireAdminSession } from "@/lib/auth";
import { ensureSchema } from "@/lib/db";
import { getAllQuestionsWithOverrides } from "@/lib/question-bank";
import { isValidReportStatus } from "@/lib/reports";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const operation = "admin.reports.list";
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

  try {
    const { searchParams } = new URL(request.url);
    const statusFilter = searchParams.get("status");
    const page = Math.max(1, Math.floor(Number(searchParams.get("page")) || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(searchParams.get("limit")) || 20)));

    const db = await ensureSchema();
    const hasFilter =
      statusFilter && statusFilter !== "all" && isValidReportStatus(statusFilter);
    const whereClause = hasFilter ? "WHERE status = ?" : "";
    const whereArgs = hasFilter ? [statusFilter] : [];

    const countRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM question_reports ${whereClause}`,
      args: whereArgs,
    });
    const total = Number(countRes.rows[0]?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    const reportsRes = await db.execute({
      sql: `SELECT id, question_id, package_id, subject, grade, category, description,
                   reporter_name, status, admin_note, created_at, reviewed_at
            FROM question_reports
            ${whereClause}
            ORDER BY CASE WHEN status = 'new' THEN 0 WHEN status = 'reviewed' THEN 1 ELSE 2 END, id DESC
            LIMIT ? OFFSET ?`,
      args: [...whereArgs, limit, offset],
    });

    const allQuestions =
      reportsRes.rows.length > 0 ? await getAllQuestionsWithOverrides() : [];

    const questionByPkgAndId = new Map(
      allQuestions.map((q) => [`${q.packageId}::${q.id}`, q])
    );
    const questionById = new Map(allQuestions.map((q) => [q.id, q]));

    const reports = reportsRes.rows.map((row) => {
      const qId = String(row.question_id);
      const pkgId = String(row.package_id);
      const q = questionByPkgAndId.get(`${pkgId}::${qId}`) ?? questionById.get(qId);
      return {
        id: Number(row.id),
        questionId: qId,
        packageId: String(row.package_id),
        subject: row.subject ? String(row.subject) : q?.subject ?? null,
        grade:
          row.grade !== null && row.grade !== undefined
            ? Number(row.grade)
            : q?.grade ?? null,
        category: String(row.category),
        description: row.description ? String(row.description) : null,
        reporterName: row.reporter_name ? String(row.reporter_name) : null,
        status: String(row.status),
        adminNote: row.admin_note ? String(row.admin_note) : null,
        createdAt: String(row.created_at),
        reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
        questionAvailable: Boolean(q),
        questionText: q?.text ?? null,
      };
    });

    return NextResponse.json(
      {
        ok: true,
        reports,
        total,
        page: safePage,
        limit,
        totalPages,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "reports",
      fallbackMessage: "خطا در دریافت گزارش‌ها.",
    });
  }
}
