import { NextResponse } from "next/server";
import { handleAdminRouteError, jsonNoStore } from "@/lib/admin-api-handlers";
import { buildAdminErrorPayload } from "@/lib/app-errors";
import { requireAdminSession } from "@/lib/auth";
import { verifySameOriginMutationRequest } from "@/lib/request-security";
import { getRegisteredPackageIds } from "@/data/registry";
import {
  getAllQuestionsWithOverrides,
  upsertQuestionRecord,
  validateQuestionPayload,
} from "@/lib/question-bank";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const operation = "admin.questions.list";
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

    return NextResponse.json(
      {
        ok: true,
        questions,
        total,
        page: safePage,
        totalPages,
        packages: getRegisteredPackageIds(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "question-bank",
      fallbackMessage: "خطا در دریافت بانک سوالات.",
    });
  }
}

export async function POST(request: Request) {
  const operation = "admin.questions.create";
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

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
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

    const validation = validateQuestionPayload(body, false);
    if (!validation.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: validation.error,
          status: 400,
          operation,
        }),
        400
      );
    }

    const { packageId, question } = validation.data;
    await upsertQuestionRecord(packageId, question);

    return NextResponse.json(
      { ok: true, question: { ...question, packageId, isCustomOrEdited: true } },
      { status: 201 }
    );
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "question-bank",
      fallbackMessage: "خطا در ایجاد سؤال جدید.",
      operationStatus: "rolled_back",
    });
  }
}
