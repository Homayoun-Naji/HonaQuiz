import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { ensureSchema } from "@/lib/db";
import { getAllQuestionsWithOverrides } from "@/lib/question-bank";
import { isValidReportStatus } from "@/lib/reports";

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const { searchParams } = new URL(request.url);
    const statusFilter = searchParams.get("status");

    const db = await ensureSchema();
    const hasFilter = statusFilter && statusFilter !== "all" && isValidReportStatus(statusFilter);

    const [reportsRes, allQuestions] = await Promise.all([
      hasFilter
        ? db.execute({
            sql: `SELECT id, question_id, package_id, subject, grade, category, description,
                         reporter_name, status, admin_note, created_at, reviewed_at
                  FROM question_reports
                  WHERE status = ?
                  ORDER BY CASE WHEN status = 'new' THEN 0 WHEN status = 'reviewed' THEN 1 ELSE 2 END, id DESC
                  LIMIT 500`,
            args: [statusFilter],
          })
        : db.execute(
            `SELECT id, question_id, package_id, subject, grade, category, description,
                    reporter_name, status, admin_note, created_at, reviewed_at
             FROM question_reports
             ORDER BY CASE WHEN status = 'new' THEN 0 WHEN status = 'reviewed' THEN 1 ELSE 2 END, id DESC
             LIMIT 500`
          ),
      getAllQuestionsWithOverrides(),
    ]);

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
        grade: row.grade !== null && row.grade !== undefined ? Number(row.grade) : q?.grade ?? null,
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

    return NextResponse.json({ ok: true, reports });
  } catch {
    return NextResponse.json({ ok: false, error: "خطا در دریافت گزارش‌ها." }, { status: 500 });
  }
}
