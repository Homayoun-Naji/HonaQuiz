import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ensureSchema } from "@/lib/db";
import { getQuestionById } from "@/lib/question-bank";
import { isValidReportCategory } from "@/lib/reports";
import { auth } from "@/lib/student-auth";

interface ReportRequestBody {
  questionId?: string;
  packageId?: string;
  category?: string;
  description?: string;
  reporterName?: string;
  visitorToken?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as ReportRequestBody;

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

    if (!questionId || !packageId) {
      return NextResponse.json(
        { ok: false, error: "اطلاعات سؤال معتبر نیست." },
        { status: 400 }
      );
    }

    if (!isValidReportCategory(category)) {
      return NextResponse.json(
        { ok: false, error: "دسته گزارش انتخاب‌شده معتبر نیست." },
        { status: 400 }
      );
    }

    if (category === "other" && description.length === 0) {
      return NextResponse.json(
        { ok: false, error: "برای گزینه «غیره»، نوشتن توضیحات الزامی است." },
        { status: 400 }
      );
    }

    const question = await getQuestionById(questionId, packageId);
    if (!question) {
      return NextResponse.json(
        { ok: false, error: "سؤال مورد نظر یافت نشد." },
        { status: 404 }
      );
    }

    const db = await ensureSchema();
    const now = new Date().toISOString();
    let authenticatedUserId: string | null = null;
    let sessionFirstName: string | null = null;
    try {
      const session = await auth();
      if (session?.user?.id) {
        authenticatedUserId = session.user.id;
        sessionFirstName = session.user.profile?.firstName ?? null;
      }
    } catch {
      // Allow anonymous reporting even if student OAuth env vars are not configured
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
        return NextResponse.json(
          { ok: false, error: "شما قبلاً این مورد را برای این سؤال گزارش کرده‌اید." },
          { status: 409 }
        );
      }
    }

    const insertRes = await db.execute({
      sql: `INSERT INTO question_reports
            (question_id, package_id, subject, grade, category, description, reporter_name, reporter_token_hash, user_id, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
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
        now,
      ],
    });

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
      ]);
    }

    return NextResponse.json(
      { ok: true, id: Number(insertRes.lastInsertRowid ?? 0) },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در ثبت گزارش. لطفاً دوباره تلاش کنید." },
      { status: 500 }
    );
  }
}
