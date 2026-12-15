import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { ensureSchema } from "@/lib/db";
import { isValidReportStatus } from "@/lib/reports";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const { id } = await context.params;
    const reportId = Number(id);
    if (!Number.isInteger(reportId) || reportId <= 0) {
      return NextResponse.json(
        { ok: false, error: "شناسه گزارش معتبر نیست." },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      status?: string;
      adminNote?: string;
    };

    if (!isValidReportStatus(body.status)) {
      return NextResponse.json(
        { ok: false, error: "وضعیت انتخاب‌شده معتبر نیست." },
        { status: 400 }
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
      return NextResponse.json(
        { ok: false, error: "گزارش مورد نظر یافت نشد." },
        { status: 404 }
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
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در به‌روزرسانی گزارش." },
      { status: 500 }
    );
  }
}
