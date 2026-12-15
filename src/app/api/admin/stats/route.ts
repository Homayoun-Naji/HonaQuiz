import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { ensureSchema } from "@/lib/db";
import { getAllQuestionsWithOverrides } from "@/lib/question-bank";

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const db = await ensureSchema();
    const [countersRes, usersCountRes, reportsAggRes, allQuestions] = await Promise.all([
      db.execute("SELECT key, value FROM counters"),
      db.execute("SELECT COUNT(*) AS cnt FROM visitor_names"),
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
    const reportRow = reportsAggRes.rows[0];
    const totalReports = Number(reportRow?.total_reports ?? 0);
    const newReports = Number(reportRow?.new_reports ?? 0);
    const reviewedReports = Number(reportRow?.reviewed_reports ?? 0);
    const resolvedReports = Number(reportRow?.resolved_reports ?? 0);

    return NextResponse.json({
      ok: true,
      uniqueVisitors,
      totalVisits,
      totalUsers,
      totalQuestions: allQuestions.length,
      totalReports,
      newReports,
      reviewedReports,
      resolvedReports,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Server error" }, { status: 500 });
  }
}
