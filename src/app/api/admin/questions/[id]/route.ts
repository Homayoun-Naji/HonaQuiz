import { NextResponse } from "next/server";
import { handleAdminRouteError, jsonNoStore } from "@/lib/admin-api-handlers";
import { buildAdminErrorPayload } from "@/lib/app-errors";
import { requireAdminSession } from "@/lib/auth";
import { verifySameOriginMutationRequest } from "@/lib/request-security";
import {
  deleteQuestionRecord,
  getQuestionById,
  upsertQuestionRecord,
  validateQuestionPayload,
} from "@/lib/question-bank";

export const dynamic = "force-dynamic";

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
  const operation = "admin.questions.get";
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

  let decodedId: string | undefined;
  try {
    const { id } = await context.params;
    decodedId = safeDecodeParam(id);
    const { searchParams } = new URL(request.url);
    const packageId = searchParams.get("packageId") || undefined;

    const question = await getQuestionById(decodedId, packageId);
    if (!question) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "سؤال مورد نظر یافت نشد یا حذف شده است.",
          status: 404,
          operation,
          resourceId: decodedId,
        }),
        404
      );
    }

    return NextResponse.json(
      { ok: true, question },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "question-bank",
      fallbackMessage: "خطا در دریافت اطلاعات سؤال.",
      resourceId: decodedId,
    });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const operation = "admin.questions.update";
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

  let decodedId: string | undefined;
  try {
    const { id } = await context.params;
    decodedId = safeDecodeParam(id);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: "ساختار درخواست نامعتبر است.",
          status: 400,
          operation,
          code: "INVALID_JSON_BODY",
          resourceId: decodedId,
        }),
        400
      );
    }

    const validation = validateQuestionPayload({ ...body, id: decodedId }, true);
    if (!validation.ok) {
      return jsonNoStore(
        buildAdminErrorPayload({
          error: validation.error,
          status: 400,
          operation,
          resourceId: decodedId,
        }),
        400
      );
    }

    const { packageId, question } = validation.data;
    await upsertQuestionRecord(packageId, question);

    return NextResponse.json({
      ok: true,
      question: { ...question, packageId, isCustomOrEdited: true },
    });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "question-bank",
      fallbackMessage: "خطا در ویرایش سؤال.",
      resourceId: decodedId,
      operationStatus: "rolled_back",
    });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const operation = "admin.questions.delete";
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

  let decodedId: string | undefined;
  try {
    const { id } = await context.params;
    decodedId = safeDecodeParam(id);
    const { searchParams } = new URL(request.url);
    let packageId = searchParams.get("packageId") || "";

    if (!packageId) {
      const existing = await getQuestionById(decodedId);
      if (!existing) {
        return jsonNoStore(
          buildAdminErrorPayload({
            error: "سؤال مورد نظر یافت نشد.",
            status: 404,
            operation,
            resourceId: decodedId,
          }),
          404
        );
      }
      packageId = existing.packageId;
    }

    await deleteQuestionRecord(decodedId, packageId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleAdminRouteError(err, {
      operation,
      subsystem: "question-bank",
      fallbackMessage: "خطا در حذف سؤال.",
      resourceId: decodedId,
      operationStatus: "rolled_back",
    });
  }
}
