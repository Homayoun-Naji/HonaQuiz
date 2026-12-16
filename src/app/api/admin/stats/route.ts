import { NextResponse } from "next/server";
import { handleAdminRouteError, jsonNoStore } from "@/lib/admin-api-handlers";
import { buildAdminErrorPayload } from "@/lib/app-errors";
import { requireAdminSession } from "@/lib/auth";
import { ensureSchema } from "@/lib/db";
import { getAllQuestionsWithOverrides } from "@/lib/question-bank";

export const dynamic = "force-dynamic";

export async function GET() {
  const operation = "admin.stats.get";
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
    const db = await ensureSchema();
    const [countersRes, usersCountRes, accountsCountRes, reportsAggRes, allQuestions] =
      await Promise.all([
        db.execute("SELECT key, value FROM counters"),
        db.execute("SELECT COUNT(*) AS cnt FROM visitor_names"),
        db.execute("SELECT COUNT(*) AS cnt FROM student_accounts"),
        db.execute(
          `SELECT
             COUNT(*) AS total_reports,
             SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS new_reports,
             SUM(CASE WHEN status = 'reviewed' THEN 1 ELSE 0 END) AS reviewed_reports,
             SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS resolved_reports
           FROM question_reports`
        ),
        getAllQuestionsWithOverrides(),
      ]);

    let uniqueVisitors = 0;
    let totalVisits = 0;
    for (const row of countersRes.rows) {
      if (row.key === "unique_visitors") uniqueVisitors = Number(row.value) || 0;
      if (row.key === "total_visits") totalVisits = Number(row.value) || 0;
    }

    const totalUsers = Number(usersCountRes.rows[0]?.cnt ?? 0);
    const totalAccounts = Number(accountsCountRes.rows[0]?.cnt ?? 0);
    const reportRow = reportsAggRes.rows[0];
    const totalReports = Number(reportRow?.total_reports ?? 0);
    const newReports = Number(reportRow?.new_reports ?? 0);
    const reviewedReports = Number(reportRow?.reviewed_reports ?? 0);
    const resolvedReports = Number(reportRow?.resolved_reports ?? 0);

    return NextResponse.json(
      {
        ok: true,
        uniqueVisitors,
        totalVisits,
        totalUsers,
        totalAccounts,
        totalQuestions: allQuestions.length,
        totalReports,
        newReports,
        reviewedReports,
        resolvedReports,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      fallbackMessage: "خطا در دریافت آمار داشبورد مدیریت.",
    });
  }
}
