import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { getRegisteredPackageIds } from "@/data/registry";
import {
  getAllQuestionsWithOverrides,
  upsertQuestionRecord,
  validateQuestionPayload,
} from "@/lib/question-bank";

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const { searchParams } = new URL(request.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const subject = (searchParams.get("subject") || "").trim();
    const gradeParam = searchParams.get("grade");
    const grade = gradeParam ? Number(gradeParam) : null;
    const type = (searchParams.get("type") || "").trim();
    const packageId = (searchParams.get("packageId") || "").trim();
    const questionId = (searchParams.get("questionId") || "").trim();
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const limit = Math.min(50, Math.max(1, Number(searchParams.get("limit")) || 20));

    const all = await getAllQuestionsWithOverrides();

    const filtered = all.filter((q) => {
      if (questionId && q.id !== questionId) return false;
      if (subject && q.subject !== subject) return false;
      if (grade && q.grade !== grade) return false;
      if (type && q.type !== type) return false;
      if (packageId && q.packageId !== packageId) return false;
      if (search) {
        const hay = `${q.id} ${q.text} ${q.chapter} ${q.topic} ${q.source} ${q.textbookSource?.textbookTitle ?? ""} ${q.textbookSource?.lessonTitle ?? ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const questions = filtered.slice(start, start + limit);

    return NextResponse.json({
      ok: true,
      questions,
      total,
      page: safePage,
      totalPages,
      packages: getRegisteredPackageIds(),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت بانک سوالات." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const validation = validateQuestionPayload(body, false);
    if (!validation.ok) {
      return NextResponse.json(
        { ok: false, error: validation.error },
        { status: 400 }
      );
    }

    const { packageId, question } = validation.data;
    await upsertQuestionRecord(packageId, question);

    return NextResponse.json(
      { ok: true, question: { ...question, packageId, isCustomOrEdited: true } },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در ایجاد سؤال جدید." },
      { status: 500 }
    );
  }
}
