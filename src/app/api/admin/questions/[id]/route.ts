import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import {
  deleteQuestionRecord,
  getQuestionById,
  upsertQuestionRecord,
  validateQuestionPayload,
} from "@/lib/question-bank";

function safeDecodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const packageId = searchParams.get("packageId") || undefined;

    const question = await getQuestionById(safeDecodeParam(id), packageId);
    if (!question) {
      return NextResponse.json(
        { ok: false, error: "سؤال مورد نظر یافت نشد یا حذف شده است." },
        { status: 404 }
      );
    }

    return NextResponse.json({ ok: true, question });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت اطلاعات سؤال." },
      { status: 500 }
    );
  }
}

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
    const decodedId = safeDecodeParam(id);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const validation = validateQuestionPayload({ ...body, id: decodedId }, true);
    if (!validation.ok) {
      return NextResponse.json(
        { ok: false, error: validation.error },
        { status: 400 }
      );
    }

    const { packageId, question } = validation.data;
    await upsertQuestionRecord(packageId, question);

    return NextResponse.json({
      ok: true,
      question: { ...question, packageId, isCustomOrEdited: true },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در ویرایش سؤال." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  try {
    const { id } = await context.params;
    const decodedId = safeDecodeParam(id);
    const { searchParams } = new URL(request.url);
    let packageId = searchParams.get("packageId") || "";

    if (!packageId) {
      const existing = await getQuestionById(decodedId);
      if (!existing) {
        return NextResponse.json(
          { ok: false, error: "سؤال مورد نظر یافت نشد." },
          { status: 404 }
        );
      }
      packageId = existing.packageId;
    }

    await deleteQuestionRecord(decodedId, packageId);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, error: "خطا در حذف سؤال." },
      { status: 500 }
    );
  }
}
