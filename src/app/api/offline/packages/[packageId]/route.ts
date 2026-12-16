import { NextResponse } from "next/server";
import { resolveQuizPackageMetadata } from "@/data/curriculum";
import { hasPackageQuestions } from "@/data/registry";
import {
  buildPublicErrorPayload,
  classifyUnexpectedError,
  createRequestId,
} from "@/lib/app-errors";
import { logError } from "@/lib/logger";
import { getPackageQuestionsWithOverrides } from "@/lib/question-bank";
import {
  collectPackageImageUrls,
  computePackageContentVersion,
  estimatePackagePayloadBytes,
} from "@/lib/offline-package-helpers";
import type { OfflinePackageMeta, OfflinePackagePayload } from "@/lib/offline-types";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ packageId: string }> }
) {
  let cleanId = "";
  try {
    const { packageId } = await context.params;
    cleanId = typeof packageId === "string" ? packageId.trim() : "";

    if (!cleanId || !hasPackageQuestions(cleanId)) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: "بسته آموزشی مورد نظر یافت نشد.",
          status: 404,
          code: "NOT_FOUND",
        }),
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const questions = await getPackageQuestionsWithOverrides(cleanId);
    if (!questions || questions.length === 0) {
      return NextResponse.json(
        buildPublicErrorPayload({
          error: "سؤال‌های این بسته هنوز آماده نیست.",
          status: 404,
          code: "NOT_FOUND",
        }),
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { packageTitle, categoryTitle, backHref } =
      resolveQuizPackageMetadata(cleanId);
    const requiredImageUrls = collectPackageImageUrls(questions);
    const version = computePackageContentVersion(cleanId, questions);
    const estimatedBytes = estimatePackagePayloadBytes(questions, requiredImageUrls);
    const kind = cleanId.startsWith("konkur-") ? "konkur" : "practice";
    const updatedAt = new Date().toISOString();

    const url = new URL(request.url);
    const metaOnly = url.searchParams.get("metaOnly") === "1";

    if (metaOnly) {
      const meta: OfflinePackageMeta = {
        packageId: cleanId,
        version,
        updatedAt,
        packageTitle,
        categoryTitle,
        backHref,
        kind,
        questionCount: questions.length,
        estimatedBytes,
        requiredImageUrls,
      };
      return NextResponse.json(meta, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const payload: OfflinePackagePayload = {
      packageId: cleanId,
      version,
      updatedAt,
      packageTitle,
      categoryTitle,
      backHref,
      kind,
      questionCount: questions.length,
      estimatedBytes,
      requiredImageUrls,
      questions,
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const requestId = createRequestId();
    const classified = classifyUnexpectedError(err, {
      fallbackMessage: "خطا در آماده‌سازی بسته آفلاین. لطفاً دوباره تلاش کنید.",
      resourceId: cleanId || undefined,
    });
    logError("offline", "get_offline_package", {
      requestId,
      errorCode: classified.code,
      category: classified.category,
      retryable: classified.retryable,
      resourceId: cleanId || undefined,
      error: err,
    });
    return NextResponse.json(
      buildPublicErrorPayload({
        error: classified.userMessage,
        status: classified.status,
        code: classified.code,
        category: classified.category,
        retryable: classified.retryable,
        requestId,
      }),
      { status: classified.status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
